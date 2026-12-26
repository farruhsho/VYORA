import type { AiResult, Shot, ShotTake } from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import type { AiModel, GenerationJob, Prisma, Shot as ShotRow } from '@prisma/client';
import { AppError, notFound } from '../../../common/errors/app-error';
import { AuditService } from '../../../kernel/audit/audit.service';
import { Clock } from '../../../kernel/clock/clock';
import type { UserActor } from '../../../kernel/context/actor';
import { iso } from '../../../kernel/util/time';
import { PrismaService, type Tx } from '../../../prisma/prisma.service';
import { GatesService } from '../../studio-core/gates.service';
import { sceneOutputRef } from '../story/story-artifacts';
import { StoryViews } from '../story/story-views';
import { ShotAccess, lockScene, lockShot } from './shot-access';
import { UNFINISHED } from './shot-rules';

type JobRow = GenerationJob & { selectedModel: Pick<AiModel, 'key'> | null };

/** Results of the jobs of a shot, and the choice of one of them (spec 3.2, 3.3, 9.7). */
@Injectable()
export class ShotsTakesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly audit: AuditService,
    private readonly gates: GatesService,
    private readonly access: ShotAccess,
    private readonly views: StoryViews,
  ) {}

  /**
   * Every output of the shot, newest first: the running jobs as pending takes (no asset yet; `result.id` is the job id
   * and `safetyStatus` PENDING), then the results. Takes are numbered per kind in the order they were made, so video
   * take 2 keeps its number when a key image arrives. Pictures are signed addresses of our own storage, never a provider
   * address.
   */
  async list(actor: UserActor, shotId: string): Promise<{ items: ShotTake[] }> {
    await this.access.shot(actor, shotId, 'studio.project.read');
    const [jobs, results] = await Promise.all([
      this.prisma.generationJob.findMany({
        where: { shotId },
        include: { selectedModel: { select: { key: true } } },
        orderBy: [{ queuedAt: 'asc' }, { id: 'asc' }],
      }),
      this.prisma.generationResult.findMany({
        where: { job: { shotId } },
        include: { asset: true },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      }),
    ]);
    const jobById = new Map(jobs.map((job) => [job.id, job]));
    const counter = new Map<string, number>();
    const next = (kind: string) => {
      const n = (counter.get(kind) ?? 0) + 1;
      counter.set(kind, n);
      return n;
    };
    const made: ShotTake[] = [];
    for (const result of results)
      made.push(
        await this.take(await this.views.result(result), next(result.kind), jobById.get(result.jobId)!),
      );
    const pending = jobs
      .filter((job) => UNFINISHED.includes(job.status))
      .map((job) => {
        const kind = job.taskType === 'IMAGE_GENERATION' ? 'IMAGE' : 'VIDEO';
        return this.take(pendingResult(job, kind), next(kind), job);
      });
    return { items: [...(await Promise.all(pending)).reverse(), ...made.reverse()] };
  }

  /**
   * Uses this take, in one transaction: the shot points to it and is SELECTED, the result is the only selected one of the
   * shot, the G4 approval of the old selection is voided (the selection is part of the scene output) and an audit row is
   * written. Only a finished video take that safety did not block can be selected, and not on a STALE shot.
   */
  async select(actor: UserActor, shotId: string, resultId: string): Promise<Shot> {
    const { scene } = await this.access.shot(actor, shotId, 'studio.project.edit');
    await this.prisma.inTransaction(async (tx) => {
      await lockScene(tx, scene.id);
      const shot = await lockShot(tx, shotId);
      // Every take of a STALE shot was made for the previous scene version. Keeping them is a decision about the scene
      // («Оставить», keepStaleScene); re-shooting makes new takes to choose from.
      if (shot.status === 'STALE') throw new AppError('INVALID_STATE', { currentState: 'STALE' });
      const result = await tx.generationResult.findFirst({
        where: { id: resultId, job: { shotId } },
        include: { job: { select: { status: true } }, asset: { select: { status: true } } },
      });
      if (!result) throw notFound('take');
      if (result.kind !== 'VIDEO') throw new AppError('INVALID_STATE', { currentState: result.kind });
      if (result.job.status !== 'SUCCEEDED')
        throw new AppError('INVALID_STATE', { currentState: result.job.status });
      if (result.safetyStatus === 'BLOCKED') throw new AppError('INVALID_STATE', { currentState: 'BLOCKED' });
      if (result.asset === null || result.asset.status !== 'READY') throw new AppError('FILE_QUARANTINED');
      if (shot.selectedResultId === resultId && result.isSelected) return;

      await this.choose(tx, shot, resultId);
    });
    return this.access.view(shotId);
  }

  /**
   * A shot that had a chosen take was filmed again on purpose: the new take replaces the choice, so the film shows it. A
   * shot without a choice shows its newest take anyway, and keeps waiting for one.
   */
  async chooseNewest(tx: Tx, shotId: string, jobId: string): Promise<void> {
    const found = await tx.shot.findUnique({ where: { id: shotId } });
    if (!found?.selectedResultId) return;
    await lockScene(tx, found.sceneId);
    const shot = await lockShot(tx, shotId);
    const result = await tx.generationResult.findFirst({
      where: { jobId, kind: 'VIDEO', safetyStatus: { not: 'BLOCKED' }, asset: { status: 'READY' } },
      select: { id: true },
    });
    if (result && shot.selectedResultId && shot.selectedResultId !== result.id && shot.status !== 'STALE')
      await this.choose(tx, shot, result.id);
  }

  private async choose(tx: Tx, shot: ShotRow, resultId: string): Promise<void> {
    const { id: shotId, sceneId } = shot;
    // The G4 artifact is the selection of every shot: the approval of the old one is void.
    await this.gates.artifactChanged(tx, (await sceneOutputRef(tx, sceneId))!);
    const now = this.clock.now();
    await tx.generationResult.updateMany({
      where: { job: { shotId }, isSelected: true, id: { not: resultId } },
      data: { isSelected: false, updatedAt: now },
    });
    await tx.generationResult.update({
      where: { id: resultId },
      data: { isSelected: true, updatedAt: now },
    });
    const status = shot.status === 'GENERATING' ? 'GENERATING' : 'SELECTED';
    await tx.shot.update({
      where: { id: shotId },
      data: { selectedResultId: resultId, status, updatedAt: now },
    });
    this.audit.record(tx, {
      action: 'studio.shot.select_take',
      entityType: 'shot',
      entityId: shotId,
      before: { selectedResultId: shot.selectedResultId, status: shot.status },
      after: { selectedResultId: resultId, status, sceneId },
    });
  }

  private async take(result: AiResult, takeNo: number, job: JobRow): Promise<ShotTake> {
    const input = (job.input ?? {}) as Prisma.JsonObject;
    return {
      result,
      takeNo,
      stage: job.qualityStage,
      modelId: job.selectedModelId,
      modelKey: job.selectedModel?.key ?? null,
      actualCostMicrosUsd: Number(job.actualCostMicrosUsd),
      prompt: typeof input.prompt === 'string' ? input.prompt : null,
      isSelected: result.isSelected,
    };
  }
}

/** A take that is still being made: no file and no result row yet. */
function pendingResult(job: JobRow, kind: 'IMAGE' | 'VIDEO'): AiResult {
  return {
    id: job.id,
    jobId: job.id,
    kind,
    asset: null,
    text: null,
    json: null,
    durationMs: null,
    width: null,
    height: null,
    seed: null,
    safetyStatus: 'PENDING',
    isSelected: false,
    qualityRating: null,
    createdAt: iso(job.queuedAt),
  };
}
