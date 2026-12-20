import type {
  Page,
  ProductionStage,
  RouteBody,
  RouteQuery,
  StudioEpisode,
  StudioPipeline,
  routes,
} from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import type { Episode, ProductionProject, ProductionStageRun } from '@prisma/client';
import { AppError } from '../../../common/errors/app-error';
import { AuditService } from '../../../kernel/audit/audit.service';
import { Clock } from '../../../kernel/clock/clock';
import type { UserActor } from '../../../kernel/context/actor';
import { CryptoService } from '../../../kernel/crypto/crypto.service';
import { StaffOperationsService } from '../../../kernel/staff-operations/staff-operations.service';
import { decodeCursor, toPage } from '../../../kernel/util/pagination';
import { iso, isoOrNull } from '../../../kernel/util/time';
import { PrismaService, type Tx } from '../../../prisma/prisma.service';
import { CatalogService } from '../../catalog/catalog.service';
import { renumber } from '../../catalog/sequence';
import { latinSlug, shortId, shortIdNumber } from '../../catalog/slugs';
import { refuseSandbox, StoryAccess } from './story-access';
import { isTestTake, SELECTED_TAKE_TEST_SELECT, sceneGateSubject } from './story-artifacts';
import { defaultEpisodeTitle, STORY_MESSAGE } from './story-messages';
import { StoryViews } from './story-views';

type CreateBody = RouteBody<typeof routes.studio.createEpisodes>;
type ListQuery = RouteQuery<typeof routes.studio.listEpisodes>;

/** What the Stepper of the board shows. Every number is counted from rows, nothing is estimated. */
export interface PipelineCounts {
  scenes: number;
  staleScenes: number;
  shots: number;
  /** Shots with a FIRST_FRAME reference: the key image that carries the identity. */
  shotsWithKey: number;
  /** Shots with at least one generated video take. */
  shotsWithTakes: number;
  /** Shots with a selected take. */
  shotsSelected: number;
}

/** The answer of getPipeline. `counts` reaches the client once the contract names it (see README.md). */
export type PipelineView = StudioPipeline & { counts: PipelineCounts };

/** Episodes of a production project and the pipeline view of one episode. */
@Injectable()
export class StoryEpisodesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly crypto: CryptoService,
    private readonly audit: AuditService,
    private readonly once: StaffOperationsService,
    private readonly catalog: CatalogService,
    private readonly access: StoryAccess,
    private readonly views: StoryViews,
  ) {}

  async create(actor: UserActor, projectId: string, body: CreateBody): Promise<Page<StudioEpisode>> {
    const checked = await this.access.project(actor, projectId, 'studio.project.edit');
    refuseSandbox(checked);
    const ids = await this.prisma.inTransaction((tx) =>
      this.once.once(tx, async () => {
        await tx.$queryRaw`SELECT id FROM production_projects WHERE id = ${projectId}::uuid FOR UPDATE`;
        const project = await tx.productionProject.findUniqueOrThrow({ where: { id: projectId } });
        if (project.status === 'ARCHIVED' || project.status === 'COMPLETED')
          throw new AppError('INVALID_STATE', { currentState: project.status });
        const numbers = body.episodes.map(({ episodeNumber }) => episodeNumber);
        if (new Set(numbers).size !== numbers.length) throw new AppError('UNIQUE_CONSTRAINT');
        // BR-113: a film is one video, season 1 episode 1.
        if (project.contentType === 'FILM' && numbers.some((n) => n !== 1))
          throw new AppError('INVALID_STATE', { currentState: 'FILM' });
        const seriesId = project.seriesId ?? (await this.createSeries(tx, project));
        const taken = await tx.episode.count({
          where: { seriesId, kind: 'EPISODE', seasonNumber: 1, episodeNumber: { in: numbers } },
        });
        if (taken > 0) throw new AppError('UNIQUE_CONSTRAINT');
        const season = await tx.season.upsert({
          where: { seriesId_seasonNumber: { seriesId, seasonNumber: 1 } },
          create: { seriesId, seasonNumber: 1 },
          update: {},
        });
        const created: string[] = [];
        for (const { episodeNumber, title } of body.episodes) {
          const id = this.crypto.newId();
          await tx.episode.create({
            data: {
              id,
              seriesId,
              seasonId: season.id,
              seasonNumber: 1,
              episodeNumber,
              originalLanguageCode: project.originalLanguageCode,
              origin: 'AI_PRODUCED',
              isAiGenerated: true,
              translations: {
                create: {
                  languageCode: project.originalLanguageCode,
                  title:
                    title ??
                    (project.contentType === 'FILM'
                      ? project.title
                      : defaultEpisodeTitle(project.originalLanguageCode, episodeNumber)),
                },
              },
            },
          });
          this.audit.record(tx, {
            action: 'studio.episode.create',
            entityType: 'episode',
            entityId: id,
            after: { projectId, seriesId, episodeNumber, title: title ?? null },
          });
          created.push(id);
        }
        await renumber(tx, seriesId);
        await this.catalog.followFreeCount(tx, seriesId);
        await tx.productionProject.update({
          where: { id: projectId },
          data: { updatedAt: this.clock.now() },
        });
        return { ids: created };
      }),
    );
    const episodes = await this.prisma.episode.findMany({
      where: { id: { in: ids.ids } },
      orderBy: { episodeNumber: 'asc' },
    });
    return { items: await this.episodeViews(checked, episodes), nextCursor: null };
  }

  async list(actor: UserActor, projectId: string, query: ListQuery): Promise<Page<StudioEpisode>> {
    const project = await this.access.project(actor, projectId, 'studio.project.read');
    if (!project.seriesId) return { items: [], nextCursor: null };
    const cursor = decodeCursor(query.cursor);
    const descending = query.sort.startsWith('-');
    const after = cursor ? Number(cursor[0]) : null;
    const rows = await this.prisma.episode.findMany({
      where: {
        seriesId: project.seriesId,
        kind: 'EPISODE',
        deletedAt: null,
        ...(query.status ? { status: { in: query.status } } : {}),
        ...(after !== null && Number.isFinite(after)
          ? { episodeNumber: descending ? { lt: after } : { gt: after } }
          : {}),
      },
      orderBy: [{ episodeNumber: descending ? 'desc' : 'asc' }],
      take: query.limit + 1,
    });
    const views = await this.episodeViews(project, rows);
    return toPage(
      views,
      query.limit,
      (view) => [view.episodeNumber, view.id],
      (view) => view,
    );
  }

  async pipeline(actor: UserActor, episodeId: string): Promise<PipelineView> {
    const { project, episode } = await this.access.episode(actor, episodeId, 'studio.project.read');
    const [[view], runs, scenes] = await Promise.all([
      this.episodeViews(project, [episode]),
      this.prisma.productionStageRun.findMany({
        where: { episodeId },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      }),
      this.prisma.scene.findMany({
        where: { episodeId },
        orderBy: [{ sceneNumber: 'asc' }, { id: 'asc' }],
        include: {
          shots: {
            select: {
              id: true,
              shotNumber: true,
              selectedResultId: true,
              selectedResult: SELECTED_TAKE_TEST_SELECT,
              references: { where: { kind: 'FIRST_FRAME' }, select: { id: true } },
              generationJobs: {
                select: { results: { where: { kind: 'VIDEO' }, select: { id: true }, take: 1 } },
              },
            },
          },
        },
      }),
    ]);
    const shots = scenes.flatMap(({ shots: own }) => own);
    const counts: PipelineCounts = {
      scenes: scenes.length,
      staleScenes: scenes.filter(({ status }) => status === 'STALE').length,
      shots: shots.length,
      shotsWithKey: shots.filter(({ references }) => references.length > 0).length,
      shotsWithTakes: shots.filter(({ generationJobs }) =>
        generationJobs.some(({ results }) => results.length > 0),
      ).length,
      shotsSelected: shots.filter(({ selectedResultId }) => selectedResultId !== null).length,
    };
    const decisions = await this.views.latestDecisions(
      'G4_SCENE_OUTPUT',
      scenes.map(({ id }) => id),
    );
    const staff = await this.views.staff([...decisions.values()].map(({ decidedById }) => decidedById));
    const sceneGates = scenes.map((scene) =>
      this.views.gate(
        'G4_SCENE_OUTPUT',
        sceneGateSubject(
          scene,
          scene.shots.map((shot) => ({ ...shot, selectedIsTest: isTestTake(shot.selectedResult) })),
        ),
        decisions.get(scene.id) ?? null,
        staff,
        '',
      ),
    );
    return {
      episode: view!,
      stages: runs.map(stageRunOf),
      gates: [...view!.gates, ...sceneGates],
      counts,
    };
  }

  /** Views of episodes of one project, with the G1 chip of the newest frozen script version. */
  async episodeViews(project: ProductionProject, episodes: readonly Episode[]): Promise<StudioEpisode[]> {
    if (episodes.length === 0) return [];
    const ids = episodes.map(({ id }) => id);
    const [translations, scripts, sceneCounts] = await Promise.all([
      this.prisma.episodeTranslation.findMany({
        where: { episodeId: { in: ids }, languageCode: project.originalLanguageCode },
        select: { episodeId: true, title: true },
      }),
      this.prisma.script.findMany({
        where: { episodeId: { in: ids } },
        include: { versions: { orderBy: { version: 'desc' }, take: 2 } },
      }),
      this.prisma.scene.groupBy({
        by: ['episodeId'],
        where: { episodeId: { in: ids } },
        _count: { _all: true },
      }),
    ]);
    const frozen = scripts.flatMap(({ currentVersionNo, versions }) =>
      versions.filter(({ version }) => version === currentVersionNo),
    );
    const decisions = await this.views.latestDecisions(
      'G1_SCRIPT',
      frozen.map(({ id }) => id),
    );
    const staff = await this.views.staff([...decisions.values()].map(({ decidedById }) => decidedById));
    return episodes.map((episode): StudioEpisode => {
      const script = scripts.find(({ episodeId }) => episodeId === episode.id) ?? null;
      const newest = script?.versions[0] ?? null;
      const current = frozen.find(({ scriptId }) => scriptId === script?.id) ?? null;
      const hasScenes = (sceneCounts.find(({ episodeId }) => episodeId === episode.id)?._count._all ?? 0) > 0;
      return {
        id: episode.id,
        projectId: project.id,
        seriesId: episode.seriesId,
        episodeNumber: episode.episodeNumber,
        title: translations.find(({ episodeId }) => episodeId === episode.id)?.title ?? null,
        status: episode.status,
        currentStage: stageOf(script, hasScenes),
        scriptStatus: newest?.status ?? null,
        scriptVersion: script && script.currentVersionNo > 0 ? script.currentVersionNo : null,
        gates: [
          this.views.gate(
            'G1_SCRIPT',
            current
              ? {
                  id: current.id,
                  version: current.version,
                  hash: current.contentHash,
                  undecided: 'IN_REVIEW',
                  missing: [],
                }
              : null,
            current ? (decisions.get(current.id) ?? null) : null,
            staff,
            STORY_MESSAGE.scriptNotFrozen,
          ),
        ],
        updatedAt: iso(episode.updatedAt),
      };
    });
  }

  /** The draft series of a project, made when its first episode is. The catalog never shows a draft. */
  private async createSeries(tx: Tx, project: ProductionProject): Promise<string> {
    const id = await this.newSeriesId(tx);
    const isFilm = project.contentType === 'FILM';
    const slug = `${latinSlug(project.title) || project.contentType.toLowerCase()}-${shortId(id)}`.slice(
      0,
      120,
    );
    await tx.series.create({
      data: {
        id,
        slug,
        contentType: project.contentType,
        originalLanguageCode: project.originalLanguageCode,
        origin: 'AI_PRODUCED',
        isAiGenerated: true,
        ownerUserId: project.ownerId,
        freeEpisodeCount: 0,
        freeEpisodeCountAuto: !isFilm,
        adUnlockScope: isFilm ? 'FILM' : 'EPISODE',
        createdAt: this.clock.now(),
        updatedAt: this.clock.now(),
        translations: {
          create: {
            languageCode: project.originalLanguageCode,
            title: project.title,
            synopsis: project.logline,
          },
        },
      },
    });
    await tx.productionProject.update({ where: { id: project.id }, data: { seriesId: id } });
    this.audit.record(tx, {
      action: 'studio.series.create',
      entityType: 'series',
      entityId: id,
      after: { projectId: project.id, slug, contentType: project.contentType },
    });
    return id;
  }

  /** The public address names a series by the last 30 bits of its id, so they must be free (as the catalog does). */
  private async newSeriesId(tx: Tx): Promise<string> {
    for (;;) {
      const id = this.crypto.newId();
      const taken = await tx.$queryRaw<unknown[]>`
        SELECT 1 FROM series
        WHERE (('x' || right(id::text, 8))::bit(32)::bigint & 1073741823) = ${shortIdNumber(id)} LIMIT 1`;
      if (taken.length === 0) return id;
    }
  }
}

/** Where an episode is, from its rows: no script, a script waiting for G1, an approved one, scenes. */
function stageOf(
  script: { currentVersionNo: number; approvedVersionNo: number | null } | null,
  hasScenes: boolean,
): ProductionStage {
  if (hasScenes) return 'VIDEO_GENERATION';
  if (script?.approvedVersionNo != null) return 'SCENE_BREAKDOWN';
  if (script && script.currentVersionNo > 0) return 'SCRIPT_APPROVAL';
  return 'SCREENPLAY';
}

function stageRunOf(run: ProductionStageRun): StudioPipeline['stages'][number] {
  const scene = /(?:^|:)scene:([0-9a-f-]{36})/.exec(run.subjectKey)?.[1] ?? null;
  const language = /:lang:([A-Za-z0-9-]+)$/.exec(run.subjectKey)?.[1] ?? null;
  return {
    id: run.id,
    stage: run.stage,
    sceneId: scene,
    languageCode: language,
    attempt: run.attempt,
    state: run.state,
    errorCode: run.errorCode,
    errorMessage: run.errorMessage,
    startedAt: isoOrNull(run.startedAt),
    finishedAt: isoOrNull(run.finishedAt),
    staleAt: isoOrNull(run.staleAt),
    staleReason: null,
    // resumeStage is not bound in this build.
    canResume: false,
  };
}
