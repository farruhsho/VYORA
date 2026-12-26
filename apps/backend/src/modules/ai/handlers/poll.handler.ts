import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { Clock } from '../../../kernel/clock/clock';
import { JobHandler, type JobContext, type JobHandlerOf } from '../../../kernel/jobs/job-handler';
import type { QueuePayloads } from '../../../kernel/jobs/jobs.registry';
import { JobsService } from '../../../kernel/jobs/jobs.service';
import { PrismaService } from '../../../prisma/prisma.service';
import { ProviderError, type PollResult } from '../adapters/adapter.types';
import { ERROR_CLASS, STAGE_TEXT, sellerTextFor, stageTextFor } from '../ai-errors';
import { priceOfInput } from '../ai-prices';
import { CANCEL_TOO_LATE, isFinal } from '../ai.views';
import { AiAttemptsService, cancelCameLate, pollDelayMs } from './ai-attempts.service';

/** Default wall time of a video take when the model row has none (BR-1229). */
const DEFAULT_WALL_TIMEOUT_SEC = 1800;
/** A paid seller may need a moment to know its own new task. After this time the task is gone. */
const YOUNG_TASK_MS = 15 * 60_000;

/**
 * `ai.poll {attemptId, poll}` (spec 9.5): RUNNING asks again with a backoff of 5 to 30 s and enforces the wall time;
 * DONE hands the files to `ai.import`; FAILED retries a transient error while attempts remain, otherwise the job waits
 * for a person (FAILED_NEEDS_REVIEW). A cancelled job is stopped at the provider here.
 *
 * A paid take is different where money is involved (D-045): a cancellation that comes too late still brings the take that
 * was paid for, a failure is never sent again, and a task the seller no longer knows is booked at its full price.
 *
 * With `cancel` it only asks the seller to stop, at the moment of the cancellation. The planned checks go on beside it, so
 * it plans none, and a seller that did not answer is asked again by the next of them.
 */
@Injectable()
@JobHandler('ai.poll')
export class AiPollHandler implements JobHandlerOf<'ai.poll'> {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly jobs: JobsService,
    private readonly attempts: AiAttemptsService,
  ) {}

  async handle(
    { attemptId, poll, cancel: onlyCancel }: QueuePayloads['ai.poll'],
    context: JobContext,
  ): Promise<void> {
    const attempt = await this.attempts.load(attemptId);
    if (!attempt || !attempt.providerRequestId) return;
    if (!['SUBMITTED', 'RUNNING'].includes(attempt.status) || isFinal(attempt.job.status)) return;
    const adapter = this.attempts.adapterOf(attempt);
    if (!adapter) return;
    const requestId = attempt.providerRequestId;
    const paid = priceOfInput(attempt.job.input) !== null;
    const cancelAsked = attempt.job.cancelRequestedAt !== null;
    let tooLate = cancelCameLate(attempt.responseMeta);

    if (cancelAsked && !tooLate) {
      const outcome = await adapter.cancel(requestId).catch((error: unknown) => {
        context.logger.warn({ err: error, attemptId }, 'The provider did not confirm the cancellation');
        return paid ? ('UNKNOWN' as const) : undefined;
      });
      if (!paid || outcome === 'STOPPED') {
        await this.prisma.inTransaction(async (tx) => {
          // Another check may hold the row. The seller says «stopped» once, so this waits for it.
          const locked = await this.attempts.lockWaiting(tx, attemptId);
          if (locked && !isFinal(locked.job.status)) await this.attempts.cancelled(tx, locked.job, attemptId);
        });
        return;
      }
      tooLate = outcome === 'TOO_LATE';
      if (tooLate) await this.prisma.inTransaction((tx) => this.cameLate(tx, attemptId));
    }
    if (onlyCancel) return;

    let result: PollResult;
    try {
      result = await adapter.poll(requestId);
    } catch (error) {
      // The provider did not answer this time; ask again. The wall time below still applies.
      result = { state: 'RUNNING', progress: null };
      context.logger.warn({ err: error, attemptId }, 'A status check failed');
    }
    const now = this.clock.now();
    const wallSec = attempt.model.wallTimeoutSec ?? DEFAULT_WALL_TIMEOUT_SEC;
    const startedAt = attempt.submittedAt ?? attempt.createdAt;
    const overtime = now.getTime() - startedAt.getTime() > wallSec * 1000;

    await this.prisma.inTransaction(async (tx) => {
      // Waits for a cancellation that writes its answer: this check plans the next one, so it must not give up its turn.
      const locked = await this.attempts.lockWaiting(tx, attemptId);
      if (!locked || !['SUBMITTED', 'RUNNING'].includes(locked.status) || isFinal(locked.job.status)) return;
      const job = locked.job;
      const checks = { statusChecks: { increment: 1 }, lastStatusCheckAt: now, updatedAt: now };
      switch (result.state) {
        case 'RUNNING': {
          if (overtime && paid) {
            await this.expired(tx, job, attemptId, `No result after ${wallSec} s`);
            return;
          }
          if (overtime) {
            await adapter.cancel(requestId).catch(() => undefined);
            await this.attempts.fail(tx, job, attemptId, {
              errorClass: 'TRANSIENT',
              code: 'WALL_TIMEOUT',
              message: `No result after ${wallSec} s`,
              stageText: STAGE_TEXT.timedOut,
            });
            return;
          }
          await tx.generationAttempt.update({
            where: { id: attemptId },
            data: {
              ...checks,
              status: 'RUNNING',
              responseMeta: {
                progress: result.progress,
                // The answer to a cancellation may have come while this check was on its way.
                ...(tooLate || cancelCameLate(locked.responseMeta) ? { cancel: 'TOO_LATE' } : {}),
              } as Prisma.InputJsonValue,
            },
          });
          await this.attempts.schedulePoll(tx, attemptId, poll + 1, pollDelayMs(poll));
          return;
        }
        case 'DONE': {
          await tx.generationAttempt.update({
            where: { id: attemptId },
            data: {
              ...checks,
              status: 'RUNNING',
              responseMeta: { files: result.files, meta: result.meta } as unknown as Prisma.InputJsonValue,
            },
          });
          // Asked again after an import that never ended (a stopped process): that one needs a job of its own.
          const again = (locked.responseMeta as { files?: unknown } | null)?.files !== undefined;
          await this.jobs.enqueue(
            'ai.import',
            { attemptId },
            { tx, ...(again ? {} : { dedupeKey: `import:${attemptId}` }) },
          );
          return;
        }
        case 'CANCELLED':
          await this.attempts.cancelled(tx, job, attemptId);
          return;
        case 'NOT_FOUND':
          if (paid) {
            if (now.getTime() - startedAt.getTime() < YOUNG_TASK_MS) {
              await tx.generationAttempt.update({ where: { id: attemptId }, data: checks });
              await this.attempts.schedulePoll(tx, attemptId, poll + 1, pollDelayMs(poll));
            } else if (job.cancelRequestedAt) {
              await this.attempts.cancelled(tx, job, attemptId, 'FULL');
            } else {
              await this.expired(tx, job, attemptId, 'The seller does not know this task any more');
            }
            return;
          }
          await this.attempts.unknown(tx, job, attemptId, 'The provider does not know this request');
          return;
        case 'FAILED':
          await this.failed(tx, job, attemptId, result.error);
          return;
      }
    });
  }

  /** The seller had already begun: the take goes on, and the person who cancelled it learns that at once. */
  private async cameLate(tx: Prisma.TransactionClient, attemptId: string): Promise<void> {
    const locked = await this.attempts.lockWaiting(tx, attemptId);
    if (!locked || isFinal(locked.job.status)) return;
    const now = this.clock.now();
    await tx.generationAttempt.update({
      where: { id: attemptId },
      data: {
        responseMeta: {
          ...(locked.responseMeta as Prisma.JsonObject | null),
          cancel: 'TOO_LATE',
        } as Prisma.InputJsonValue,
        updatedAt: now,
      },
    });
    // A finished take that waits for its file already has a more important text.
    if (locked.job.errorCode !== null) return;
    await tx.generationJob.update({
      where: { id: locked.jobId },
      data: { errorCode: CANCEL_TOO_LATE, errorMessage: STAGE_TEXT.cancelTooLate, updatedAt: now },
    });
  }

  /** The task is gone at the seller. Whether it ran is unknown, so its full price counts as spent. */
  private expired(
    tx: Prisma.TransactionClient,
    job: Parameters<AiAttemptsService['fail']>[1],
    attemptId: string,
    message: string,
  ): Promise<void> {
    return this.attempts.fail(tx, job, attemptId, {
      errorClass: 'UNKNOWN_STATE',
      code: 'TASK_EXPIRED',
      message,
      stageText: STAGE_TEXT.taskExpired,
      charge: 'FULL',
    });
  }

  private async failed(
    tx: Prisma.TransactionClient,
    job: Parameters<AiAttemptsService['fail']>[1],
    attemptId: string,
    error: ProviderError,
  ): Promise<void> {
    const reason = { errorClass: ERROR_CLASS[error.code], code: error.code, message: error.message };
    if (priceOfInput(job.input)) {
      if (job.cancelRequestedAt) {
        await this.attempts.cancelled(tx, job, attemptId, error.mayBeCharged ? 'FULL' : undefined);
        return;
      }
      // Another try costs money, so it needs another confirmation.
      await this.attempts.fail(tx, job, attemptId, {
        ...reason,
        stageText: sellerTextFor(error),
        ...(error.mayBeCharged ? { charge: 'FULL' as const } : {}),
      });
      return;
    }
    const retryable = error.code === 'TRANSIENT' || error.code === 'PROVIDER_CAPACITY';
    if (retryable && this.attempts.attemptsLeft(job) > 0) {
      await this.attempts.requeue(tx, job, {
        attemptId,
        consumed: true,
        delayMs: error.retryAfterMs ?? 30_000,
        reason: { ...reason, message: stageTextFor(error.code, error.message) },
      });
      return;
    }
    await this.attempts.fail(tx, job, attemptId, {
      ...reason,
      stageText: stageTextFor(error.code, error.message),
    });
  }
}
