import { Injectable } from '@nestjs/common';
import { Clock } from '../../../kernel/clock/clock';
import { JobHandler, type JobContext, type JobHandlerOf } from '../../../kernel/jobs/job-handler';
import type { QueuePayloads } from '../../../kernel/jobs/jobs.registry';
import { JobsService } from '../../../kernel/jobs/jobs.service';
import { PrismaService } from '../../../prisma/prisma.service';
import { STAGE_TEXT } from '../ai-errors';
import { priceOfInput } from '../ai-prices';
import { CANCEL_TOO_LATE, NOT_FOUND_AT_PROVIDER, isFinal } from '../ai.views';
import { AiAttemptsService, cancelCameLate } from './ai-attempts.service';

/**
 * `ai.reconcile {attemptId}` (spec 9.5): asks the provider what it has for this job and goes on polling when it has it.
 * It NEVER sends the job again: a request that was lost after sending is not resubmitted (BR-1226), the job waits for
 * a person instead («не найдено в ComfyUI»), who may then retry it: the provider confirmed that nothing runs.
 *
 * A paid seller cannot search by our id. When its own id is known, polling goes on; when the answer was lost before the
 * id arrived, the task may be running, so the job ends and its full price counts as spent (D-045).
 */
@Injectable()
@JobHandler('ai.reconcile')
export class AiReconcileHandler implements JobHandlerOf<'ai.reconcile'> {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly jobs: JobsService,
    private readonly attempts: AiAttemptsService,
  ) {}

  async handle({ attemptId }: QueuePayloads['ai.reconcile'], context: JobContext): Promise<void> {
    const attempt = await this.attempts.load(attemptId);
    if (!attempt || isFinal(attempt.job.status)) return;
    if (!['SUBMITTING', 'UNKNOWN', 'SUBMITTED', 'RUNNING'].includes(attempt.status)) return;
    const adapter = this.attempts.adapterOf(attempt);
    if (!adapter) return;
    // Throws when the provider cannot be asked now: the queue tries again later.
    const found = adapter.findByJob
      ? await adapter.findByJob(attempt.jobId)
      : attempt.providerRequestId
        ? { providerRequestId: attempt.providerRequestId }
        : null;
    await this.prisma.inTransaction(async (tx) => {
      const locked = await this.attempts.lock(tx, attemptId);
      if (!locked || isFinal(locked.job.status)) return;
      const now = this.clock.now();
      if (!found && !adapter.findByJob) {
        await this.attempts.fail(tx, locked.job, attemptId, {
          errorClass: 'UNKNOWN_STATE',
          code: 'ANSWER_LOST',
          message: 'The answer to the submission was lost; the seller cannot search by our id',
          stageText: priceOfInput(locked.job.input) ? STAGE_TEXT.answerLost : STAGE_TEXT.answerPending,
          charge: 'FULL',
        });
        return;
      }
      if (!found) {
        await this.attempts.fail(tx, locked.job, attemptId, {
          errorClass: 'UNKNOWN_STATE',
          // Confirmed absent: a person may retry it (nothing is running), the job is never resent by itself.
          code: NOT_FOUND_AT_PROVIDER,
          message: 'The provider has no request for this job',
          stageText: STAGE_TEXT.notFound,
        });
        return;
      }
      await tx.generationAttempt.update({
        where: { id: attemptId },
        data: {
          status: 'SUBMITTED',
          providerRequestId: found.providerRequestId,
          submittedAt: locked.submittedAt ?? now,
          lastStatusCheckAt: now,
          errorClass: null,
          errorMessage: null,
          updatedAt: now,
        },
      });
      await tx.generationJob.update({
        where: { id: locked.jobId },
        data: {
          status: 'RUNNING',
          currentProviderRequestId: found.providerRequestId,
          // The person who cancelled too late still has to know it.
          ...(cancelCameLate(locked.responseMeta)
            ? { errorClass: null, errorCode: CANCEL_TOO_LATE, errorMessage: STAGE_TEXT.cancelTooLate }
            : { errorClass: null, errorCode: null, errorMessage: null }),
          updatedAt: now,
        },
      });
      await this.jobs.enqueue('ai.poll', { attemptId, poll: 1 }, { tx });
    });
    context.logger.log({ attemptId, found: found !== null }, 'An AI attempt was reconciled');
  }
}
