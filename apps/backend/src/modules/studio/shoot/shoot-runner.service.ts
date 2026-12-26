import type { ShootFault } from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import type { Prisma, ProductionStageRun, Scene, Shot } from '@prisma/client';
import { AuditService } from '../../../kernel/audit/audit.service';
import { Clock } from '../../../kernel/clock/clock';
import type { UserActor } from '../../../kernel/context/actor';
import { PrismaService, type Tx } from '../../../prisma/prisma.service';
import { AiGatewayService } from '../../ai/ai-gateway.service';
import type { GatewayCommand } from '../../ai/ai.types';
import { AccountsService } from '../../auth/accounts.service';
import { RolesService } from '../../auth/roles.service';
import { MediaAssetsService } from '../../media/media-assets.service';
import { lockScene, lockShot } from '../shots/shot-access';
import { UNFINISHED, isUnfinished } from '../shots/shot-rules';
import { ShotsGenerationService } from '../shots/shots-generation.service';
import { ShotsTakesService } from '../shots/shots-takes.service';
import { StoryAccess } from '../story/story-access';
import { inOrderOfTheScript, takeOf } from '../timeline/film-plan';
import { FilmPlans } from '../timeline/film-plans.service';
import { LastFrames } from './last-frame.service';
import {
  ShootStopped,
  faultOfCode,
  planOf,
  sceneItem,
  stopOf,
  type PlannedScene,
  type ShootPlan,
} from './shoot-plan';

interface Turn {
  run: ProductionStageRun & { episodeId: string };
  plan: ShootPlan;
  scene: PlannedScene;
}

/**
 * Takes a run one step further: looks how the ordered take ended, cuts its last frame and orders the next one. Every step
 * may be repeated: what is done stands in the plan of the run, and a take is written down in the transaction that orders
 * it. Every take goes through the gateway like a single one, with a fresh price, the limits of the owner and the safety
 * check, and with the price that the person agreed to as its cap (D-048).
 */
@Injectable()
export class ShootRunner {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly audit: AuditService,
    private readonly gateway: AiGatewayService,
    private readonly accounts: AccountsService,
    private readonly roles: RolesService,
    private readonly access: StoryAccess,
    private readonly assets: MediaAssetsService,
    private readonly generation: ShotsGenerationService,
    private readonly takes: ShotsTakesService,
    private readonly plans: FilmPlans,
    private readonly frames: LastFrames,
  ) {}

  /** `isLast`: nobody calls again when this fails, so the run ends and says so. */
  async advance(runId: string, { signal, isLast }: { signal: AbortSignal; isLast: boolean }): Promise<void> {
    const turn = await this.prisma.inTransaction((tx) => this.next(tx, runId));
    if (!turn) return;
    try {
      const frameId = turn.scene.continues ? await this.frameOf(turn, signal) : null;
      if (frameId !== null || !turn.scene.continues) await this.order(turn, frameId);
    } catch (error) {
      const stop = stopOf(error) ?? (isLast ? new ShootStopped('INTERNAL') : null);
      if (stop)
        await this.prisma.inTransaction(async (tx) => {
          const run = await lockRun(tx, runId);
          // Stopped by a person in the meantime, or ordered by another worker: then there is nothing to report.
          if (run?.state === 'RUNNING' && isTurnOf(planOf(run), turn.scene))
            await this.end(tx, run, planOf(run), stop);
        });
      if (!stop || stop.fault === 'INTERNAL') throw error;
    }
  }

  /** The scene that has to be ordered now. Null: a take is being made, or the run is over. */
  private async next(tx: Tx, runId: string): Promise<Turn | null> {
    const run = await lockRun(tx, runId);
    if (run?.state !== 'RUNNING' || !run.episodeId) return null;
    const plan = planOf(run);
    const current = plan.scenes[plan.at];
    if (current?.jobId) {
      const job = await tx.generationJob.findUnique({
        where: { id: current.jobId },
        select: { status: true, actualCostMicrosUsd: true, errorMessage: true, cancelRequestedAt: true },
      });
      if (job && isUnfinished(job.status)) return null;
      plan.spentMicrosUsd += Number(job?.actualCostMicrosUsd ?? 0);
      if (job?.status !== 'SUCCEEDED') {
        const fault = !job || job.status === 'CANCELLED' ? 'TAKE_CANCELLED' : 'TAKE_FAILED';
        await this.end(tx, run, plan, new ShootStopped(fault, job?.errorMessage ?? null));
        return null;
      }
      await this.takes.chooseNewest(tx, current.shotId, current.jobId);
      plan.at += 1;
      // Somebody cancelled this take, only too late for the seller. What comes after it is not wanted either.
      if (job.cancelRequestedAt !== null) plan.isStopAsked = true;
    }
    const scene = plan.scenes[plan.at];
    if (!scene || plan.isStopAsked) {
      await this.end(tx, run, plan, null);
      return null;
    }
    await save(tx, run.id, plan);
    return { run: { ...run, episodeId: run.episodeId }, plan, scene };
  }

  /**
   * The last frame of the scene before, from the take that the film shows: the chosen one, otherwise the newest. Null when
   * the run was stopped while the frame was cut.
   */
  private async frameOf({ run, scene }: Turn, signal: AbortSignal): Promise<string | null> {
    const board = await this.prisma.inTransaction((tx) => this.plans.board(run.episodeId, tx));
    const order = inOrderOfTheScript(board.scenes.filter(({ isOfReplacedScript }) => !isOfReplacedScript));
    const at = order.findIndex(({ shot }) => shot.id === scene.shotId);
    if (at === -1) throw new ShootStopped('SCRIPT_CHANGED');
    const before = order[at - 1];
    const take = before ? takeOf(before.shot) : 'NO_TAKE';
    if (typeof take === 'string') throw new ShootStopped('NO_FRAME');
    if (scene.frame?.resultId === take.resultId) return scene.frame.assetId;

    const stored = await this.frames.cut(take.assetId, signal);
    return this.prisma.inTransaction(async (tx) => {
      const locked = await lockRun(tx, run.id);
      const plan = locked && planOf(locked);
      if (locked?.state !== 'RUNNING' || !plan || !isTurnOf(plan, scene)) {
        this.prisma.afterCommit(tx, () => this.assets.discard(stored));
        return null;
      }
      const video = await tx.mediaAsset.findUniqueOrThrow({
        where: { id: take.assetId },
        select: { id: true, projectId: true, isTest: true },
      });
      const assetId = await this.assets.addDerived(tx, video, stored);
      plan.scenes[plan.at]!.frame = { assetId, resultId: take.resultId };
      await save(tx, locked.id, plan);
      return assetId;
    });
  }

  private async order({ run, plan, scene }: Turn, frameId: string | null): Promise<void> {
    const actor = await this.actorOf(run.triggeredById);
    const { project } = await this.access.episode(actor, run.episodeId, 'studio.generate');
    const commandOf = (at: Scene, shot: Shot): GatewayCommand => {
      if (!shot.prompt?.trim()) throw new ShootStopped('NO_PROMPT');
      const target = { projectId: at.projectId, episodeId: at.episodeId, sceneId: at.id };
      return {
        items: [sceneItem(target, shot, scene, plan, frameId)],
        forPublication: project.publishable,
        action: `studio.shoot:${run.id}:${scene.shotId}`,
        costCapMicrosUsd: scene.agreedMicrosUsd,
        targetChecked: true,
      };
    };
    const shot = await this.prisma.shot.findUnique({ where: { id: scene.shotId }, include: { scene: true } });
    if (shot?.scene.episodeId !== run.episodeId) throw new ShootStopped('SCRIPT_CHANGED');

    const { blockers, totalMicrosUsd, estimateToken } = await this.gateway.estimate(
      actor,
      commandOf(shot.scene, shot),
    );
    if (totalMicrosUsd === null || totalMicrosUsd > scene.agreedMicrosUsd)
      throw blockers.length > 0 && totalMicrosUsd === null
        ? new ShootStopped(faultOfCode(blockers[0]!.code), blockers[0]!.message)
        : new ShootStopped('PRICE_CHANGED');
    if (blockers.length > 0 || !estimateToken)
      throw new ShootStopped(
        blockers[0] ? faultOfCode(blockers[0].code) : 'INTERNAL',
        blockers[0]?.message ?? null,
      );

    await this.prisma.inTransaction(
      async (tx) => {
        const locked = await lockRun(tx, run.id);
        // Stopped while the frame was cut: nothing more is ordered.
        if (locked?.state !== 'RUNNING' || !isTurnOf(planOf(locked), scene)) return;
        const at = await lockScene(tx, shot.sceneId);
        const row = await lockShot(tx, scene.shotId);
        // A corrected script was approved meanwhile, and this shot stayed with the old one.
        if (row.sceneId !== at.id) throw new ShootStopped('SCRIPT_CHANGED');
        await this.generation.requireGates(tx, project, at);
        const others = await tx.generationJob.count({
          where: { shotId: row.id, status: { in: [...UNFINISHED] } },
        });
        if (others > 0) throw new ShootStopped('SCENE_BUSY');
        const answer = await this.gateway.submit(
          tx,
          actor,
          { ...commandOf(at, row), estimateToken },
          `shoot:${run.id}:${scene.shotId}`,
        );
        if (answer.outcome === 'ESTIMATE')
          throw new Error('The gateway priced a take instead of starting it');
        const jobId = answer.jobs[0]!.id;
        await tx.generationJob.update({ where: { id: jobId }, data: { stageRunId: run.id } });
        await this.generation.markGenerating(tx, at.id, [row.id]);
        const current = planOf(locked);
        current.scenes[current.at]!.jobId = jobId;
        await save(tx, run.id, current);
      },
      { timeoutMs: 30_000 },
    );
  }

  /** The person who said yes, with the roles of this moment: who may not buy any more, buys nothing. */
  private async actorOf(userId: string | null): Promise<UserActor> {
    const account = userId === null ? null : await this.accounts.findActive(userId);
    if (!account) throw new ShootStopped('NOT_ALLOWED');
    const { roles, permissions } = await this.roles.permissionsOf(account.id);
    return {
      kind: 'user',
      userId: account.id,
      sessionId: '',
      deviceId: null,
      status: account.status,
      isTestAccount: account.isTestAccount,
      emailVerified: account.emailVerified,
      authenticatedAt: this.clock.now(),
      isStaffSession: true,
      mfaVerifiedAt: null,
      roles,
      permissions,
    };
  }

  /** `stop` null: every scene is done, or a person stopped it. */
  async end(tx: Tx, run: ProductionStageRun, plan: ShootPlan, stop: ShootStopped | null): Promise<void> {
    const isDone = plan.at >= plan.scenes.length;
    const state = stop ? 'FAILED' : isDone ? 'SUCCEEDED' : 'SKIPPED';
    const now = this.clock.now();
    const fault: ShootFault | null = stop?.fault ?? null;
    await tx.productionStageRun.update({
      where: { id: run.id },
      data: {
        state,
        checkpoint: {
          ...plan,
          faultShotId: stop ? (plan.scenes[plan.at]?.shotId ?? null) : null,
        } as unknown as Prisma.InputJsonObject,
        errorCode: fault,
        errorMessage: stop?.words?.slice(0, 2000) ?? null,
        finishedAt: now,
        updatedAt: now,
      },
    });
    this.audit.record(tx, {
      action: 'studio.shoot.end',
      entityType: 'stage_run',
      entityId: run.id,
      after: {
        episodeId: run.episodeId,
        state,
        fault,
        done: plan.at,
        of: plan.scenes.length,
        spentMicrosUsd: plan.spentMicrosUsd,
      },
    });
  }
}

export async function lockRun(tx: Tx, runId: string): Promise<ProductionStageRun | null> {
  await tx.$queryRaw`SELECT id FROM production_stage_runs WHERE id = ${runId}::uuid FOR UPDATE`;
  return tx.productionStageRun.findUnique({ where: { id: runId } });
}

export const save = (tx: Tx, runId: string, plan: ShootPlan) =>
  tx.productionStageRun.update({
    where: { id: runId },
    data: { checkpoint: plan as unknown as Prisma.InputJsonObject },
  });

/** Still the scene whose turn it is, and nobody has ordered its take. */
const isTurnOf = (plan: ShootPlan, scene: PlannedScene): boolean => {
  const current = plan.scenes[plan.at];
  return !plan.isStopAsked && current?.shotId === scene.shotId && current.jobId === null;
};
