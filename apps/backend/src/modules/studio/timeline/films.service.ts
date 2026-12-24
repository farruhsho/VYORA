import {
  permissionScope,
  type CreateRenderRequest,
  type Page,
  type PermissionName,
  type RenderJob,
  type RouteQuery,
  type routes,
} from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import type { AiTaskType, ProductionProject, RenderJobStatus } from '@prisma/client';
import { AppError, isAppError, notFound } from '../../../common/errors/app-error';
import { AuditService } from '../../../kernel/audit/audit.service';
import { Clock } from '../../../kernel/clock/clock';
import type { UserActor } from '../../../kernel/context/actor';
import { SettingsService } from '../../../kernel/settings/settings.service';
import { StaffOperationsService } from '../../../kernel/staff-operations/staff-operations.service';
import { decodeDateCursor, keysetWhere, toPage } from '../../../kernel/util/pagination';
import { iso } from '../../../kernel/util/time';
import { PrismaService, type Tx } from '../../../prisma/prisma.service';
import { WITH_RENDER_TITLES } from '../../media/media-views';
import type { RenderParams } from '../../media/media.types';
import { MediaAssetsService } from '../../media/media-assets.service';
import { RenderService } from '../../media/render.service';
import { ProjectsService } from '../../studio-core/projects.service';
import { StoryAccess, refuseSandbox } from '../story/story-access';
import { UNFINISHED_JOB_STATUSES } from '../story/story-views';
import {
  FPS,
  MAX_FILM_MS,
  MAX_SHOTS,
  PIPELINE,
  blackShots,
  filmHash,
  filmParamsOf,
  isShot,
  nameOf,
  planFilm,
  type FilmParams,
  type FilmPlan,
  type MissingPart,
} from './film-plan';
import { keptCaptions } from './film-captions';
import { FilmPlans } from './film-plans.service';
import { FilmViews, assetIdsOf, existingFiles } from './film-views';

const KIND = 'EPISODE_ASSEMBLY' as const;
/** Packages that viewers wait for come first. */
const PRIORITY = 6;
const READ: readonly PermissionName[] = ['studio.project.read', 'ai.queue.manage'];

/** Jobs of a model that end with a take of a shot. */
const VIDEO_TASKS = ['VIDEO_GENERATION', 'LIP_SYNC', 'UPSCALE'] as const satisfies readonly AiTaskType[];
export const isVideoTask = (task: AiTaskType): boolean =>
  (VIDEO_TASKS as readonly AiTaskType[]).includes(task);

type ListQuery = RouteQuery<typeof routes.studio.listRenders>;

/** The films of episodes: asking for one, following it, stopping it (docs/design/one-prompt/join.md). */
@Injectable()
export class FilmsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly audit: AuditService,
    private readonly operations: StaffOperationsService,
    private readonly settings: SettingsService,
    private readonly renders: RenderService,
    private readonly assets: MediaAssetsService,
    private readonly projects: ProjectsService,
    private readonly access: StoryAccess,
    private readonly views: FilmViews,
    private readonly plans: FilmPlans,
  ) {}

  /** Free. The same takes give the same film, so a second press never joins them a second time. */
  async create(actor: UserActor, episodeId: string, body: CreateRenderRequest): Promise<RenderJob> {
    const { project, episode } = await this.access.episode(actor, episodeId, 'studio.generate');
    refuseSandbox(project);
    // Packages are made by the media routes. Exports, other languages and saved timelines are not built yet.
    if (body.kind !== KIND) throw invalid(`${body.kind}_NOT_AVAILABLE`);
    if (body.timelineVersion !== undefined) throw invalid('TIMELINE_NOT_AVAILABLE');
    if (body.languageCode !== undefined && body.languageCode !== episode.originalLanguageCode)
      throw invalid('LANGUAGE_NOT_AVAILABLE');
    return this.prisma.inTransaction((tx) =>
      this.operations.once(tx, async () => {
        await lockFilms(tx, episodeId);
        const plan = this.requirePlan(planFilm(await this.plans.board(episodeId, tx)), body.quality);
        return this.views.one(tx, await this.start(tx, { project, episodeId }, plan, body.quality));
      }),
    );
  }

  async get(actor: UserActor, renderId: string): Promise<RenderJob> {
    await this.requireJob(actor, renderId, READ);
    return this.views.one(this.prisma, renderId);
  }

  /** Every kind of render of the projects this person may see. */
  async list(actor: UserActor, query: ListQuery): Promise<Page<RenderJob>> {
    const { kind, status, projectId, episodeId, sort, limit } = query;
    const field = sort.replace(/^-/, '') as 'queuedAt' | 'finishedAt';
    const direction = sort.startsWith('-') ? 'desc' : 'asc';
    const own = await this.projectsOf(actor, READ);
    const rows = await this.prisma.renderJob.findMany({
      where: {
        AND: [
          own === null ? {} : { projectId: { in: own } },
          keysetWhere(field, decodeDateCursor(query.cursor), direction),
          // A job that is not finished has no place in this order.
          field === 'finishedAt' ? { finishedAt: { not: null } } : {},
        ],
        ...(kind ? { kind: { in: kind } } : {}),
        ...(status ? { status: { in: status } } : {}),
        ...(projectId ? { projectId } : {}),
        ...(episodeId ? { episodeId } : {}),
      },
      include: WITH_RENDER_TITLES,
      orderBy: [{ [field]: direction }, { id: direction }],
      take: limit + 1,
    });
    const items = new Map(
      (await this.views.of(this.prisma, rows.slice(0, limit))).map((view) => [view.id, view]),
    );
    return toPage(
      rows,
      limit,
      (row) => [iso(row[field]!), row.id],
      (row) => items.get(row.id)!,
    );
  }

  /** A waiting film ends at once, a running one within seconds. Nothing of it stays. */
  async cancel(actor: UserActor, renderId: string): Promise<RenderJob> {
    const job = await this.requireJob(actor, renderId, ['studio.generate', 'ai.queue.manage']);
    // The packages of a published episode are not the business of everybody who may join films.
    if (job.kind !== KIND && permissionScope(actor.permissions, 'ai.queue.manage') === null)
      throw new AppError('FORBIDDEN', { permission: 'ai.queue.manage' });
    return this.prisma.inTransaction(async (tx) => {
      await this.renders.cancel(tx, renderId);
      this.audit.record(tx, {
        action: 'studio.render.cancel',
        entityType: 'render_job',
        entityId: renderId,
        before: { status: job.status },
        after: { kind: job.kind, episodeId: job.episodeId },
      });
      return this.views.one(tx, renderId);
    });
  }

  /**
   * The same film once more, after it failed or was cancelled: the same takes, also when others were chosen since. The
   * answer says then that it is out of date.
   */
  async retry(actor: UserActor, renderId: string): Promise<RenderJob> {
    const { kind, episodeId } = await this.requireJob(actor, renderId, ['studio.generate']);
    if (kind !== KIND || !episodeId) throw invalid(`${kind}_NOT_AVAILABLE`);
    // The episode may have been deleted since.
    await this.access.episode(actor, episodeId, 'studio.generate');
    return this.prisma.inTransaction((tx) =>
      this.operations.once(tx, async () => {
        await lockFilms(tx, episodeId);
        const job = await tx.renderJob.findUniqueOrThrow({ where: { id: renderId } });
        if (job.status !== 'FAILED' && job.status !== 'CANCELLED') throw invalid(job.status);
        await this.requireTakes(tx, filmParamsOf(job.params));
        const stopped = await this.stopOthers(tx, episodeId, job.inputHash);
        await this.renders.restart(tx, renderId);
        this.audit.record(tx, {
          action: 'studio.render.retry',
          entityType: 'render_job',
          entityId: renderId,
          before: { status: job.status, errorCode: job.errorCode },
          after: { episodeId },
        });
        this.recordStopped(tx, stopped, { episodeId, replacedBy: renderId });
        return this.views.one(tx, renderId);
      }),
    );
  }

  /**
   * The first film of an episode starts by itself when its last take has arrived: every scene of the script is on the
   * board, and every shot is filmed. Only the first: any film the episode ever had, also a failed or cancelled one, means
   * that a person decides from now on. So this never repeats itself.
   */
  async startFirst(episodeId: string): Promise<void> {
    const project = await this.projects.ofEpisode(episodeId);
    if (!project) return;
    await this.prisma.inTransaction(async (tx) => {
      await lockFilms(tx, episodeId);
      const [films, unfinished] = await Promise.all([
        tx.renderJob.count({ where: { episodeId, kind: KIND } }),
        tx.generationJob.count({
          where: {
            shot: { scene: { episodeId } },
            taskType: { in: [...VIDEO_TASKS] },
            status: { in: [...UNFINISHED_JOB_STATUSES] },
          },
        }),
      ]);
      if (films > 0 || unfinished > 0) return;
      const plan = planFilm(await this.plans.board(episodeId, tx));
      if (!plan?.isComplete || faultOf(plan, 'PREVIEW') !== null) return;
      await this.start(tx, { project, episodeId }, plan, 'PREVIEW');
    });
  }

  /**
   * Called with the row of a new film, in its transaction. An episode keeps its newest film, and every film that is or
   * was the source of its video: removing one of those would mark the video as failed. The others can be made again.
   */
  async removeOlder(tx: Tx, episodeId: string, renderJobId: string): Promise<void> {
    const older = await tx.renderJob.findMany({
      where: { episodeId, kind: KIND, status: 'SUCCEEDED', id: { not: renderJobId } },
      select: { outputs: true },
    });
    const files = await tx.mediaAsset.findMany({
      where: {
        id: { in: older.flatMap(({ outputs }) => assetIdsOf(outputs)) },
        deletedAt: null,
        videoAssetSources: { none: {} },
        episodeAssets: { none: {} },
      },
      select: { id: true },
    });
    for (const { id } of files) {
      await this.assets.remove(tx, id);
      this.audit.record(tx, {
        action: 'studio.render.remove_file',
        entityType: 'media_asset',
        entityId: id,
        after: { episodeId, replacedBy: renderJobId },
      });
    }
  }

  // ---- asking for a film --------------------------------------------------------------------------

  private requirePlan(plan: FilmPlan | null, quality: FilmParams['quality']): FilmPlan {
    if (!plan) throw invalid('NO_TAKES');
    const fault = faultOf(plan, quality);
    if (fault !== null) throw invalid(fault);
    return plan;
  }

  /** The id of the job. Expects the lock of the episode. */
  private async start(
    tx: Tx,
    { project, episodeId }: { project: Pick<ProductionProject, 'id'>; episodeId: string },
    plan: FilmPlan,
    quality: FilmParams['quality'],
  ): Promise<string> {
    const params: FilmParams = {
      targetId: episodeId,
      quality,
      pipeline: PIPELINE,
      fps: FPS,
      width: plan.size.width,
      height: plan.size.height,
      targetLufs: await this.settings.get('qc.loudness_lufs'),
      takes: plan.takes,
      skipped: plan.skipped,
      missing: plan.missing,
    };
    const inputHash = filmHash(params);
    // Before the search for this film: the other one may be about to finish and to remove it.
    const stopped = await this.stopOthers(tx, episodeId, inputHash);
    const { renderJobId, duplicate } = await this.renders.enqueue(tx, {
      kind: KIND,
      inputHash,
      targetId: await this.targetOf(tx, episodeId, inputHash),
      params: params as unknown as RenderParams,
      priority: PRIORITY,
      episodeId,
      projectId: project.id,
    });
    await this.renew(tx, renderJobId, params, duplicate);
    this.audit.record(tx, {
      action: 'studio.render.create',
      entityType: 'render_job',
      entityId: renderJobId,
      after: {
        episodeId,
        quality,
        takes: plan.takes.map(({ resultId }) => resultId),
        skippedShots: plan.skipped.map(nameOf),
        missing: plan.missing.map(nameOf),
        duplicate,
      },
    });
    this.recordStopped(tx, stopped, { episodeId, replacedBy: renderJobId });
    return renderJobId;
  }

  /**
   * The row of this film may be older than the request. It gets the present plan, which has the same takes, and becomes
   * the newest film of the episode again. A film that waits, runs or is finished as FINAL stays that when somebody only
   * wants to look at it. One that starts again gets the new quality.
   */
  private async renew(tx: Tx, renderJobId: string, params: FilmParams, isAlive: boolean): Promise<void> {
    const job = await tx.renderJob.findUniqueOrThrow({ where: { id: renderJobId } });
    const isReady = job.status === 'SUCCEEDED';
    const made = filmParamsOf(job.params);
    const isFinal = params.quality === 'FINAL' || (isAlive && made?.quality === 'FINAL');
    const report = isReady ? made?.report : undefined;
    const black = params.quality === 'FINAL' ? blackShots(params, report) : [];
    if (black.length > 0) throw invalid(named('TAKE_BLACK', black));
    const next: FilmParams = {
      ...params,
      quality: isFinal ? 'FINAL' : 'PREVIEW',
      ...(made?.stored ? { stored: made.stored } : {}),
      ...(report ? { report } : {}),
      // The film stays the same, and so do its subtitles.
      ...(report ? keptCaptions(job.params) : {}),
    };
    await tx.renderJob.update({
      where: { id: renderJobId },
      data: {
        params: next as unknown as RenderParams,
        ...(isReady ? { queuedAt: this.clock.now() } : {}),
      },
    });
  }

  /** A take may have been blocked or deleted since the film was asked for. */
  private async requireTakes(tx: Tx, film: FilmParams | null): Promise<void> {
    if (!film) throw invalid('NO_PLAN');
    const usable = await this.plans.usable(
      tx,
      film.takes.map(({ resultId }) => resultId),
    );
    const lost = film.takes.filter(({ resultId }) => !usable.has(resultId));
    if (lost.length > 0) throw invalid(named('SHOTS_NOT_READY', lost));
  }

  /**
   * One film of an episode at a time. Another one that waits or runs is no longer what the person wants. Returns what was
   * stopped, for `recordStopped`.
   */
  private async stopOthers(tx: Tx, episodeId: string, inputHash: string): Promise<StoppedFilm[]> {
    const others = await tx.renderJob.findMany({
      where: {
        episodeId,
        kind: KIND,
        status: { in: ['QUEUED', 'RUNNING'] },
        cancelRequestedAt: null,
        inputHash: { not: inputHash },
      },
      select: { id: true, status: true },
      orderBy: { id: 'asc' },
    });
    const stopped: StoppedFilm[] = [];
    for (const other of others) {
      try {
        await this.renders.cancel(tx, other.id);
        stopped.push(other);
      } catch (error) {
        // It has just finished. Then there is nothing to stop.
        if (!isAppError(error, 'INVALID_STATE')) throw error;
      }
    }
    return stopped;
  }

  private recordStopped(
    tx: Tx,
    stopped: readonly StoppedFilm[],
    { episodeId, replacedBy }: { episodeId: string; replacedBy: string },
  ): void {
    for (const { id, status } of stopped) {
      this.audit.record(tx, {
        action: 'studio.render.cancel',
        entityType: 'render_job',
        entityId: id,
        before: { status },
        after: { kind: KIND, episodeId, replacedBy },
      });
    }
  }

  /**
   * An older film of the same takes may have been removed to save space. Its row still says SUCCEEDED, so the film is
   * made again under the next number.
   */
  private async targetOf(tx: Tx, episodeId: string, inputHash: string): Promise<string> {
    const made = await tx.renderJob.findMany({
      where: { episodeId, kind: KIND, inputHash, status: 'SUCCEEDED' },
      select: { outputs: true },
    });
    const existing = await existingFiles(
      tx,
      made.flatMap(({ outputs }) => assetIdsOf(outputs)),
    );
    const removed = made.filter(({ outputs }) => !assetIdsOf(outputs).some((id) => existing.has(id)));
    return removed.length === 0 ? episodeId : `${episodeId}:${removed.length}`;
  }

  // ---- access -------------------------------------------------------------------------------------

  /** Null: every project. The guard let nobody in who has none of these permissions. */
  private async projectsOf(
    actor: UserActor,
    permissions: readonly PermissionName[],
  ): Promise<string[] | null> {
    const scopes = permissions.map((name) => permissionScope(actor.permissions, name));
    if (scopes.includes('any')) return null;
    return scopes.includes('own') ? this.projects.memberProjectIds(actor.userId) : [];
  }

  /** A render of other people does not exist for a person who may only see his own. */
  private async requireJob(actor: UserActor, renderId: string, permissions: readonly PermissionName[]) {
    const job = await this.prisma.renderJob.findUnique({ where: { id: renderId } });
    const seen = await this.projectsOf(actor, READ);
    if (!job || (seen !== null && !(job.projectId && seen.includes(job.projectId))))
      throw notFound('render_job');
    const mayUse = await this.projectsOf(actor, permissions);
    if (mayUse !== null && !(job.projectId && mayUse.includes(job.projectId)))
      throw new AppError('FORBIDDEN', { permission: permissions[0]! });
    return job;
  }
}

interface StoppedFilm {
  id: string;
  status: RenderJobStatus;
}

/** Why this plan cannot become a film of this quality. Codes with the shots behind them, as in the story messages. */
function faultOf(plan: FilmPlan, quality: FilmParams['quality']): string | null {
  if (plan.otherRights.length > 0) return named('RIGHTS_DIFFER', plan.otherRights);
  if (quality === 'FINAL') {
    const scenes = plan.missing.filter((part) => !isShot(part));
    if (scenes.length > 0) return named('SCENES_NOT_READY', scenes);
    if (plan.notFinal.length > 0) return named('SHOTS_NOT_READY', plan.notFinal);
  }
  if (plan.takes.length > MAX_SHOTS) return `TOO_MANY_SHOTS:${MAX_SHOTS}`;
  if (plan.durationMs > MAX_FILM_MS) return `FILM_TOO_LONG:${MAX_FILM_MS / 60_000}`;
  return null;
}

const invalid = (currentState: string) => new AppError('INVALID_STATE', { currentState });
const named = (code: string, parts: readonly MissingPart[]): string =>
  `${code}:${parts.map(nameOf).join(',')}`;

/** Requests for the films of one episode wait for each other, so two of them never make two films. */
export async function lockFilms(tx: Tx, episodeId: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`studio.film:${episodeId}`}, 0))`;
}
