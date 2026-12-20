import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { Clock } from '../../../kernel/clock/clock';
import { JobHandler, type JobContext, type JobHandlerOf } from '../../../kernel/jobs/job-handler';
import type { QueuePayloads } from '../../../kernel/jobs/jobs.registry';
import { JobsService } from '../../../kernel/jobs/jobs.service';
import { PrismaService } from '../../../prisma/prisma.service';
import { ProviderError, type PollResult } from '../adapters/adapter.types';
import { ERROR_CLASS, STAGE_TEXT, stageTextFor } from '../ai-errors';
import { isFinal } from '../ai.views';
import { AiAttemptsService, pollDelayMs } from './ai-attempts.service';

/** Default wall time of a video take when the model row has none (BR-1229). */
const DEFAULT_WALL_TIMEOUT_SEC = 1800;

/**
 * `ai.poll {attemptId, poll}` (spec 9.5): RUNNING asks again with a backoff of 5 to 30 s and enforces the wall time;
 * DONE hands the files to `ai.import`; FAILED retries a transient error while attempts remain, otherwise the job waits
 * for a person (FAILED_NEEDS_REVIEW). A cancelled job is stopped at the provider here.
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

  async handle({ attemptId, poll }: QueuePayloads['ai.poll'], context: JobContext): Promise<void> {
    const attempt = await this.attempts.load(attemptId);
    if (!attempt || !attempt.providerRequestId) return;
    if (!['SUBMITTED', 'RUNNING'].includes(attempt.status) || isFinal(attempt.job.status)) return;
    const adapter = this.attempts.adapterOf(attempt);
    if (!adapter) return;
    const requestId = attempt.providerRequestId;

    if (attempt.job.cancelRequestedAt) {
      await adapter
        .cancel(requestId)
        .catch((error: unknown) =>
          context.logger.warn({ err: error, attemptId }, 'The provider did not confirm the cancellation'),
        );
      await this.prisma.inTransaction(async (tx) => {
        const locked = await this.attempts.lock(tx, attemptId);
        if (locked && !isFinal(locked.job.status)) await this.attempts.cancelled(tx, locked.job, attemptId);
      });
      return;
    }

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
      const locked = await this.attempts.lock(tx, attemptId);
      if (!locked || !['SUBMITTED', 'RUNNING'].includes(locked.status) || isFinal(locked.job.status)) return;
      const job = locked.job;
      const checks = { statusChecks: { increment: 1 }, lastStatusCheckAt: now, updatedAt: now };
      switch (result.state) {
        case 'RUNNING': {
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
              responseMeta: { progress: result.progress } as Prisma.InputJsonValue,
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
          await this.jobs.enqueue('ai.import', { attemptId }, { tx, dedupeKey: `import:${attemptId}` });
          return;
        }
        case 'NOT_FOUND':
          await this.attempts.unknown(tx, job, attemptId, 'The provider does not know this request');
          return;
        case 'FAILED':
          await this.failed(tx, job, attemptId, result.error);
          return;
      }
    });
  }

  private async failed(
    tx: Prisma.TransactionClient,
    job: Parameters<AiAttemptsService['fail']>[1],
    attemptId: string,
    error: ProviderError,
  ): Promise<void> {
    const reason = { errorClass: ERROR_CLASS[error.code], code: error.code, message: error.message };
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
