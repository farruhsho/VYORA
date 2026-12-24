import { Injectable, Logger, type BeforeApplicationShutdown } from '@nestjs/common';
import type { Prisma, RenderJob } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { hostname } from 'node:os';
import { setTimeout as wait } from 'node:timers/promises';
import { AppError, notFound } from '../../common/errors/app-error';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { Clock } from '../../kernel/clock/clock';
import { ContextService } from '../../kernel/context/request-context';
import { OutboxService } from '../../kernel/events/outbox.service';
import { PermanentJobError } from '../../kernel/jobs/job-handler';
import { JobsService } from '../../kernel/jobs/jobs.service';
import { MINUTE, SECOND, addMs } from '../../kernel/util/time';
import {
  RenderHandlers,
  type RenderCommand,
  type RenderJobView,
  type RenderOutput,
  type RenderResult,
} from './media.types';
import { inWorkDirectory, removeWorkOf, withoutWorkPaths } from './work-directory';

const HEARTBEAT_MS = 20 * SECOND;
/** A worker that was silent for this long is dead. Its job starts again. */
const WORKER_SILENCE_MS = 3 * MINUTE;
/** Two missed heartbeats are enough when its process is no longer on this computer: the site was closed or restarted. */
export const ENDED_SILENCE_MS = 45 * SECOND;
/** How long the end of the process waits for running jobs to stop their programs. It takes a second or two. */
const ENDING_MS = 10 * SECOND;

/** The job does not belong to this worker any more: it was cancelled, or another worker took it over. */
class ClaimLost extends Error {
  constructor() {
    super('This worker no longer holds the render job');
    this.name = 'ClaimLost';
  }
}
/** The process ends in the middle of the job. That is no failure of the job, and the next process starts it again. */
class ProcessEnding extends Error {
  constructor() {
    super('The process ends');
    this.name = 'ProcessEnding';
  }
}

/**
 * Render jobs: one row per piece of work, one queue job per attempt (ARCHITECTURE section 17). The row is the truth, so
 * a job that is delivered twice, or a worker that comes back from the dead, changes nothing.
 */
@Injectable()
export class RenderService implements BeforeApplicationShutdown {
  private readonly logger = new Logger(RenderService.name);
  private readonly running = new Set<Promise<void>>();
  private readonly ending = new AbortController();

  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly context: ContextService,
    private readonly jobs: JobsService,
    private readonly outbox: OutboxService,
    private readonly handlers: RenderHandlers,
  ) {}

  /**
   * Equal work runs once. Work that failed or was cancelled starts again in the same row, and work that is just being
   * cancelled goes on.
   */
  async enqueue(tx: Tx, cmd: RenderCommand): Promise<{ renderJobId: string; duplicate: boolean }> {
    const idempotencyKey = `${cmd.kind}:${cmd.targetId}:${cmd.inputHash}`;
    const queuedAt = this.clock.now();
    const { count } = await tx.renderJob.createMany({
      data: {
        kind: cmd.kind,
        status: 'QUEUED',
        priority: cmd.priority,
        idempotencyKey,
        projectId: cmd.projectId ?? null,
        episodeId: cmd.episodeId ?? null,
        videoAssetId: cmd.videoAssetId ?? null,
        localizationJobId: cmd.localizationJobId ?? null,
        stageRunId: cmd.stageRunId ?? null,
        params: cmd.params,
        inputHash: cmd.inputHash,
        requestedById: this.personId(),
        queuedAt,
        createdAt: queuedAt,
      },
      skipDuplicates: true,
    });
    await tx.$queryRaw`SELECT id FROM render_jobs WHERE idempotency_key = ${idempotencyKey} FOR UPDATE`;
    const job = await tx.renderJob.findUniqueOrThrow({ where: { idempotencyKey } });
    if (count > 0) {
      await this.send(tx, job);
      return { renderJobId: job.id, duplicate: false };
    }
    if (job.status === 'FAILED' || job.status === 'CANCELLED') {
      await this.restart(tx, job.id);
      return { renderJobId: job.id, duplicate: false };
    }
    if (job.status === 'RUNNING' && job.cancelRequestedAt) {
      // The worker goes on when it did not notice yet. When it did, its last step puts the job back into the queue.
      await tx.renderJob.update({
        where: { id: job.id },
        data: {
          cancelRequestedAt: null,
          cancelRequestedById: null,
          attempts: Math.min(job.attempts, job.maxAttempts - 1),
          queuedAt: this.nextRound(job),
        },
      });
    }
    return { renderJobId: job.id, duplicate: true };
  }

  /** Work that failed or was cancelled, once more: the same row, the same `params`, new attempts. */
  async restart(tx: Tx, renderJobId: string): Promise<void> {
    const job = await this.lock(tx, renderJobId);
    if (!job) throw notFound('render_job');
    if (job.status !== 'FAILED' && job.status !== 'CANCELLED')
      throw new AppError('INVALID_STATE', { currentState: job.status });
    const again = await tx.renderJob.update({
      where: { id: renderJobId },
      data: {
        status: 'QUEUED',
        attempts: 0,
        progressPct: 0,
        workerId: null,
        errorCode: null,
        errorMessage: null,
        cancelRequestedAt: null,
        cancelRequestedById: null,
        startedAt: null,
        finishedAt: null,
        requestedById: this.personId(),
        queuedAt: this.nextRound(job),
      },
    });
    await this.send(tx, again);
  }

  /** A waiting job ends now. A running one is told to stop, which takes some seconds. */
  async cancel(tx: Tx, renderJobId: string): Promise<void> {
    const job = await this.lock(tx, renderJobId);
    if (!job) throw notFound('render_job');
    if (job.status === 'CANCELLED' || job.cancelRequestedAt) return;
    if (job.status !== 'QUEUED' && job.status !== 'RUNNING') {
      throw new AppError('INVALID_STATE', { currentState: job.status });
    }
    const cancelled = await tx.renderJob.update({
      where: { id: renderJobId },
      data: { cancelRequestedAt: this.clock.now(), cancelRequestedById: this.personId() },
    });
    if (job.status === 'QUEUED') await this.end(tx, cancelled, 'CANCELLED', CANCELLED);
  }

  async find(renderJobId: string): Promise<RenderJobView | null> {
    const job = await this.prisma.renderJob.findUnique({ where: { id: renderJobId } });
    return job && viewOf(job);
  }

  /** One attempt, for the queue `media.render`. */
  async run(renderJobId: string, signal: AbortSignal): Promise<void> {
    const attempt = this.attempt(renderJobId, signal);
    this.running.add(attempt);
    try {
      await attempt;
    } finally {
      this.running.delete(attempt);
    }
  }

  /** A render lasts minutes, longer than the end of a process may take: it stops now and waits for the next process. */
  async beforeApplicationShutdown(): Promise<void> {
    this.ending.abort(new ProcessEnding());
    await Promise.race([Promise.allSettled(this.running), wait(ENDING_MS, undefined, { ref: false })]);
  }

  private async attempt(renderJobId: string, signal: AbortSignal): Promise<void> {
    const job = await this.claim(renderJobId);
    if (!job) return;
    const startedAt = process.hrtime.bigint();
    const stopped = new AbortController();
    const heartbeat = setInterval(() => {
      this.beat(job).catch((error: unknown) => stopped.abort(error));
    }, HEARTBEAT_MS);
    const seconds = () => Math.ceil(Number(process.hrtime.bigint() - startedAt) / 1e9);
    try {
      await inWorkDirectory(async (directory) => {
        const handler = this.handlers.get(job.kind);
        if (!handler) throw new PermanentJobError('NO_HANDLER', `Nothing renders ${job.kind}`);
        const result = await handler.run({
          job: viewOf(job),
          directory,
          signal: AbortSignal.any([signal, stopped.signal, this.ending.signal]),
          progress: (percent) => this.beat(job, percent),
        });
        try {
          await this.prisma.inTransaction(
            async (tx) => {
              await this.requireClaim(tx, job);
              await result.commit(tx);
              await this.end(tx, job, 'SUCCEEDED', null, {
                outputs: result.outputs ?? [],
                computeSeconds: seconds(),
              });
            },
            { timeoutMs: 30_000 },
          );
        } catch (error) {
          await this.discard(job, result);
          throw error;
        }
      }, job.id);
    } catch (error) {
      const told = [stopped.signal, this.ending.signal].find(({ aborted }) => aborted);
      await this.failed(job, told ? told.reason : error, seconds());
    } finally {
      clearInterval(heartbeat);
    }
  }

  /** Jobs whose worker died. Returns how many were taken from it. */
  async recover(): Promise<number> {
    const now = this.clock.now();
    const before = addMs(now, -WORKER_SILENCE_MS);
    const isDead = ({ updatedAt, workerId }: Pick<RenderJob, 'updatedAt' | 'workerId'>) =>
      updatedAt < before || (updatedAt < addMs(now, -ENDED_SILENCE_MS) && isEnded(workerId));
    const silent = await this.prisma.renderJob.findMany({
      where: { status: 'RUNNING', updatedAt: { lt: addMs(now, -ENDED_SILENCE_MS) } },
      select: { id: true, updatedAt: true, workerId: true },
      orderBy: { updatedAt: 'asc' },
      take: 100,
    });
    let recovered = 0;
    for (const { id } of silent.filter(isDead)) {
      await this.prisma.inTransaction(async (tx) => {
        const job = await this.lock(tx, id);
        if (job?.status !== 'RUNNING' || !isDead(job)) return;
        recovered += 1;
        this.logger.warn({ renderJobId: id, attempts: job.attempts }, 'The worker of a render job is gone');
        await this.retryOrEnd(
          tx,
          job,
          { code: 'WORKER_LOST', message: 'The worker stopped in the middle' },
          true,
        );
        // Before the commit: after it the next attempt may have a directory of the same name.
        await removeWorkOf(id);
      });
    }
    return recovered;
  }

  /** Null for work that the system starts by itself. */
  private personId(): string | null {
    const actor = this.context.peek()?.actor;
    return actor?.kind === 'user' ? actor.userId : null;
  }

  /** Part of the id of the queue job, so it must differ from the round before. */
  private nextRound({ queuedAt }: RenderJob): Date {
    return new Date(Math.max(this.clock.now().getTime(), queuedAt.getTime() + 1));
  }

  private async claim(id: string): Promise<RenderJob | null> {
    const now = this.clock.now();
    const workerId = `${THIS_COMPUTER}:${process.pid}:${randomUUID()}`;
    const { count } = await this.prisma.renderJob.updateMany({
      where: { id, status: 'QUEUED' },
      data: {
        status: 'RUNNING',
        attempts: { increment: 1 },
        workerId,
        startedAt: now,
        progressPct: 0,
        updatedAt: now,
      },
    });
    return count === 0 ? null : this.prisma.renderJob.findUnique({ where: { id, workerId } });
  }

  /**
   * Says that this worker is alive, and learns whether it should go on. Without an answer it does: minutes of work are
   * not thrown away because the database was busy once, and the last step asks again whose job this is.
   */
  private async beat(job: RenderJob, percent?: number): Promise<void> {
    const answer = await this.prisma.renderJob
      .updateMany({
        where: { id: job.id, status: 'RUNNING', workerId: job.workerId, cancelRequestedAt: null },
        data: {
          updatedAt: this.clock.now(),
          ...(percent === undefined ? {} : { progressPct: Math.min(99, Math.max(0, Math.round(percent))) }),
        },
      })
      .catch((error: unknown) => {
        this.logger.warn(
          { err: error, renderJobId: job.id },
          'The heartbeat of a render job was not written',
        );
        return null;
      });
    if (answer?.count === 0) throw new ClaimLost();
  }

  /** Files without a row are never found again, so they go at once. */
  private async discard(job: RenderJob, result: RenderResult): Promise<void> {
    try {
      // The answer of a commit can get lost on the way back. The files of a job that did succeed stay.
      const current = await this.prisma.renderJob.findUnique({
        where: { id: job.id },
        select: { status: true, workerId: true },
      });
      if (current?.status === 'SUCCEEDED' && current.workerId === job.workerId) return;
      await result.discard?.();
    } catch (error) {
      this.logger.warn({ err: error, renderJobId: job.id }, 'Files of a render job without a result stay');
    }
  }

  private async requireClaim(tx: Tx, job: RenderJob): Promise<void> {
    const current = await this.lock(tx, job.id);
    const isMine =
      current?.status === 'RUNNING' && current.workerId === job.workerId && !current.cancelRequestedAt;
    if (!isMine) throw new ClaimLost();
  }

  private async failed(job: RenderJob, error: unknown, computeSeconds: number): Promise<void> {
    const failure = describe(error);
    await this.prisma.inTransaction(async (tx) => {
      const current = await this.lock(tx, job.id);
      // Somebody else continues this job. Nothing that this worker made is visible.
      if (current?.status !== 'RUNNING' || current.workerId !== job.workerId) return;
      const mayRetry = !(error instanceof PermanentJobError);
      if (error instanceof ProcessEnding && !current.cancelRequestedAt) await this.giveBack(tx, current);
      else await this.retryOrEnd(tx, current, failure, mayRetry, computeSeconds);
    });
    if (!(error instanceof ClaimLost || error instanceof ProcessEnding)) {
      this.logger.error(
        { err: error, renderJobId: job.id, kind: job.kind, attempt: job.attempts },
        'A render job failed',
      );
    }
  }

  /** As if this attempt had never started. A little later, so that the ending process does not take it itself. */
  private async giveBack(tx: Tx, job: RenderJob): Promise<void> {
    const waiting = await tx.renderJob.update({
      where: { id: job.id },
      data: {
        status: 'QUEUED',
        workerId: null,
        progressPct: 0,
        attempts: { decrement: 1 },
        queuedAt: this.nextRound(job),
      },
    });
    await this.send(tx, waiting, addMs(this.clock.now(), ENDING_MS));
  }

  private async retryOrEnd(
    tx: Tx,
    job: RenderJob,
    failure: { code: string; message: string },
    mayRetry: boolean,
    computeSeconds?: number,
  ): Promise<void> {
    if (job.cancelRequestedAt) {
      await this.end(tx, job, 'CANCELLED', CANCELLED, { computeSeconds });
    } else if (!mayRetry || job.attempts >= job.maxAttempts) {
      await this.end(tx, job, 'FAILED', failure, { computeSeconds });
    } else {
      const waiting = await tx.renderJob.update({
        where: { id: job.id },
        data: {
          status: 'QUEUED',
          workerId: null,
          progressPct: 0,
          errorCode: failure.code,
          errorMessage: failure.message,
        },
      });
      await this.send(tx, waiting);
    }
  }

  private async end(
    tx: Tx,
    job: RenderJob,
    status: 'SUCCEEDED' | 'FAILED' | 'CANCELLED',
    failure: { code: string; message: string } | null,
    done: { outputs?: RenderOutput[]; computeSeconds?: number | undefined } = {},
  ): Promise<void> {
    if (failure) await this.handlers.get(job.kind)?.failed?.(tx, viewOf(job), failure);
    const { outputs, computeSeconds } = done;
    await tx.renderJob.update({
      where: { id: job.id },
      data: {
        status,
        finishedAt: this.clock.now(),
        errorCode: failure?.code ?? null,
        errorMessage: failure?.message ?? null,
        ...(status === 'SUCCEEDED' ? { progressPct: 100 } : {}),
        ...(outputs ? { outputs: outputs as unknown as Prisma.InputJsonArray } : {}),
        ...(computeSeconds === undefined ? {} : { computeSeconds }),
      },
    });
    await this.outbox.publish(tx, 'render.finished', {
      renderJobId: job.id,
      status,
      stageRunId: job.stageRunId,
      localizationJobId: job.localizationJobId,
    });
  }

  private async send(tx: Tx, job: RenderJob, startAfter?: Date): Promise<void> {
    await this.jobs.enqueue(
      'media.render',
      { renderJobId: job.id },
      {
        tx,
        priority: job.priority,
        dedupeKey: `${job.id}:${job.queuedAt.getTime()}:${job.attempts + 1}`,
        ...(startAfter ? { startAfter } : {}),
      },
    );
  }

  private async lock(tx: Tx, id: string): Promise<RenderJob | null> {
    await tx.$queryRaw`SELECT id FROM render_jobs WHERE id = ${id}::uuid FOR UPDATE`;
    return tx.renderJob.findUnique({ where: { id } });
  }
}

const CANCELLED = { code: 'CANCELLED', message: 'The job was cancelled' };

/** `worker_id` is the computer, its process and the attempt. */
const THIS_COMPUTER = hostname().slice(0, 64);
/** Whether the process of a worker of this computer is gone. Of other computers nobody here can say that. */
function isEnded(workerId: string | null): boolean {
  const [computer, pid] = workerId?.split(':') ?? [];
  if (computer !== THIS_COMPUTER) return false;
  try {
    process.kill(Number(pid), 0);
    return false;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ESRCH';
  }
}

function describe(error: unknown): { code: string; message: string } {
  if (!(error instanceof Error)) return { code: 'ERROR', message: String(error).slice(0, 2000) };
  const code = error instanceof PermanentJobError || error instanceof AppError ? error.code : error.name;
  return { code: code.slice(0, 64), message: withoutWorkPaths(error.message).slice(0, 2000) };
}

const viewOf = (job: RenderJob): RenderJobView => ({
  id: job.id,
  kind: job.kind,
  status: job.status,
  episodeId: job.episodeId,
  projectId: job.projectId,
  videoAssetId: job.videoAssetId,
  stageRunId: job.stageRunId,
  localizationJobId: job.localizationJobId,
  params: job.params as Prisma.JsonObject,
  outputs: (job.outputs ?? []) as unknown as RenderOutput[],
  errorCode: job.errorCode,
  errorMessage: job.errorMessage,
});
