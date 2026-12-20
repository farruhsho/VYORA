import { Injectable } from '@nestjs/common';
import { Prisma, type GenerationJob } from '@prisma/client';
import { Clock } from '../../../kernel/clock/clock';
import { JobHandler, type JobContext, type JobHandlerOf } from '../../../kernel/jobs/job-handler';
import type { QueuePayloads } from '../../../kernel/jobs/jobs.registry';
import { PrismaService } from '../../../prisma/prisma.service';
import { ProviderError, isProviderError, type ModelRecipe } from '../adapters/adapter.types';
import { AiAdapterRegistry } from '../ai-adapter.registry';
import { ERROR_CLASS, stageTextFor } from '../ai-errors';
import { AiGatewayService } from '../ai-gateway.service';
import type { StoredCapabilities } from '../ai.types';
import { AiAttemptsService } from './ai-attempts.service';

/** How long to wait for a free model slot or GPU before asking again. */
const SLOT_WAIT_MS = 15_000;

interface Claimed {
  job: GenerationJob;
  attemptId: string;
  attemptNo: number;
  model: { key: string; capabilities: Prisma.JsonValue };
  adapterKey: string;
}

/**
 * `ai.dispatch {generationJobId}` (spec 9.5): claim the job, take the model slot, insert attempt n with the key
 * `jobId:n`, commit, then send it outside the transaction and store what the provider answered. A lost answer is never
 * sent again: the job goes to UNKNOWN_NEEDS_RECONCILE and `ai.reconcile` looks it up.
 */
@Injectable()
@JobHandler('ai.dispatch')
export class AiDispatchHandler implements JobHandlerOf<'ai.dispatch'> {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly gateway: AiGatewayService,
    private readonly attempts: AiAttemptsService,
    private readonly adapters: AiAdapterRegistry,
  ) {}

  async handle({ generationJobId }: QueuePayloads['ai.dispatch'], context: JobContext): Promise<void> {
    const claimed = await this.claim(generationJobId);
    if (!claimed) return;
    const { job, attemptId, model, adapterKey } = claimed;
    const adapter = this.adapters.forTask(adapterKey, job.taskType);
    if (!adapter) {
      await this.prisma.inTransaction((tx) =>
        this.attempts.fail(tx, job, attemptId, {
          errorClass: 'AUTH_OR_QUOTA',
          code: 'NO_ADAPTER',
          message: `No adapter ${adapterKey} in this build`,
          stageText: 'Нет адаптера',
        }),
      );
      return;
    }
    const recipe = ((model.capabilities as StoredCapabilities | null)?.recipe ?? {}) as ModelRecipe;
    let accepted: { providerRequestId: string; pollAfterMs: number };
    try {
      const input = await this.gateway.adapterInput(job, model.key, recipe);
      const result = await adapter.submit(input, {
        attemptKey: `${job.id}:${claimed.attemptNo}`,
        jobId: job.id,
      });
      accepted = { providerRequestId: result.providerRequestId, pollAfterMs: result.pollAfterMs };
    } catch (error) {
      await this.failedSubmit(job.id, attemptId, error, adapter.idempotentSubmit);
      context.logger.warn({ jobId: job.id, err: error }, 'An AI job was not accepted');
      return;
    }
    await this.recordSubmitted(job.id, attemptId, accepted);
  }

  /** Stores the provider's id and schedules the first status check. Separate, so a test can make it fail. */
  async recordSubmitted(
    jobId: string,
    attemptId: string,
    accepted: { providerRequestId: string; pollAfterMs: number },
  ): Promise<void> {
    await this.prisma.inTransaction(async (tx) => {
      const now = this.clock.now();
      await tx.generationAttempt.update({
        where: { id: attemptId },
        data: {
          status: 'SUBMITTED',
          providerRequestId: accepted.providerRequestId,
          submittedAt: now,
          lastStatusCheckAt: now,
          updatedAt: now,
        },
      });
      await tx.generationJob.update({
        where: { id: jobId },
        data: {
          status: 'RUNNING',
          currentProviderRequestId: accepted.providerRequestId,
          nextAttemptAt: null,
          updatedAt: now,
        },
      });
      await this.attempts.schedulePoll(tx, attemptId, 1, Math.max(1_000, accepted.pollAfterMs));
    });
  }

  private async claim(jobId: string): Promise<Claimed | null> {
    return this.prisma.inTransaction(async (tx) => {
      const rows = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM generation_jobs WHERE id = ${jobId}::uuid FOR UPDATE SKIP LOCKED`;
      if (rows.length === 0) return null;
      const job = await tx.generationJob.findUniqueOrThrow({ where: { id: jobId } });
      if (job.status === 'SUBMITTING') {
        // An earlier run sent it and stopped before it stored the answer: never send twice.
        const open = await tx.generationAttempt.findFirst({
          where: { jobId, attemptNo: job.attemptCount },
          select: { id: true },
        });
        if (open) await this.attempts.unknown(tx, job, open.id, 'The dispatch stopped after sending');
        return null;
      }
      if (job.status !== 'QUEUED' || !job.selectedModelId) return null;
      if (this.attempts.attemptsLeft(job) <= 0) {
        await this.attempts.fail(tx, job, null, {
          errorClass: job.errorClass ?? 'TRANSIENT',
          code: job.errorCode ?? 'ATTEMPTS_USED',
          message: 'No attempts left',
          stageText: job.errorMessage ?? 'Попытки закончились',
        });
        return null;
      }
      const model = await tx.aiModel.findUniqueOrThrow({
        where: { id: job.selectedModelId },
        include: {
          provider: true,
          prices: { where: { effectiveTo: null }, orderBy: { priceVersion: 'desc' }, take: 1 },
        },
      });
      // The model slot: at most maxConcurrency attempts of this model at a provider at once.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`ai-model:${model.id}`}, 0))`;
      const inFlight = await tx.generationAttempt.count({
        where: { modelId: model.id, status: { in: ['SUBMITTING', 'SUBMITTED', 'RUNNING'] } },
      });
      if (inFlight >= (model.maxConcurrency ?? 1)) {
        const startAfter = new Date(this.clock.now().getTime() + SLOT_WAIT_MS);
        await tx.generationJob.update({ where: { id: job.id }, data: { nextAttemptAt: startAfter } });
        await this.gateway.enqueueDispatch(tx, job, startAfter);
        return null;
      }
      const attemptNo = job.attemptCount + 1;
      const now = this.clock.now();
      let attemptId: string;
      try {
        // A savepoint: the cancel trigger (VY006) must not abort the whole transaction.
        await tx.$executeRaw`SAVEPOINT ai_attempt`;
        const attempt = await tx.generationAttempt.create({
          data: {
            jobId: job.id,
            attemptNo,
            modelId: model.id,
            providerId: model.providerId,
            isManualRetry: attemptNo >= (manualRetryFrom(job.input) ?? Number.POSITIVE_INFINITY),
            status: 'SUBMITTING',
            providerIdempotencyKey: `${job.id}:${attemptNo}`,
            priceVersion: model.prices[0]?.priceVersion ?? null,
            estimateMicrosUsd: job.estimateMicrosUsd,
            createdAt: now,
          },
        });
        await tx.$executeRaw`RELEASE SAVEPOINT ai_attempt`;
        attemptId = attempt.id;
      } catch (error) {
        if (!isCancelGuard(error)) throw error;
        await tx.$executeRaw`ROLLBACK TO SAVEPOINT ai_attempt`;
        await this.attempts.cancelled(tx, job, null);
        return null;
      }
      const updated = await tx.generationJob.update({
        where: { id: job.id },
        data: {
          status: 'SUBMITTING',
          attemptCount: attemptNo,
          startedAt: job.startedAt ?? now,
          nextAttemptAt: null,
          updatedAt: now,
        },
      });
      return { job: updated, attemptId, attemptNo, model, adapterKey: model.provider.adapterKey };
    });
  }

  private async failedSubmit(
    jobId: string,
    attemptId: string,
    error: unknown,
    idempotent: boolean,
  ): Promise<void> {
    const providerError = isProviderError(error)
      ? error
      : // An error we do not know may have happened after the request left: treat it as unknown unless a resend is safe.
        new ProviderError(idempotent ? 'TRANSIENT' : 'UNKNOWN_STATE', errorText(error), {
          mayHaveBeenAccepted: !idempotent,
        });
    await this.prisma.inTransaction(async (tx) => {
      const job = await tx.generationJob.findUniqueOrThrow({ where: { id: jobId } });
      const reason = {
        errorClass: ERROR_CLASS[providerError.code],
        code: providerError.code,
        message: providerError.message,
      };
      if (providerError.mayHaveBeenAccepted || providerError.code === 'UNKNOWN_STATE') {
        await this.attempts.unknown(tx, job, attemptId, providerError.message);
        return;
      }
      if (providerError.code === 'PROVIDER_CAPACITY') {
        await this.attempts.requeue(tx, job, {
          attemptId,
          consumed: false,
          delayMs: providerError.retryAfterMs ?? SLOT_WAIT_MS,
          reason: { ...reason, message: stageTextFor('PROVIDER_CAPACITY', providerError.message) },
        });
        return;
      }
      if (providerError.code === 'TRANSIENT' && this.attempts.attemptsLeft(job) > 0) {
        await this.attempts.requeue(tx, job, {
          attemptId,
          consumed: true,
          delayMs: providerError.retryAfterMs ?? 30_000 * job.attemptCount,
          reason,
        });
        return;
      }
      await this.attempts.fail(tx, job, attemptId, {
        ...reason,
        stageText: stageTextFor(providerError.code, providerError.message),
      });
    });
  }
}

function isCancelGuard(error: unknown): boolean {
  const text = error instanceof Error ? error.message : String(error);
  return (
    (error instanceof Prisma.PrismaClientKnownRequestError ||
      error instanceof Prisma.PrismaClientUnknownRequestError) &&
    /VY006|is cancelled/.test(text)
  );
}

const errorText = (error: unknown): string =>
  (error instanceof Error ? error.message : String(error)).slice(0, 2000);

/** The first attempt of the last manual retry, as `retry()` stores it in the job input. */
function manualRetryFrom(input: unknown): number | null {
  const from = (input as { manualRetryFrom?: unknown } | null)?.manualRetryFrom;
  return typeof from === 'number' && Number.isInteger(from) ? from : null;
}
