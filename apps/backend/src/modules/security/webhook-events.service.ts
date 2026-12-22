import {
  WebhookSourceSchema,
  type Page,
  type SecurityWebhookEvent,
  type SecurityWebhookSource,
  type WebhookProcessingStatus,
  type WebhookSource,
} from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import type { Prisma, WebhookEvent, WebhookEventState } from '@prisma/client';
import { notFound } from '../../common/errors/app-error';
import { AuditService } from '../../kernel/audit/audit.service';
import { Clock } from '../../kernel/clock/clock';
import { decodeDateCursor, keysetWhere, toPage } from '../../kernel/util/pagination';
import { DAY, addMs, iso, isoOrNull } from '../../kernel/util/time';
import { PrismaService } from '../../prisma/prisma.service';
import { WebhookHandlers } from '../webhooks/webhooks.types';
import { WebhooksService } from '../webhooks/webhooks.service';
import { dayRange } from './security-refs';

export interface WebhookEventQuery {
  from?: string | undefined;
  to?: string | undefined;
  source?: WebhookSource[] | undefined;
  status?: WebhookProcessingStatus[] | undefined;
  isSignatureValid?: boolean | undefined;
  providerEventId?: string | undefined;
  cursor?: string | undefined;
  limit: number;
}

interface SourceRow {
  source: WebhookSource;
  provider_key: string;
  received: number;
  failed: number;
  dead: number;
  last_verified_at: Date | null;
}

/**
 * A45, webhooks: what each provider sent and how processing went. The stored body and headers never leave the server: they
 * can hold personal and payment data. A replay goes through `WebhooksService.replay`, whose handlers are idempotent.
 */
@Injectable()
export class WebhookEventsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly handlers: WebhookHandlers,
    private readonly webhooks: WebhooksService,
    private readonly audit: AuditService,
    private readonly clock: Clock,
  ) {}

  async sources(): Promise<{ items: SecurityWebhookSource[] }> {
    const dayAgo = addMs(this.clock.now(), -DAY);
    const [rows, rejected] = await Promise.all([
      this.prisma.$queryRaw<SourceRow[]>`
        SELECT e.source, coalesce(e.provider_key, '') AS provider_key,
               count(*) FILTER (WHERE e.received_at >= ${dayAgo})::int AS received,
               count(*) FILTER (WHERE e.received_at >= ${dayAgo} AND s.status = 'FAILED')::int AS failed,
               count(*) FILTER (WHERE s.status = 'DEAD')::int AS dead,
               max(e.received_at) FILTER (WHERE e.signature_valid) AS last_verified_at
        FROM webhook_events e
        LEFT JOIN webhook_event_states s ON s.webhook_event_id = e.id
        GROUP BY e.source, coalesce(e.provider_key, '')`,
      // Refused signatures are not stored as callbacks: the security event is the evidence (webhooks.service).
      // Refused ad proofs (rewarded-unlocks) carry the ad network instead of a source: counted against its callback.
      this.prisma.$queryRaw<{ source: string | null; network: string | null; provider_key: string; n: number }[]>`
        SELECT signals->>'source' AS source,
               CASE WHEN signals->>'rule' = 'ads.proof' THEN signals->>'network' END AS network,
               coalesce(signals->>'providerKey', '') AS provider_key, count(*)::int AS n
        FROM security_events
        WHERE type = 'WEBHOOK_REJECTED' AND occurred_at >= ${dayAgo}
        GROUP BY 1, 2, 3`,
    ]);
    const failures = new Map<string, number>();
    for (const row of rejected) {
      const parsed = WebhookSourceSchema.safeParse(row.source ?? (row.network ? AD_NETWORK_SOURCE[row.network] : undefined));
      // An event that names no known source cannot be placed on a provider line: it stays in the event log only.
      if (!parsed.success) continue;
      const key = `${parsed.data}|${row.provider_key}`;
      failures.set(key, (failures.get(key) ?? 0) + row.n);
    }
    const seen = new Set(rows.map((row) => row.source));
    const all: SourceRow[] = [
      ...rows,
      // A source that never sent anything still gets its line, with its configuration state.
      ...WebhookSourceSchema.options
        .filter((source) => !seen.has(source))
        .map((source) => ({ source, provider_key: '', received: 0, failed: 0, dead: 0, last_verified_at: null })),
    ];
    for (const key of failures.keys()) {
      const [source, providerKey] = key.split('|') as [WebhookSource, string];
      if (!all.some((row) => row.source === source && row.provider_key === providerKey)) {
        all.push({ source, provider_key: providerKey, received: 0, failed: 0, dead: 0, last_verified_at: null });
      }
    }
    return {
      items: all
        .sort((a, b) => a.source.localeCompare(b.source) || a.provider_key.localeCompare(b.provider_key))
        .map((row) => ({
          source: row.source,
          providerKey: row.provider_key || null,
          isConfigured: this.isConfigured(row.source, row.provider_key || null),
          lastVerifiedAt: isoOrNull(row.last_verified_at),
          last24Hours: {
            received: row.received,
            signatureFailures: failures.get(`${row.source}|${row.provider_key}`) ?? 0,
            duplicatesIgnored: null,
            failed: row.failed,
          },
          dead: row.dead,
        })),
    };
  }

  async events(query: WebhookEventQuery): Promise<Page<SecurityWebhookEvent>> {
    const cursor = decodeDateCursor(query.cursor);
    const where: Prisma.WebhookEventWhereInput = {
      AND: [
        dayRange('receivedAt', query.from, query.to),
        query.source?.length ? { source: { in: query.source } } : {},
        query.status?.length ? { state: { status: { in: query.status } } } : {},
        query.isSignatureValid === undefined ? {} : { signatureValid: query.isSignatureValid },
        query.providerEventId ? { providerEventId: query.providerEventId } : {},
        keysetWhere('receivedAt', cursor, 'desc'),
      ],
    };
    const rows = await this.prisma.webhookEvent.findMany({
      where,
      // Never the body or the headers.
      select: EVENT_FIELDS,
      orderBy: [{ receivedAt: 'desc' }, { id: 'desc' }],
      take: query.limit + 1,
    });
    return toPage(rows, query.limit, (row) => [iso(row.receivedAt), row.id], eventOf);
  }

  /** Only FAILED and DEAD events, else INVALID_STATE. A processed payment is never replayed, so nothing is paid twice. */
  async replay(eventId: string): Promise<SecurityWebhookEvent> {
    return this.prisma.inTransaction(async (tx) => {
      const before = await tx.webhookEventState.findUnique({ where: { webhookEventId: eventId } });
      if (!before) throw notFound('webhook_event');
      await this.webhooks.replay(tx, eventId);
      this.audit.record(tx, {
        action: 'security.webhook.replay',
        entityType: 'webhook_event',
        entityId: eventId,
        before: { status: before.status, attempts: before.attempts },
        after: { status: 'RECEIVED' },
      });
      const row = await tx.webhookEvent.findUniqueOrThrow({ where: { id: eventId }, select: EVENT_FIELDS });
      return eventOf(row);
    });
  }

  private isConfigured(source: WebhookSource, providerKey: string | null): boolean {
    const handler = this.handlers.get(source);
    if (!handler) return false;
    const status = handler.status(providerKey);
    return status === 'ACTIVE' || status === 'SANDBOX';
  }
}

/** The callback source that carries the server-side proof of each ad network; networks without a callback are absent. */
const AD_NETWORK_SOURCE: Readonly<Record<string, WebhookSource>> = {
  ADMOB: 'ADMOB_SSV',
  GAM_WEB: 'GAM_WEB_SSV',
  APPLIXIR_WEB: 'APPLIXIR_SSV',
};

const EVENT_FIELDS = {
  id: true,
  source: true,
  providerKey: true,
  providerEventId: true,
  eventType: true,
  environment: true,
  isTest: true,
  signatureValid: true,
  receivedAt: true,
  state: true,
} as const satisfies Prisma.WebhookEventSelect;

type EventRow = Pick<
  WebhookEvent,
  | 'id'
  | 'source'
  | 'providerKey'
  | 'providerEventId'
  | 'eventType'
  | 'environment'
  | 'isTest'
  | 'signatureValid'
  | 'receivedAt'
> & { state: WebhookEventState | null };

function eventOf(row: EventRow): SecurityWebhookEvent {
  return {
    id: row.id,
    source: row.source,
    providerKey: row.providerKey || null,
    providerEventId: row.providerEventId,
    eventType: row.eventType,
    environment: row.environment,
    isTest: row.isTest,
    isSignatureValid: row.signatureValid,
    status: row.state?.status ?? 'RECEIVED',
    attempts: row.state?.attempts ?? 0,
    lastError: row.state?.lastError ?? null,
    nextAttemptAt: isoOrNull(row.state?.nextAttemptAt),
    receivedAt: iso(row.receivedAt),
    processedAt: isoOrNull(row.state?.processedAt),
  };
}
