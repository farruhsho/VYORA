import type { WebhookAck, WebhookAiAck } from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import type { WebhookSource } from '@prisma/client';
import type { IncomingHttpHeaders } from 'node:http';
import { AppError, isAppError, notFound } from '../../common/errors/app-error';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { Clock } from '../../kernel/clock/clock';
import { CryptoService } from '../../kernel/crypto/crypto.service';
import type { RawReply } from '../../kernel/http/raw-reply';
import type { JobContext } from '../../kernel/jobs/job-handler';
import { PermanentJobError } from '../../kernel/jobs/job-handler';
import { QUEUES } from '../../kernel/jobs/jobs.registry';
import { JobsService } from '../../kernel/jobs/jobs.service';
import { MetricsService } from '../../kernel/metrics/metrics.service';
import { SecurityEventsService } from '../../kernel/security-events/security-events.service';
import { addMs } from '../../kernel/util/time';
import { WebhookHandlers, type StoredWebhookEvent, type WebhookRequest } from './webhooks.types';

const { timeoutSeconds, backoffSeconds } = QUEUES['webhooks.process'];
const DONE = ['PROCESSED', 'IGNORED'];

/** Receives callbacks of providers, stores each once and processes them in a job (NFR-SEC-05, NFR-AVAIL-04). */
@Injectable()
export class WebhooksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly handlers: WebhookHandlers,
    private readonly jobs: JobsService,
    private readonly clock: Clock,
    private readonly crypto: CryptoService,
    private readonly security: SecurityEventsService,
    private readonly metrics: MetricsService,
  ) {}

  async receive(source: WebhookSource, req: WebhookRequest): Promise<WebhookAck | WebhookAiAck | RawReply> {
    const handler = this.handlers.get(source);
    const status = handler?.status(req.providerKey);
    if (!handler || (status !== 'ACTIVE' && status !== 'SANDBOX')) {
      throw new AppError('INTEGRATION_AWAITING_CONFIGURATION', {
        integration: req.providerKey ?? source.toLowerCase(),
      });
    }
    const unstored = await handler.acknowledge?.(req);
    if (unstored) return { received: true, ...unstored };

    const event = await handler.verify(req).catch((error: unknown) => {
      if (isAppError(error) && error.code === 'WEBHOOK_SIGNATURE_INVALID') this.rejected(source, req);
      throw error;
    });
    const isNew = await this.prisma.inTransaction(async (tx) => {
      const now = this.clock.now();
      const id = this.crypto.newId();
      const { count } = await tx.webhookEvent.createMany({
        data: [
          {
            id,
            source,
            ...event,
            signatureValid: true,
            headers: evidenceOf(req.headers),
            rawBody: req.rawBody.toString('utf8'),
            receivedAt: now,
          },
        ],
        skipDuplicates: true,
      });
      if (count === 0) return false;
      await tx.webhookEventState.create({ data: { webhookEventId: id, createdAt: now } });
      await this.jobs.enqueue('webhooks.process', { webhookEventId: id }, { tx, dedupeKey: id });
      return true;
    });
    this.metrics.count('webhooks.received', { source, result: isNew ? 'stored' : 'duplicate' });
    return handler.reply?.(event) ?? { received: true };
  }

  /** Job `webhooks.process`. */
  async process(webhookEventId: string, job: JobContext): Promise<void> {
    const event = await this.claim(webhookEventId);
    if (!event) return;
    try {
      const handler = this.handlers.get(event.source);
      if (!handler) throw new Error(`Nothing handles ${event.source}`);
      const status = await handler.process(event);
      await this.prisma.webhookEventState.update({
        where: { webhookEventId },
        data: { status, processedAt: this.clock.now(), nextAttemptAt: null, lastError: null },
      });
    } catch (error) {
      const isDead = job.isLastAttempt || error instanceof PermanentJobError;
      const message = error instanceof Error ? error.message : String(error);
      await this.prisma.webhookEventState.update({
        where: { webhookEventId },
        data: {
          status: isDead ? 'DEAD' : 'FAILED',
          lastError: (isAppError(error) ? `${error.code}: ${message}` : message).slice(0, 2000),
          // The queue adds a random part, so this is the earliest time.
          nextAttemptAt: isDead
            ? null
            : addMs(this.clock.now(), backoffSeconds * 1000 * 2 ** (job.attempt - 1)),
        },
      });
      throw error;
    }
  }

  /** Processes a failed event again, for staff. Handlers are idempotent, so nothing is credited twice. */
  async replay(tx: Tx, webhookEventId: string): Promise<StoredWebhookEvent> {
    const event = await tx.webhookEvent.findUnique({ where: { id: webhookEventId } });
    if (!event) throw notFound('webhook event');
    const state = await this.lockState(tx, webhookEventId);
    if (state.status !== 'DEAD' && state.status !== 'FAILED') {
      throw new AppError('INVALID_STATE', { currentState: state.status });
    }
    await tx.webhookEventState.update({
      where: { webhookEventId },
      data: { status: 'RECEIVED', nextAttemptAt: null },
    });
    await this.jobs.enqueue(
      'webhooks.process',
      { webhookEventId },
      { tx, dedupeKey: `${webhookEventId}:replay:${state.attempts}` },
    );
    return event;
  }

  /** Null when the event is done or another worker is on it. The lock is short: a provider call must not hold it. */
  private async claim(webhookEventId: string): Promise<StoredWebhookEvent | null> {
    return this.prisma.inTransaction(async (tx) => {
      const state = await this.lockState(tx, webhookEventId);
      if (DONE.includes(state.status)) return null;
      const now = this.clock.now();
      // The queue gives up on a run after its timeout, so a later claim means that the first worker is gone.
      const isRunning = state.status === 'PROCESSING' && addMs(state.updatedAt, timeoutSeconds * 1000) > now;
      if (isRunning) throw new Error('Another worker processes this event');
      await tx.webhookEventState.update({
        where: { webhookEventId },
        data: { status: 'PROCESSING', attempts: { increment: 1 }, updatedAt: now },
      });
      return tx.webhookEvent.findUniqueOrThrow({ where: { id: webhookEventId } });
    });
  }

  private async lockState(tx: Tx, webhookEventId: string) {
    await tx.$queryRaw`SELECT 1 FROM webhook_event_states WHERE webhook_event_id = ${webhookEventId}::uuid FOR UPDATE`;
    return tx.webhookEventState.findUniqueOrThrow({ where: { webhookEventId } });
  }

  private rejected(source: WebhookSource, { providerKey }: WebhookRequest): void {
    this.metrics.count('webhooks.received', { source, result: 'rejected' });
    this.security.record({ type: 'WEBHOOK_REJECTED', severity: 'WARNING', signals: { source, providerKey } });
  }
}

/** Headers that prove or describe the call. Never bearer tokens, cookies or addresses. */
function evidenceOf(headers: IncomingHttpHeaders): Record<string, string> {
  return Object.fromEntries(
    Object.entries(headers).flatMap(([name, value]) =>
      typeof value === 'string' &&
      (name === 'content-type' || name === 'user-agent' || /signature|webhook-id/.test(name))
        ? [[name, value.slice(0, 4096)]]
        : [],
    ),
  );
}
