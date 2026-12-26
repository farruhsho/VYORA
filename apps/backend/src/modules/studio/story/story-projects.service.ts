import {
  parseSort,
  permissionScope,
  type GateStatus,
  type Page,
  type Project,
  type ProjectSummary,
  type RouteBody,
  type RouteQuery,
  type routes,
} from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import type { ProductionProject } from '@prisma/client';
import { AppError } from '../../../common/errors/app-error';
import { Clock } from '../../../kernel/clock/clock';
import type { UserActor } from '../../../kernel/context/actor';
import { CryptoService } from '../../../kernel/crypto/crypto.service';
import { StaffOperationsService } from '../../../kernel/staff-operations/staff-operations.service';
import { decodeCursor, toPage } from '../../../kernel/util/pagination';
import { iso } from '../../../kernel/util/time';
import { PrismaService } from '../../../prisma/prisma.service';
import { requireLanguage } from '../../catalog/series.service';
import { ProjectsService } from '../../studio-core/projects.service';
import { isReservedTitle, SANDBOX_PREFIX, sandboxOwnerOf, sandboxTitle } from './sandbox';
import { STORY_MESSAGE, storyMessage } from './story-messages';
import { StoryViews } from './story-views';

type CreateBody = RouteBody<typeof routes.studio.createProject>;
type ListQuery = RouteQuery<typeof routes.studio.listProjects>;
type Column = ProjectSummary['column'];

/** A studio is small; the board lists at most this many projects before paging in memory. */
const MAX_LISTED = 1000;

/** Projects of the story subset: create (with the sandbox convention), read and list. */
@Injectable()
export class StoryProjectsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly crypto: CryptoService,
    private readonly once: StaffOperationsService,
    private readonly projects: ProjectsService,
    private readonly views: StoryViews,
  ) {}

  async create(actor: UserActor, body: CreateBody): Promise<Project> {
    if (body.setup && Object.keys(body.setup).length > 0)
      throw invalid('body.setup', 'The wizard answers are not stored in this build; leave setup out');
    const sandboxOwner = sandboxOwnerOf(body.title);
    // A sandbox is always stored and found under its normalized (lower-case) title, so the letter case of the request
    // cannot make a second one.
    const title = sandboxOwner ? sandboxTitle(sandboxOwner) : body.title.trim();
    if (isReservedTitle(title)) {
      if (sandboxOwner !== actor.userId.toLowerCase())
        throw invalid('body.title', 'Titles starting with "sandbox-" are reserved for the own sandbox');
      if (body.publishable === true) throw invalid('body.publishable', 'A sandbox is never publishable');
    }
    const id = await this.prisma.inTransaction((tx) =>
      this.once.once(tx, async () => {
        await requireLanguage(tx, body.originalLanguageCode);
        if (sandboxOwner) {
          // One sandbox per person: two tabs opening the generator at once find the same project.
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`sandbox:${sandboxOwner}`}, 0))`;
          const existing = await tx.productionProject.findFirst({
            where: {
              ownerId: actor.userId,
              title: { equals: title, mode: 'insensitive' },
              publishable: false,
            },
            select: { id: true },
          });
          if (existing) return { id: existing.id };
        }
        const now = this.clock.now();
        const created = await tx.productionProject.create({
          data: {
            id: this.crypto.newId(),
            title,
            contentType: body.contentType ?? 'SERIES',
            logline: body.logline ?? null,
            targetAudience: body.targetAudience ?? null,
            targetEpisodeCount: body.targetEpisodeCount ?? (body.contentType === 'FILM' ? 1 : null),
            targetEpisodeDurationSec: body.targetEpisodeDurationSec ?? null,
            originalLanguageCode: body.originalLanguageCode,
            ownerId: actor.userId,
            publishable: sandboxOwner ? false : (body.publishable ?? true),
            allowedProviderRegions: body.allowedProviderRegions ?? [],
            ...(body.defaultRoutingMode ? { defaultRoutingMode: body.defaultRoutingMode } : {}),
            createdAt: now,
            updatedAt: now,
          },
          select: { id: true },
        });
        return { id: created.id };
      }),
    );
    return this.get(actor, id.id);
  }

  async get(actor: UserActor, projectId: string): Promise<Project> {
    await this.projects.requireProject(actor, projectId, 'studio.project.read');
    const row = await this.prisma.productionProject.findUniqueOrThrow({
      where: { id: projectId },
      include: { members: { orderBy: { createdAt: 'asc' } } },
    });
    const staff = await this.views.staff([row.ownerId, ...row.members.map(({ userId }) => userId)]);
    const [summary] = await this.summaries([row]);
    return {
      ...summary!,
      targetAudience: row.targetAudience,
      targetEpisodeDurationSec: row.targetEpisodeDurationSec,
      originalLanguageCode: row.originalLanguageCode,
      publishable: row.publishable,
      allowedProviderRegions: row.allowedProviderRegions,
      defaultRoutingMode: row.defaultRoutingMode,
      setup: {},
      members: row.members.map(({ userId, role }) => ({ user: staff(userId)!, role })),
      createdAt: iso(row.createdAt),
    };
  }

  async list(actor: UserActor, query: ListQuery): Promise<Page<ProjectSummary>> {
    const seesAll = permissionScope(actor.permissions, 'studio.project.read') === 'any';
    // Sandboxes are not projects of the board: they are listed only when the search names the reserved prefix.
    const asksForSandbox = query.q !== undefined && isReservedTitle(query.q);
    const rows = await this.prisma.productionProject.findMany({
      where: {
        ...(seesAll
          ? {}
          : { OR: [{ ownerId: actor.userId }, { members: { some: { userId: actor.userId } } }] }),
        ...(asksForSandbox
          ? {}
          : {
              NOT: {
                title: { startsWith: SANDBOX_PREFIX, mode: 'insensitive' as const },
                publishable: false,
              },
            }),
        ...(query.contentType ? { contentType: query.contentType } : {}),
        ...(query.status ? { status: { in: query.status } } : {}),
        ...(query.ownerId ? { ownerId: query.ownerId } : {}),
        ...(query.q ? { title: { contains: query.q, mode: 'insensitive' as const } } : {}),
        ...(query.genreId ? { series: { genres: { some: { genreId: query.genreId } } } } : {}),
      },
      take: MAX_LISTED,
      orderBy: { updatedAt: 'desc' },
    });
    let items = await this.summaries(rows);
    if (query.column) items = items.filter(({ column }) => query.column!.includes(column));
    const { field, direction } = parseSort(query.sort);
    const sign = direction === 'asc' ? 1 : -1;
    const keyOf = (item: ProjectSummary): string =>
      field === 'title' ? item.title : field === 'createdAt' ? created(rows, item.id) : item.updatedAt;
    items.sort((a, b) => sign * (keyOf(a).localeCompare(keyOf(b)) || a.id.localeCompare(b.id)));
    const cursor = decodeCursor(query.cursor);
    if (cursor) {
      const [value, id] = cursor;
      items = items.filter((item) => {
        const order = sign * (keyOf(item).localeCompare(String(value)) || item.id.localeCompare(id));
        return order > 0;
      });
    }
    return toPage(
      items.slice(0, query.limit + 1),
      query.limit,
      (item) => [keyOf(item), item.id],
      (item) => item,
    );
  }

  /** Board columns, gate chips and counters of several projects, from what exists in the database. */
  private async summaries(rows: readonly ProductionProject[]): Promise<ProjectSummary[]> {
    if (rows.length === 0) return [];
    const ids = rows.map(({ id }) => id);
    const seriesIds = rows.flatMap(({ seriesId }) => (seriesId ? [seriesId] : []));
    const [series, episodes, scripts, staleScenes, budgets, shotsWithTakes] = await Promise.all([
      this.prisma.series.findMany({
        where: { id: { in: seriesIds } },
        select: { id: true, publishedEpisodeCount: true },
      }),
      this.prisma.episode.findMany({
        where: { seriesId: { in: seriesIds }, kind: 'EPISODE', deletedAt: null },
        select: { id: true, seriesId: true, episodeNumber: true, status: true },
        orderBy: [{ seasonNumber: 'asc' }, { episodeNumber: 'asc' }],
      }),
      this.prisma.script.findMany({
        where: { projectId: { in: ids } },
        select: { projectId: true, episodeId: true, currentVersionNo: true, approvedVersionNo: true },
      }),
      this.prisma.scene.groupBy({
        by: ['projectId'],
        where: { projectId: { in: ids }, status: 'STALE' },
        _count: { _all: true },
      }),
      this.prisma.aiBudget.findMany({ where: { scopeKey: { in: ids.map((id) => `project:${id}`) } } }),
      this.prisma.shot.findMany({
        where: { scene: { projectId: { in: ids } }, status: { in: ['GENERATED', 'SELECTED', 'STALE'] } },
        select: { scene: { select: { projectId: true } } },
        distinct: ['sceneId'],
      }),
    ]);
    const staff = await this.views.staff(rows.map(({ ownerId }) => ownerId));
    const versions = await this.prisma.scriptVersion.findMany({
      where: {
        script: { projectId: { in: ids } },
        status: { not: 'DRAFT' },
      },
      select: { id: true, version: true, contentHash: true, script: { select: { episodeId: true } } },
    });
    const decisions = await this.views.latestDecisions(
      'G1_SCRIPT',
      versions.map(({ id }) => id),
    );
    return rows.map((row): ProjectSummary => {
      const ownEpisodes = episodes.filter(({ seriesId }) => seriesId === row.seriesId);
      const ownScripts = scripts.filter(({ projectId }) => projectId === row.id);
      const isPublished = ownEpisodes.some(({ status }) => status === 'PUBLISHED');
      const hasTakes = shotsWithTakes.some(({ scene }) => scene.projectId === row.id);
      const hasApprovedScript = ownScripts.some(({ approvedVersionNo }) => approvedVersionNo !== null);
      const column: Column = isPublished
        ? 'PUBLISHED'
        : hasTakes
          ? 'PRODUCTION'
          : hasApprovedScript
            ? 'PRE_PRODUCTION'
            : 'DEVELOPMENT';
      const current = ownEpisodes.find(({ status }) => status !== 'PUBLISHED') ?? null;
      const budget = budgets.find(({ scopeKey }) => scopeKey === `project:${row.id}`);
      return {
        id: row.id,
        contentType: row.contentType,
        title: row.title,
        logline: row.logline,
        seriesId: row.seriesId,
        status: row.status,
        column,
        owner: staff(row.ownerId)!,
        posterUrl: null,
        publishedEpisodeCount: series.find(({ id }) => id === row.seriesId)?.publishedEpisodeCount ?? 0,
        targetEpisodeCount: row.targetEpisodeCount,
        currentEpisodeNumber: current?.episodeNumber ?? null,
        nextGate: this.nextGate(ownEpisodes, ownScripts, versions, decisions, staff),
        blockerCount: staleScenes.find(({ projectId }) => projectId === row.id)?._count._all ?? 0,
        budget: budget
          ? {
              limitMicrosUsd: Number(budget.limitMicrosUsd),
              reservedMicrosUsd: Number(budget.reservedMicrosUsd),
              spentMicrosUsd: Number(budget.spentMicrosUsd),
            }
          : null,
        updatedAt: iso(row.updatedAt),
      };
    });
  }

  /** G1 of the first episode whose script is not approved yet. Null when every episode has one, or none exist. */
  private nextGate(
    episodes: readonly { id: string; episodeNumber: number }[],
    scripts: readonly { episodeId: string; currentVersionNo: number; approvedVersionNo: number | null }[],
    versions: readonly { id: string; version: number; contentHash: string; script: { episodeId: string } }[],
    decisions: Awaited<ReturnType<StoryViews['latestDecisions']>>,
    staff: Awaited<ReturnType<StoryViews['staff']>>,
  ): GateStatus | null {
    for (const episode of episodes) {
      const script = scripts.find(({ episodeId }) => episodeId === episode.id);
      if (script?.approvedVersionNo != null) continue;
      const newest = versions.find(
        ({ script: own, version }) => own.episodeId === episode.id && version === script?.currentVersionNo,
      );
      return this.views.gate(
        'G1_SCRIPT',
        newest
          ? {
              id: newest.id,
              version: newest.version,
              hash: newest.contentHash,
              undecided: 'IN_REVIEW',
              missing: [],
            }
          : null,
        newest ? (decisions.get(newest.id) ?? null) : null,
        staff,
        storyMessage(STORY_MESSAGE.scriptNotFrozen, episode.episodeNumber),
      );
    }
    return null;
  }
}

const created = (rows: readonly ProductionProject[], id: string): string =>
  iso(rows.find((row) => row.id === id)!.createdAt);

const invalid = (path: string, message: string) =>
  new AppError('VALIDATION_FAILED', [{ path, code: 'custom', message }]);
