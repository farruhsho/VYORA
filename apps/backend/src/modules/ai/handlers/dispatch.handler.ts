import { Injectable } from '@nestjs/common';
import { Prisma, type GenerationJob } from '@prisma/client';
import { Clock } from '../../../kernel/clock/clock';
import { JobHandler, type JobContext, type JobHandlerOf } from '../../../kernel/jobs/job-handler';
import type { QueuePayloads } from '../../../kernel/jobs/jobs.registry';
import { SettingsService } from '../../../kernel/settings/settings.service';
import { PrismaService } from '../../../prisma/prisma.service';
import { ProviderError, isProviderError, type ModelRecipe } from '../adapters/adapter.types';
import { AiAdapterRegistry } from '../ai-adapter.registry';
import { AiBudgetsService } from '../ai-budgets.service';
import { ERROR_CLASS, STAGE_TEXT, sellerTextFor, stageTextFor } from '../ai-errors';
import { AiGatewayService } from '../ai-gateway.service';
import { inForce, priceOfInput } from '../ai-prices';
import type { StoredCapabilities } from '../ai.types';
import { isFinal } from '../ai.views';
import { AiAttemptsService } from './ai-attempts.service';

/** How long to wait for a free model slot or GPU before asking again. */
const SLOT_WAIT_MS = 15_000;
/** A confirmed price is spent within this time or not at all: nobody should be billed for a click of yesterday. */
export const CONFIRMATION_TTL_MS = 2 * 60 * 60_000;
/** The id of a paid task is written down again when the database did not take it: without it the money is lost. */
const RECORD_RETRIES_MS = [200, 1_000, 3_000];

/** Why a paid take is not sent, although it was confirmed. */
interface Refusal {
  errorClass: 'INVALID_INPUT' | 'AUTH_OR_QUOTA' | 'BUDGET' | 'TRANSIENT';
  code: string;
  stageText: string;
}

/** Thrown directly before the request: nothing has left, so nothing can have been charged. */
class SendingStopped extends Error {
  constructor(readonly reason: Refusal | 'CANCELLED' | 'CLOSED') {
    super(`Not sent: ${typeof reason === 'string' ? reason : reason.code}`);
    this.name = 'SendingStopped';
  }
}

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
    private readonly settings: SettingsService,
    private readonly budgets: AiBudgetsService,
  ) {}

  async handle({ generationJobId }: QueuePayloads['ai.dispatch'], context: JobContext): Promise<void> {
    const claimed = await this.claim(generationJobId);
    if (!claimed) return;
    const { job, attemptId, model, adapterKey } = claimed;
    const adapter = this.adapters.forTask(adapterKey, job.taskType, model.key);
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
      const input = await this.gateway.adapterInput(job, model.key, recipe).catch((error: unknown) => {
        // Our own side failed before anything left, so it is never a lost answer.
        throw new ProviderError('TRANSIENT', errorText(error), {
          userText: 'Не удалось прочитать данные задания. Ничего не отправлено',
        });
      });
      const result = await adapter.submit(input, {
        attemptKey: `${job.id}:${claimed.attemptNo}`,
        jobId: job.id,
        beforeSend: () =>
          this.lookAgain(job.id, attemptId).catch((error: unknown) => {
            if (error instanceof SendingStopped) throw error;
            // Our database did not answer. The request has not left, so this is no lost answer either.
            throw new ProviderError('TRANSIENT', errorText(error), {
              userText:
                'Не удалось проверить задание перед отправкой. Ничего не отправлено, деньги не списаны',
            });
          }),
      });
      accepted = { providerRequestId: result.providerRequestId, pollAfterMs: result.pollAfterMs };
    } catch (error) {
      if (error instanceof SendingStopped) {
        await this.stopped(job.id, attemptId, error.reason);
        context.logger.log({ jobId: job.id }, error.message);
        return;
      }
      await this.failedSubmit(job.id, attemptId, error, adapter.idempotentSubmit);
      context.logger.warn({ jobId: job.id, err: error }, 'An AI job was not accepted');
      return;
    }
    if (!priceOfInput(job.input)) return this.recordSubmitted(job.id, attemptId, accepted);
    for (const wait of RECORD_RETRIES_MS) {
      try {
        return await this.recordSubmitted(job.id, attemptId, accepted);
      } catch (error) {
        context.logger.error(
          { jobId: job.id, providerRequestId: accepted.providerRequestId, err: error },
          'The id of a paid task was not stored yet',
        );
        await new Promise((done) => setTimeout(done, wait));
      }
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
      await tx.$queryRaw`SELECT id FROM generation_jobs WHERE id = ${jobId}::uuid FOR UPDATE`;
      const { status, cancelRequestedAt, input } = await tx.generationJob.findUniqueOrThrow({
        where: { id: jobId },
        select: { status: true, cancelRequestedAt: true, input: true },
      });
      if (isFinal(status)) {
        // The answer came after the job was closed as lost, and its money is booked: keep the id for a person.
        await tx.generationAttempt.update({
          where: { id: attemptId },
          data: { providerRequestId: accepted.providerRequestId, updatedAt: now },
        });
        return;
      }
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
          // What made it wait before is over.
          errorClass: null,
          errorCode: null,
          errorMessage: null,
          updatedAt: now,
        },
      });
      await this.attempts.schedulePoll(tx, attemptId, 1, Math.max(1_000, accepted.pollAfterMs));
      // Cancelled while the request was on its way: the first check is too late for the money of a paid take.
      if (cancelRequestedAt && priceOfInput(input)) await this.gateway.askSellerToStop(tx, jobId);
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
      const refusal = await this.paidRefusal(tx, job);
      if (refusal) {
        await this.attempts.fail(tx, job, null, {
          errorClass: refusal.errorClass,
          code: refusal.code,
          message: refusal.stageText,
          stageText: refusal.stageText,
        });
        return null;
      }
      const model = await tx.aiModel.findUniqueOrThrow({
        where: { id: job.selectedModelId },
        include: {
          provider: true,
          prices: { where: inForce(this.clock.now()), orderBy: { priceVersion: 'desc' }, take: 1 },
        },
      });
      // The model slot: at most maxConcurrency attempts of this model run at a provider at once.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`ai-model:${model.id}`}, 0))`;
      const open = await tx.generationAttempt.findMany({
        where: { modelId: model.id, status: { in: ['SUBMITTING', 'SUBMITTED', 'RUNNING'] } },
        select: { responseMeta: true, job: { select: { input: true } } },
      });
      const inFlight = open.filter((attempt) => !hasEndedAtSeller(attempt)).length;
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
            priceVersion: priceOfInput(job.input)?.priceVersion ?? model.prices[0]?.priceVersion ?? null,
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

  /**
   * The adapter calls it directly before the paid request. Between the claim and this moment the pictures were prepared,
   * which can take minutes: a cancellation or a switched off generation of that time must still stop the take.
   */
  private async lookAgain(jobId: string, attemptId: string): Promise<void> {
    await this.prisma.inTransaction(async (tx) => {
      const job = await tx.generationJob.findUniqueOrThrow({ where: { id: jobId } });
      const attempt = await tx.generationAttempt.findUniqueOrThrow({ where: { id: attemptId } });
      // The sweep gave this attempt up and counts it as lost: sending it now would be paid for a second time.
      if (isFinal(job.status)) throw new SendingStopped('CLOSED');
      if (job.cancelRequestedAt !== null) throw new SendingStopped('CANCELLED');
      if (job.status !== 'SUBMITTING' || attempt.status !== 'SUBMITTING') {
        throw new SendingStopped({
          errorClass: 'TRANSIENT',
          code: 'NOT_SENT',
          stageText: STAGE_TEXT.notSent,
        });
      }
      const refusal = await this.paidRefusal(tx, job);
      if (refusal) throw new SendingStopped(refusal);
    });
  }

  /** Ends a take that was stopped before its request left: its reservation goes back in full. */
  private async stopped(jobId: string, attemptId: string, reason: SendingStopped['reason']): Promise<void> {
    if (reason === 'CLOSED') return;
    await this.prisma.inTransaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM generation_jobs WHERE id = ${jobId}::uuid FOR UPDATE`;
      const job = await tx.generationJob.findUniqueOrThrow({ where: { id: jobId } });
      if (isFinal(job.status)) return;
      if (reason === 'CANCELLED') {
        await this.attempts.cancelled(tx, job, attemptId);
        return;
      }
      await this.attempts.fail(tx, job, attemptId, {
        errorClass: reason.errorClass,
        code: reason.code,
        message: reason.stageText,
        stageText: reason.stageText,
      });
    });
  }

  /**
   * The last look before money is spent (D-045): the price that was confirmed still applies, the confirmation is not old,
   * the limits hold the full amount and were not lowered since, and the owner has not switched generation off. Null: send
   * it.
   */
  private async paidRefusal(tx: Prisma.TransactionClient, job: GenerationJob): Promise<Refusal | null> {
    const price = priceOfInput(job.input);
    if (!price) return null;
    const now = this.clock.now();
    if (!(await this.settings.flagInTx(tx, 'ai_generation'))) {
      return { errorClass: 'AUTH_OR_QUOTA', code: 'SWITCHED_OFF', stageText: STAGE_TEXT.switchedOff };
    }
    const confirmedAt = Date.parse(price.confirmedAt ?? '');
    if (!(now.getTime() - confirmedAt < CONFIRMATION_TTL_MS)) {
      return { errorClass: 'INVALID_INPUT', code: 'CONFIRMATION_OLD', stageText: STAGE_TEXT.confirmationOld };
    }
    const row = await tx.aiModelPrice.findFirst({
      where: { id: price.priceId, modelId: job.selectedModelId!, ...inForce(now) },
    });
    if (!row || row.amountMicrosUsd !== BigInt(price.perSecondMicrosUsd)) {
      return { errorClass: 'INVALID_INPUT', code: 'PRICE_CHANGED', stageText: STAGE_TEXT.priceChanged };
    }
    const held = await tx.aiBudgetReservation.findMany({
      where: { jobId: job.id, status: 'RESERVED' },
      select: { amountMicrosUsd: true, budget: { select: { scope: true } } },
    });
    const holds = (scope: string) =>
      held.some((row) => row.budget.scope === scope && row.amountMicrosUsd >= BigInt(price.totalMicrosUsd));
    if (!holds('PLATFORM_DAILY') || !holds('PLATFORM_MONTHLY')) {
      return { errorClass: 'BUDGET', code: 'NOT_RESERVED', stageText: STAGE_TEXT.notReserved };
    }
    if (await this.budgets.isOverLimit(tx, job.id)) {
      return { errorClass: 'BUDGET', code: 'LIMIT_LOWERED', stageText: STAGE_TEXT.limitLowered };
    }
    return null;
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
      const paid = priceOfInput(job.input) !== null;
      const stageText = paid
        ? sellerTextFor(providerError)
        : stageTextFor(providerError.code, providerError.message);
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
          reason: { ...reason, message: stageText },
        });
        return;
      }
      // A paid take is sent once per confirmation, also when the first try did not reach the seller.
      if (!paid && providerError.code === 'TRANSIENT' && this.attempts.attemptsLeft(job) > 0) {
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
        stageText,
        ...(providerError.mayBeCharged ? { charge: 'FULL' as const } : {}),
      });
    });
  }
}

/**
 * A paid take that the seller has finished: `ai.poll` stored its files, and only our download is left, which may be tried
 * for 23 hours. It runs nowhere, so it takes no place from the next take. A local one keeps its place until its import is
 * done, because the cleanup after it frees the GPU.
 */
const hasEndedAtSeller = ({
  responseMeta,
  job,
}: {
  responseMeta: Prisma.JsonValue;
  job: { input: Prisma.JsonValue };
}): boolean =>
  priceOfInput(job.input) !== null && (responseMeta as { files?: unknown } | null)?.files !== undefined;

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
