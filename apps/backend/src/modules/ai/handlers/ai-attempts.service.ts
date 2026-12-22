import { Injectable } from '@nestjs/common';
import type { AiErrorClass, GenerationAttempt, GenerationJob, Prisma } from '@prisma/client';
import { Clock } from '../../../kernel/clock/clock';
import { JobsService } from '../../../kernel/jobs/jobs.service';
import { PrismaService, type Tx } from '../../../prisma/prisma.service';
import type { AiAdapter } from '../adapters/adapter.types';
import { AiAdapterRegistry } from '../ai-adapter.registry';
import { AiBudgetsService } from '../ai-budgets.service';
import { AiGatewayService } from '../ai-gateway.service';
import { isFinal } from '../ai.views';

export type AttemptRow = GenerationAttempt & {
  job: GenerationJob;
  model: {
    id: string;
    key: string;
    capabilities: Prisma.JsonValue;
    wallTimeoutSec: number | null;
    maxConcurrency: number | null;
  };
  provider: { id: string; key: string; adapterKey: string; baseUrl: string | null; isMock: boolean };
};

const ATTEMPT_INCLUDE = {
  job: true,
  model: { select: { id: true, key: true, capabilities: true, wallTimeoutSec: true, maxConcurrency: true } },
  provider: { select: { id: true, key: true, adapterKey: true, baseUrl: true, isMock: true } },
} satisfies Prisma.GenerationAttemptInclude;

/** How long until the next status check: 5 s, growing to 30 s (spec 9.5). */
export const pollDelayMs = (poll: number): number => Math.min(30_000, 5_000 * Math.max(1, poll));

/**
 * The state changes that several AI handlers share. Every change of a job and its attempt happens in one transaction;
 * a final status always publishes `ai.job.finished` in it and gives back the unspent reservation.
 */
@Injectable()
export class AiAttemptsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly jobs: JobsService,
    private readonly gateway: AiGatewayService,
    private readonly budgets: AiBudgetsService,
    private readonly adapters: AiAdapterRegistry,
  ) {}

  async load(attemptId: string, tx?: Tx): Promise<AttemptRow | null> {
    return (await (tx ?? this.prisma).generationAttempt.findUnique({
      where: { id: attemptId },
      include: ATTEMPT_INCLUDE,
    })) as AttemptRow | null;
  }

  /** Locks the attempt row, so two runs of a handler do not both act. */
  async lock(tx: Tx, attemptId: string): Promise<AttemptRow | null> {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM generation_attempts WHERE id = ${attemptId}::uuid FOR UPDATE SKIP LOCKED`;
    return rows.length === 0 ? null : this.load(attemptId, tx);
  }

  adapterOf(attempt: Pick<AttemptRow, 'provider' | 'job'>): AiAdapter | null {
    return this.adapters.forTask(attempt.provider.adapterKey, attempt.job.taskType);
  }

  /** Ends a job that cannot go on: FAILED_NEEDS_REVIEW, with the reservation released. */
  async fail(
    tx: Tx,
    job: GenerationJob,
    attemptId: string | null,
    error: { errorClass: AiErrorClass; code: string; message: string; stageText: string },
  ): Promise<void> {
    const now = this.clock.now();
    if (attemptId) {
      await tx.generationAttempt.update({
        where: { id: attemptId },
        data: {
          status: 'FAILED',
          completedAt: now,
          errorClass: error.errorClass,
          errorCode: error.code.slice(0, 64),
          errorMessage: error.message.slice(0, 2000),
          updatedAt: now,
        },
      });
    }
    const updated = await tx.generationJob.update({
      where: { id: job.id },
      data: {
        status: 'FAILED_NEEDS_REVIEW',
        finishedAt: now,
        errorClass: error.errorClass,
        errorCode: error.code.slice(0, 64),
        errorMessage: error.stageText.slice(0, 2000),
        updatedAt: now,
      },
    });
    await this.budgets.release(tx, job.id);
    await this.circuit(tx, job.selectedModelId, false, error.errorClass);
    await this.gateway.finished(tx, updated);
  }

  /** Ends a job whose cancellation was asked for. */
  async cancelled(tx: Tx, job: GenerationJob, attemptId: string | null): Promise<void> {
    const now = this.clock.now();
    if (attemptId) {
      await tx.generationAttempt.update({
        where: { id: attemptId },
        data: { status: 'CANCELLED', completedAt: now, errorClass: 'CANCELLED', updatedAt: now },
      });
    }
    const updated = await tx.generationJob.update({
      where: { id: job.id },
      data: {
        status: 'CANCELLED',
        finishedAt: now,
        errorClass: 'CANCELLED',
        errorMessage: 'Отменено',
        cancelRequestedAt: job.cancelRequestedAt ?? now,
        updatedAt: now,
      },
    });
    await this.budgets.release(tx, job.id);
    await this.gateway.finished(tx, updated);
  }

  /** Puts a job back in the queue. With `consumed` false the attempt is taken back, as if it never happened. */
  async requeue(
    tx: Tx,
    job: GenerationJob,
    opts: {
      attemptId: string;
      consumed: boolean;
      delayMs: number;
      reason: { errorClass: AiErrorClass; code: string; message: string };
    },
  ): Promise<void> {
    const now = this.clock.now();
    const startAfter = new Date(now.getTime() + opts.delayMs);
    if (opts.consumed) {
      await tx.generationAttempt.update({
        where: { id: opts.attemptId },
        data: {
          status: 'FAILED',
          completedAt: now,
          errorClass: opts.reason.errorClass,
          errorCode: opts.reason.code.slice(0, 64),
          errorMessage: opts.reason.message.slice(0, 2000),
          updatedAt: now,
        },
      });
    } else {
      // It never reached the provider (for example the GPU lock was taken), so it costs no attempt (spec 9.5).
      await tx.generationAttempt.delete({ where: { id: opts.attemptId } });
    }
    await tx.generationJob.update({
      where: { id: job.id },
      data: {
        status: 'QUEUED',
        attemptCount: opts.consumed ? job.attemptCount : Math.max(0, job.attemptCount - 1),
        nextAttemptAt: startAfter,
        currentProviderRequestId: null,
        errorClass: opts.reason.errorClass,
        errorCode: opts.reason.code.slice(0, 64),
        errorMessage: opts.reason.message.slice(0, 2000),
        updatedAt: now,
      },
    });
    await this.gateway.enqueueDispatch(tx, job, startAfter);
  }

  /** Attempts left before a person has to decide. */
  attemptsLeft(job: GenerationJob): number {
    return job.maxAttempts + job.manualRetryCount - job.attemptCount;
  }

  async unknown(tx: Tx, job: GenerationJob, attemptId: string, message: string): Promise<void> {
    const now = this.clock.now();
    await tx.generationAttempt.update({
      where: { id: attemptId },
      data: {
        status: 'UNKNOWN',
        errorClass: 'UNKNOWN_STATE',
        errorMessage: message.slice(0, 2000),
        updatedAt: now,
      },
    });
    await tx.generationJob.update({
      where: { id: job.id },
      data: {
        status: 'UNKNOWN_NEEDS_RECONCILE',
        errorClass: 'UNKNOWN_STATE',
        errorCode: 'UNKNOWN_STATE',
        errorMessage: 'Статус неизвестен — сверяем с ComfyUI, повторно не отправляем',
        updatedAt: now,
      },
    });
    await this.jobs.enqueue(
      'ai.reconcile',
      { attemptId },
      { tx, singletonKey: attemptId, startAfter: new Date(now.getTime() + 30_000) },
    );
  }

  async schedulePoll(tx: Tx, attemptId: string, poll: number, delayMs: number): Promise<void> {
    await this.jobs.enqueue(
      'ai.poll',
      { attemptId, poll },
      { tx, startAfter: new Date(this.clock.now().getTime() + delayMs) },
    );
  }

  /** Rolling window of the circuit breaker (BR-1230). Opening it is P2; the counts are kept now. */
  async circuit(tx: Tx, modelId: string | null, ok: boolean, errorClass: AiErrorClass | null): Promise<void> {
    if (!modelId) return;
    const now = this.clock.now();
    await tx.aiModelCircuit.upsert({
      where: { modelId },
      create: {
        modelId,
        windowStart: now,
        windowCalls: 1,
        windowFailures: ok ? 0 : 1,
        lastErrorClass: ok ? null : errorClass,
      },
      update: {
        windowCalls: { increment: 1 },
        ...(ok ? {} : { windowFailures: { increment: 1 }, lastErrorClass: errorClass }),
      },
    });
  }

  isActive(job: GenerationJob): boolean {
    return !isFinal(job.status);
  }
}
