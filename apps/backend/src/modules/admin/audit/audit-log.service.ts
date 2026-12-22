import {
  hasPermission,
  type AdminAuditChain,
  type AdminAuditDetail,
  type AdminAuditRecord,
  type AuditResult,
  type Page,
} from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import type { AuditLog, Prisma } from '@prisma/client';
import { AppError, notFound } from '../../../common/errors/app-error';
import { AuditChainService } from '../../../kernel/audit/audit-chain';
import { AuditService } from '../../../kernel/audit/audit.service';
import { Clock } from '../../../kernel/clock/clock';
import type { UserActor } from '../../../kernel/context/actor';
import { ContextService } from '../../../kernel/context/request-context';
import { MetricsService } from '../../../kernel/metrics/metrics.service';
import { PortsService, USER_DIRECTORY, type UserDirectoryPort } from '../../../kernel/ports/ports';
import { decodeCursor, toPage } from '../../../kernel/util/pagination';
import { iso } from '../../../kernel/util/time';
import { PrismaService } from '../../../prisma/prisma.service';
import { OwnerAlerts } from '../alerts/owner-alerts';

export interface AuditListQuery {
  actorId?: string | undefined;
  action?: string | undefined;
  entityType?: string | undefined;
  entityId?: string | undefined;
  result?: AuditResult | undefined;
  flagged?: boolean | undefined;
  requestId?: string | undefined;
  from?: string | undefined;
  to?: string | undefined;
  /** IANA zone of `from` and `to`; UTC without it. */
  timeZone?: string | undefined;
  cursor?: string | undefined;
  limit: number;
}

/** The actions of a domain (ADM-017). Moderators and finance see these and nothing else. */
const DOMAINS = {
  'audit.moderation.read': [
    'moderation.',
    'copyright.',
    'content.series.unpublish',
    'content.episode.unpublish',
  ],
  'audit.finance.read': [
    'finance.',
    'billing.',
    'wallet.',
    'ads.rewarded_unlock.',
    'access.unlock.',
    'access.premium.',
  ],
} as const;

const VERIFY_ACTION = 'audit.chain.verify';
/** One check at a time over the whole log. */
const VERIFY_LOCK = 'audit-chain-verify';
const DAY_MS = 86_400_000;

/** The calendar day after `YYYY-MM-DD`. */
export const nextDay = (day: string): string =>
  new Date(Date.parse(`${day}T00:00:00.000Z`) + DAY_MS).toISOString().slice(0, 10);

/**
 * The instant a calendar day starts in an IANA zone: `2026-12-21` in `Asia/Bishkek` starts at 2026-12-20T18:00Z.
 * Without a zone the day is a UTC day.
 */
export function startOfDay(day: string, timeZone: string = 'UTC'): Date {
  const midnight = Date.parse(`${day}T00:00:00.000Z`);
  if (timeZone === 'UTC') return new Date(midnight);
  const clock = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  });
  /** Wall clock of the zone minus UTC, at an instant. */
  const offset = (at: number): number => {
    const parts = clock.formatToParts(at);
    const part = (type: string) => Number(parts.find((item) => item.type === type)?.value);
    const wall = Date.UTC(part('year'), part('month') - 1, part('day'), part('hour'), part('minute'), part('second'));
    return wall - Math.floor(at / 1000) * 1000;
  };
  // The second pass uses the offset at the guessed instant, which differs when a clock change falls between the two.
  const guess = midnight - offset(midnight);
  return new Date(midnight - offset(guess));
}

/** A31: the audit log, read only. Nothing in the product edits or deletes a record (BR-857). */
@Injectable()
export class AuditLogService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly chain: AuditChainService,
    private readonly audit: AuditService,
    private readonly alerts: OwnerAlerts,
    private readonly context: ContextService,
    private readonly ports: PortsService,
    private readonly metrics: MetricsService,
    private readonly clock: Clock,
  ) {}

  async list(query: AuditListQuery): Promise<Page<AdminAuditRecord>> {
    const actor = this.context.user();
    const cursor = decodeCursor(query.cursor);
    const where: Prisma.AuditLogWhereInput = {
      AND: [
        scopeOf(actor),
        query.action ? actionFilter(query.action) : {},
        query.actorId ? { actorUserId: query.actorId } : {},
        query.entityType ? { entityType: query.entityType } : {},
        query.entityId ? { entityId: query.entityId } : {},
        query.result ? { result: query.result } : {},
        query.flagged === undefined ? {} : { flagged: query.flagged },
        query.requestId ? { requestId: query.requestId } : {},
        query.from ? { occurredAt: { gte: startOfDay(query.from, query.timeZone) } } : {},
        query.to ? { occurredAt: { lt: startOfDay(nextDay(query.to), query.timeZone) } } : {},
        cursor ? { seq: { lt: BigInt(cursor[0] as number) } } : {},
      ],
    };
    const rows = await this.prisma.auditLog.findMany({
      where,
      orderBy: { seq: 'desc' },
      take: query.limit + 1,
    });
    const people = await this.people(rows);
    return toPage(
      rows,
      query.limit,
      (row) => [Number(row.seq), row.id],
      (row) => recordOf(row, people),
    );
  }

  /** A record of another domain answers like one that does not exist. */
  async get(id: string): Promise<AdminAuditDetail> {
    const actor = this.context.user();
    const row = await this.prisma.auditLog.findFirst({ where: { AND: [{ id }, scopeOf(actor)] } });
    if (!row) throw notFound('audit_log');
    const people = await this.people([row]);
    return {
      ...recordOf(row, people),
      changes: changesOf(row.before, row.after),
      userAgent: row.userAgent,
      prevHash: row.prevHash,
      hash: row.hash,
    };
  }

  /** The last check of the chain, started by a person or by the nightly job. */
  async lastCheck(): Promise<AdminAuditChain> {
    const [last] = await this.prisma.auditLog.findMany({
      where: { action: VERIFY_ACTION, result: 'SUCCESS' },
      orderBy: { seq: 'desc' },
      take: 1,
    });
    if (!last) return { state: 'NEVER_CHECKED', checkedAt: null, checkedRecords: 0, brokenAtSeq: null };
    const after = (last.after ?? {}) as {
      state?: 'VERIFIED' | 'BROKEN';
      checkedAt?: string;
      checkedRecords?: number;
      brokenAtSeq?: number | null;
    };
    return {
      state: after.state ?? 'VERIFIED',
      checkedAt: after.checkedAt ?? iso(last.occurredAt),
      checkedRecords: after.checkedRecords ?? 0,
      brokenAtSeq: after.brokenAtSeq ?? null,
    };
  }

  /** "Verify chain now" on A31. A second check while one runs is refused. */
  async verify(): Promise<AdminAuditChain> {
    const result = await this.check();
    if (!result) throw new AppError('CONFLICT');
    return result;
  }

  /**
   * Recomputes the chain (BR-857) and records the result, which A31 shows as the last check. A break alerts every owner
   * at once (BR-858) and raises the P0 alarm. The nightly job `audit.verify-chain` calls this as the system; null when a
   * check is running already.
   */
  async check(): Promise<AdminAuditChain | null> {
    const result = await this.prisma.inTransaction(
      async (tx) => {
        const [lock] = await tx.$queryRaw<{ taken: boolean }[]>`
          SELECT pg_try_advisory_xact_lock(hashtextextended(${VERIFY_LOCK}, 0)) AS taken`;
        if (!lock?.taken) return null;
        const report = await this.chain.verify();
        const broken = report.breaks[0];
        const checked: AdminAuditChain = {
          state: broken ? 'BROKEN' : 'VERIFIED',
          checkedAt: iso(this.clock.now()),
          checkedRecords: report.checked,
          brokenAtSeq: broken ? Number(broken.seq) : null,
        };
        this.audit.record(tx, {
          action: VERIFY_ACTION,
          entityType: 'audit_chain',
          entityId: null,
          after: { ...checked },
        });
        if (broken) await this.alerts.security(tx, 'AUDIT_CHAIN_BROKEN', broken.seq);
        return { checked, breaks: report.breaks };
      },
      { timeoutMs: 120_000 },
    );
    if (!result) return null;
    if (result.breaks.length > 0) {
      this.metrics.alert('audit.chain-broken', {
        checked: result.checked.checkedRecords,
        breaks: result.breaks.slice(0, 10),
      });
    }
    return result.checked;
  }

  private async people(rows: readonly AuditLog[]) {
    const ids = [...new Set(rows.flatMap(({ actorUserId }) => (actorUserId ? [actorUserId] : [])))];
    return ids.length
      ? this.ports.require<UserDirectoryPort>(USER_DIRECTORY).refs(ids)
      : new Map<string, { displayName: string }>();
  }
}

function scopeOf(actor: UserActor): Prisma.AuditLogWhereInput {
  if (hasPermission(actor.permissions, 'audit.read')) return {};
  const prefixes = Object.entries(DOMAINS).flatMap(([permission, actions]) =>
    hasPermission(actor.permissions, permission as keyof typeof DOMAINS) ? actions : [],
  );
  if (prefixes.length === 0) throw new AppError('FORBIDDEN', { permission: 'audit.read' });
  return { OR: prefixes.map((prefix) => ({ action: { startsWith: prefix } })) };
}

/** `finance.` is a group, anything else one exact action. */
const actionFilter = (action: string): Prisma.AuditLogWhereInput =>
  action.endsWith('.') ? { action: { startsWith: action } } : { action };

function recordOf(row: AuditLog, people: Map<string, { displayName: string }>): AdminAuditRecord {
  return {
    id: row.id,
    seq: Number(row.seq),
    occurredAt: iso(row.occurredAt),
    actor: {
      type: row.actorType,
      id: row.actorUserId,
      displayName: row.actorUserId ? (people.get(row.actorUserId)?.displayName ?? null) : null,
      roles: row.actorRoles,
    },
    action: row.action,
    entityType: row.entityType,
    entityId: row.entityId,
    reasonCode: row.reasonCode,
    reasonText: row.reasonText || null,
    approvalId: row.approvalId,
    requestId: row.requestId,
    ipHash: row.ipHash,
    result: row.result,
    flagged: row.flagged,
  };
}

/** Before and after, field by field, for the DiffView of the drawer. */
function changesOf(before: Prisma.JsonValue, after: Prisma.JsonValue): AdminAuditDetail['changes'] {
  const a = isObject(before) ? before : {};
  const b = isObject(after) ? after : {};
  const paths = [...new Set([...Object.keys(a), ...Object.keys(b)])].sort();
  return paths
    .filter((path) => JSON.stringify(a[path] ?? null) !== JSON.stringify(b[path] ?? null))
    .map((path) => ({ path, before: a[path] ?? null, after: b[path] ?? null }));
}

const isObject = (value: Prisma.JsonValue): value is Prisma.JsonObject =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
