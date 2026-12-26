import type {
  AiEstimate,
  AiJobSummary,
  ShootBoard,
  ShootRun,
  ShootScene,
  StartShootRequest,
} from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import type { MediaAsset, Prisma, ProductionProject, ProductionStageRun, Scene, Shot } from '@prisma/client';
import { AppError, notFound } from '../../../common/errors/app-error';
import { AuditService } from '../../../kernel/audit/audit.service';
import { Clock } from '../../../kernel/clock/clock';
import type { UserActor } from '../../../kernel/context/actor';
import { JobsService } from '../../../kernel/jobs/jobs.service';
import { StaffOperationsService } from '../../../kernel/staff-operations/staff-operations.service';
import { iso, isoOrNull } from '../../../kernel/util/time';
import { PrismaService, type Tx } from '../../../prisma/prisma.service';
import { AiGatewayService } from '../../ai/ai-gateway.service';
import type { GatewayCommand } from '../../ai/ai.types';
import { UNFINISHED, isUnfinished, requirePrompt } from '../shots/shot-rules';
import { ShotsGenerationService } from '../shots/shots-generation.service';
import { StoryAccess, refuseSandbox } from '../story/story-access';
import { StoryViews } from '../story/story-views';
import { inOrderOfTheScript, takeOf } from '../timeline/film-plan';
import { FilmPlans } from '../timeline/film-plans.service';
import { STAGE, newPlan, planOf, sceneItem, stateOf, subjectOf, type PlacedOrder } from './shoot-plan';
import { ShootRunner, lockRun, save } from './shoot-runner.service';

type ShootAnswer =
  | { outcome: 'ESTIMATE'; estimate: AiEstimate }
  | { outcome: 'STARTED'; jobs: AiJobSummary[]; result: ShootBoard };
type Row = Shot & { scene: Scene };

const invalid = (path: string, message: string) =>
  new AppError('VALIDATION_FAILED', [{ path, code: 'custom', message }]);

/** An episode shot scene after scene: the screen, the start with one yes for the whole list, and the stop (D-048). */
@Injectable()
export class ShootsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly audit: AuditService,
    private readonly jobs: JobsService,
    private readonly operations: StaffOperationsService,
    private readonly gateway: AiGatewayService,
    private readonly access: StoryAccess,
    private readonly generation: ShotsGenerationService,
    private readonly plans: FilmPlans,
    private readonly views: StoryViews,
    private readonly runner: ShootRunner,
  ) {}

  async board(actor: UserActor, episodeId: string): Promise<ShootBoard> {
    await this.access.episode(actor, episodeId, 'studio.project.read');
    return this.boardOf(episodeId);
  }

  /** Without a token: the price of the whole list. With it: the run, whose first take is ordered by the worker. */
  async start(actor: UserActor, episodeId: string, body: StartShootRequest): Promise<ShootAnswer> {
    const { project } = await this.access.episode(actor, episodeId, 'studio.generate');
    refuseSandbox(project);
    if (!body.estimateToken) {
      const { cmd, rows } = await this.prisma.inTransaction((tx) =>
        this.command(tx, project, episodeId, body),
      );
      for (const scene of scenesOf(rows)) await this.generation.requireGates(null, project, scene);
      return { outcome: 'ESTIMATE', estimate: await this.gateway.estimate(actor, cmd) };
    }
    await this.prisma.inTransaction(
      (tx) =>
        this.operations.once(tx, async () => {
          // Two starts at the same moment: the second finds the run of the first.
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${subjectOf(episodeId)}, 0))`;
          await this.requireNoRun(tx, episodeId);
          const { cmd, rows, orders } = await this.command(tx, project, episodeId, body);
          for (const scene of scenesOf(rows)) await this.generation.requireGates(tx, project, scene);
          const prices = await this.gateway.confirm(tx, actor, cmd);
          const now = this.clock.now();
          const last = await tx.productionStageRun.findFirst({
            where: { stage: STAGE, subjectKey: subjectOf(episodeId) },
            orderBy: { attempt: 'desc' },
            select: { attempt: true },
          });
          const plan = newPlan(body, orders, prices);
          const run = await tx.productionStageRun.create({
            data: {
              projectId: project.id,
              episodeId,
              stage: STAGE,
              subjectKey: subjectOf(episodeId),
              attempt: (last?.attempt ?? 0) + 1,
              state: 'RUNNING',
              checkpoint: plan as unknown as Prisma.InputJsonObject,
              triggeredById: actor.userId,
              startedAt: now,
              createdAt: now,
            },
          });
          this.audit.record(tx, {
            action: 'studio.shoot.start',
            entityType: 'stage_run',
            entityId: run.id,
            after: {
              episodeId,
              modelId: body.modelId,
              resolution: body.resolution,
              sound: body.sound,
              scenes: plan.scenes.map(({ shotId, continues }) => ({ shotId, continues })),
              agreedMicrosUsd: Number(prices.reduce((sum, price) => sum + price, 0n)),
            },
          });
          await this.jobs.enqueue('studio.stage', { stageRunId: run.id }, { tx, singletonKey: run.id });
          return { runId: run.id };
        }),
      { timeoutMs: 60_000 },
    );
    return { outcome: 'STARTED', jobs: [], result: await this.boardOf(episodeId) };
  }

  /** A take that is being made is paid, so it still comes. One that was not sent yet is cancelled, and the run ends at once. */
  async stop(actor: UserActor, episodeId: string): Promise<ShootBoard> {
    await this.access.episode(actor, episodeId, 'studio.generate');
    await this.prisma.inTransaction(async (tx) => {
      const found = await tx.productionStageRun.findFirst({
        where: { stage: STAGE, subjectKey: subjectOf(episodeId), state: 'RUNNING' },
        select: { id: true },
      });
      const run = found && (await lockRun(tx, found.id));
      if (run?.state !== 'RUNNING') throw new AppError('INVALID_STATE', { currentState: 'NOT_SHOOTING' });
      const plan = planOf(run);
      this.audit.record(tx, {
        action: 'studio.shoot.stop',
        entityType: 'stage_run',
        entityId: run.id,
        after: { episodeId, done: plan.at, of: plan.scenes.length },
      });
      const jobId = plan.scenes[plan.at]?.jobId;
      if (!jobId || (await this.gateway.cancelWaiting(tx, actor, jobId, 'The shooting was stopped')))
        return this.runner.end(tx, run, plan, null);
      plan.isStopAsked = true;
      await save(tx, run.id, plan);
      // The take may be finished already, and the step that should have seen it lost.
      await this.jobs.enqueue('studio.stage', { stageRunId: run.id }, { tx, singletonKey: run.id });
    });
    return this.boardOf(episodeId);
  }

  // ---- the start -------------------------------------------------------------------------------

  private async requireNoRun(tx: Tx, episodeId: string): Promise<void> {
    const running = await tx.productionStageRun.count({
      where: { stage: STAGE, subjectKey: subjectOf(episodeId), state: 'RUNNING' },
    });
    if (running > 0) throw new AppError('INVALID_STATE', { currentState: 'SHOOTING' });
  }

  /** The takes of the list in the order of the script, checked. Only then is anything priced. */
  private async command(tx: Tx, project: ProductionProject, episodeId: string, body: StartShootRequest) {
    await this.requireNoRun(tx, episodeId);
    const board = await this.plans.board(episodeId, tx);
    const order = inOrderOfTheScript(board.scenes.filter(({ isOfReplacedScript }) => !isOfReplacedScript));
    const wanted = new Map(body.scenes.map((scene) => [scene.shotId, scene]));
    if (wanted.size !== body.scenes.length) throw invalid('body.scenes', 'A scene is in the list twice');
    const orders = order.flatMap(({ shot, scene }, at): PlacedOrder[] => {
      const own = wanted.get(shot.id);
      const before = order[at - 1];
      return own ? [{ ...own, isElsewhere: before !== undefined && before.scene.id !== scene.id }] : [];
    });
    if (orders.length !== wanted.size) throw notFound('shot');

    for (const [at, { shot, scene }] of order.entries()) {
      if (!wanted.get(shot.id)?.continues) continue;
      const before = order[at - 1]?.shot;
      if (!before) throw invalid('body.scenes', 'The first scene has nothing to go on from');
      if (!wanted.has(before.id) && typeof takeOf(before) === 'string') {
        const { sceneNumber } = scene;
        const details = {
          currentState: 'NO_FRAME',
          shotId: shot.id,
          sceneNumber,
          shotNumber: shot.shotNumber,
        };
        throw new AppError('INVALID_STATE', details);
      }
    }

    const found = await tx.shot.findMany({
      where: { id: { in: [...wanted.keys()] } },
      include: { scene: true },
    });
    const byId = new Map(found.map((row) => [row.id, row]));
    const rows = orders.map(({ shotId }) => byId.get(shotId)!);
    rows.forEach(requirePrompt);
    const busy = await tx.generationJob.findFirst({
      where: { shotId: { in: [...wanted.keys()] }, status: { in: [...UNFINISHED] } },
      select: { shotId: true },
    });
    if (busy) {
      const details = { currentState: 'SCENE_BUSY', shotId: busy.shotId };
      throw new AppError('INVALID_STATE', details);
    }

    const cmd: GatewayCommand = {
      items: rows.map((row, index) => {
        const { continues, isElsewhere, pictures, castLines = null } = orders[index]!;
        const target = { projectId: project.id, episodeId, sceneId: row.sceneId };
        return sceneItem(target, row, { continues, isElsewhere, pictures, castLines }, body, null);
      }),
      forPublication: project.publishable,
      action: `studio.startShoot:${episodeId}`,
      estimateToken: body.estimateToken,
      costCapMicrosUsd: body.costCapMicrosUsd,
      targetChecked: true,
    };
    return { cmd, rows, orders };
  }

  // ---- the screen ------------------------------------------------------------------------------

  private async boardOf(episodeId: string): Promise<ShootBoard> {
    const [board, run] = await Promise.all([
      this.prisma.inTransaction((tx) => this.plans.board(episodeId, tx)),
      this.prisma.productionStageRun.findFirst({
        where: { stage: STAGE, subjectKey: subjectOf(episodeId) },
        orderBy: { attempt: 'desc' },
      }),
    ]);
    const order = inOrderOfTheScript(board.scenes.filter(({ isOfReplacedScript }) => !isOfReplacedScript));
    const shotIds = order.map(({ shot }) => shot.id);
    const [shots, jobs] = await Promise.all([
      this.prisma.shot.findMany({ where: { id: { in: shotIds } }, include: { scene: true } }),
      this.prisma.generationJob.findMany({
        where: { shotId: { in: shotIds }, taskType: 'VIDEO_GENERATION' },
        select: {
          id: true,
          shotId: true,
          status: true,
          input: true,
          errorMessage: true,
          queuedAt: true,
          startedAt: true,
          stageRunId: true,
        },
        orderBy: [{ queuedAt: 'desc' }, { id: 'desc' }],
      }),
    ]);
    const takes = new Map(order.map(({ shot }) => [shot.id, takeOf(shot)]));
    const newest = new Map<string, (typeof jobs)[number]>();
    for (const job of jobs) if (!newest.has(job.shotId!)) newest.set(job.shotId!, job);
    const files = await this.prisma.mediaAsset.findMany({
      where: {
        id: {
          in: [
            ...[...takes.values()].flatMap((take) => (typeof take === 'string' ? [] : [take.assetId])),
            ...[...newest.values()].flatMap((job) => frameOf(job) ?? []),
          ],
        },
      },
    });
    const pictures = new Map(
      await Promise.all(
        files.map(async (file: MediaAsset) => [file.id, await this.views.asset(file)] as const),
      ),
    );
    const plan = run?.state === 'RUNNING' ? planOf(run) : null;
    /** The scenes whose turn is still to come. After «Стоп» nothing more is ordered. */
    const waiting = new Set(
      plan && !plan.isStopAsked ? plan.scenes.slice(plan.at + 1).map(({ shotId }) => shotId) : [],
    );
    const turn = plan && !plan.isStopAsked ? plan.scenes[plan.at] : undefined;
    const rows = new Map(shots.map((row) => [row.id, row]));
    let startsAtMs = 0;
    const scenes = order.flatMap(({ scene, shot }): ShootScene[] => {
      const row = rows.get(shot.id);
      // Deleted between the two questions.
      if (!row) return [];
      const job = newest.get(shot.id);
      const take = takes.get(shot.id)!;
      const isShooting = job !== undefined && isUnfinished(job.status);
      const hasFailed = job?.status === 'FAILED_NEEDS_REVIEW' || job?.status === 'REJECTED_SAFETY';
      const file = typeof take === 'string' ? undefined : pictures.get(take.assetId);
      const isTurn = turn?.shotId === shot.id;
      let state: ShootScene['state'] = row.prompt?.trim() ? 'READY' : 'NO_PROMPT';
      if (isShooting) state = 'SHOOTING';
      else if (isTurn) state = 'PREPARING';
      else if (waiting.has(shot.id)) state = 'WAITING';
      else if (hasFailed) state = 'FAILED';
      else if (file) state = 'DONE';
      const at = startsAtMs;
      startsAtMs += row.durationMs;
      const frame = job && frameOf(job);
      return [
        {
          shotId: shot.id,
          sceneId: scene.id,
          sceneNumber: scene.sceneNumber,
          shotNumber: shot.shotNumber,
          heading: row.scene.heading,
          description: row.description,
          startsAtMs: at,
          durationMs: row.durationMs,
          prompt: row.prompt,
          state,
          take: file && typeof take !== 'string' ? { resultId: take.resultId, asset: file } : null,
          firstFrame: (frame && pictures.get(frame)) || null,
          shootingSince: isShooting ? iso(job.startedAt ?? job.queuedAt) : null,
          error: state === 'FAILED' ? (job?.errorMessage ?? null) : null,
        },
      ];
    });
    /** Shot since the run ended: on the board, one by one. */
    const isShotSince = (shotId: string) => {
      const job = newest.get(shotId);
      return job?.status === 'SUCCEEDED' && run?.finishedAt != null && job.queuedAt > run.finishedAt;
    };
    return { episodeId, scenes, run: run && runView(run, isShotSince) };
  }
}

function runView(run: ProductionStageRun, isShotSince: (shotId: string) => boolean): ShootRun {
  const plan = planOf(run);
  const isShort = run.state === 'FAILED' || run.state === 'SKIPPED';
  const isFaultOver = plan.faultShotId !== null && isShotSince(plan.faultShotId);
  return {
    id: run.id,
    state: stateOf(run),
    fault:
      run.state === 'FAILED' && !isFaultOver
        ? {
            code: (run.errorCode ?? 'INTERNAL') as NonNullable<ShootRun['fault']>['code'],
            shotId: plan.faultShotId,
            message: run.errorMessage,
          }
        : null,
    shotIds: plan.scenes.map(({ shotId }) => shotId),
    done: plan.at,
    left: isShort
      ? plan.scenes.slice(plan.at).flatMap(({ shotId }) => (isShotSince(shotId) ? [] : [shotId]))
      : [],
    agreedMicrosUsd: plan.scenes.reduce((sum, { agreedMicrosUsd }) => sum + agreedMicrosUsd, 0),
    spentMicrosUsd: plan.spentMicrosUsd,
    startedAt: iso(run.startedAt ?? run.createdAt),
    finishedAt: isoOrNull(run.finishedAt),
  };
}

/** The last frame of the scene before that a take of a run was sent with. A picture that a person chose is not one. */
function frameOf({
  stageRunId,
  input,
}: {
  stageRunId: string | null;
  input: Prisma.JsonValue;
}): string | null {
  if (stageRunId === null) return null;
  const { references } = (input ?? {}) as { references?: { assetId: string; kind: string }[] };
  return references?.find(({ kind }) => kind === 'FIRST_FRAME')?.assetId ?? null;
}

const scenesOf = (rows: readonly Row[]): Scene[] => [
  ...new Map(rows.map(({ scene }) => [scene.id, scene])).values(),
];
