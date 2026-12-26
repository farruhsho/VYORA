import type {
  Page,
  SecurityCenterOverview,
  SecurityEventType,
  SecurityLogItem,
  SecuritySeverity,
} from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import type { Prisma, SecurityEvent } from '@prisma/client';
import { AppConfig } from '../../config/app-config.service';
import { Clock } from '../../kernel/clock/clock';
import { decodeDateCursor, keysetWhere, toPage } from '../../kernel/util/pagination';
import { DAY, addMs, iso } from '../../kernel/util/time';
import { PrismaService } from '../../prisma/prisma.service';
import { SecurityPeople, cleanSignals, dayRange, networkRefOf, type PersonRef } from './security-refs';

export interface SecurityEventQuery {
  from?: string | undefined;
  to?: string | undefined;
  type?: SecurityEventType[] | undefined;
  severity?: SecuritySeverity[] | undefined;
  userId?: string | undefined;
  countryCode?: string | undefined;
  cursor?: string | undefined;
  limit: number;
}

const LATEST_IMPORTANT = 10;
const VERIFY_ACTION = 'audit.chain.verify';

/** A45: what needs attention, and the security events as they were written (`kernel/security-events`). Read only. */
@Injectable()
export class SecurityCenterService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly people: SecurityPeople,
    private readonly config: AppConfig,
    private readonly clock: Clock,
  ) {}

  async overview(): Promise<SecurityCenterOverview> {
    const now = this.clock.now();
    const dayAgo = addMs(now, -DAY);
    const weekAgo = addMs(now, -7 * DAY);
    const [
      [staff],
      lockedSignIns,
      openRiskFlags,
      infectedFiles,
      openDeadLetters,
      chain,
      scan,
      latest,
      counts,
    ] = await Promise.all([
      // A staff role that requires two steps, held by somebody without an enrolled authenticator (ROLE-003).
      this.prisma.$queryRaw<{ n: number }[]>`
        SELECT count(DISTINCT u.id)::int AS n
        FROM users u
        JOIN user_role_assignments a ON a.user_id = u.id AND a.revoked_at IS NULL
          AND (a.expires_at IS NULL OR a.expires_at > ${now})
        JOIN roles r ON r.id = a.role_id AND r.is_staff AND r.requires_mfa
        WHERE u.deleted_at IS NULL AND u.mfa_enrolled_at IS NULL`,
      this.prisma.user.count({ where: { loginLockedUntil: { gt: now } } }),
      this.prisma.riskFlag.count({ where: { status: 'OPEN' } }),
      this.prisma.mediaAsset.count({ where: { scanStatus: 'INFECTED', deletedAt: null } }),
      this.prisma.deadLetterJob.count({ where: { status: 'OPEN' } }),
      this.prisma.auditLog.findFirst({
        where: { action: VERIFY_ACTION, result: 'SUCCESS' },
        orderBy: { seq: 'desc' },
      }),
      this.prisma.uploadScan.findFirst({ orderBy: { scannedAt: 'desc' } }),
      this.prisma.securityEvent.findMany({
        where: { severity: { in: ['HIGH', 'CRITICAL'] }, occurredAt: { gte: weekAgo } },
        orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
        take: LATEST_IMPORTANT,
      }),
      this.prisma.$queryRaw<
        { type: SecurityEventType; severity: SecuritySeverity; day: number; week: number }[]
      >`
        SELECT type, severity,
               count(*) FILTER (WHERE occurred_at >= ${dayAgo})::int AS day,
               count(*)::int AS week
        FROM security_events
        WHERE occurred_at >= ${weekAgo}
        GROUP BY type, severity
        ORDER BY week DESC, type`,
    ]);
    return {
      staffWithoutMfa: staff?.n ?? 0,
      lockedSignIns,
      openRiskFlags,
      infectedFiles,
      openDeadLetters,
      auditChain: await this.chainOf(chain),
      uploadScanner: this.scannerOf(scan),
      latestCriticalEvents: await this.items(latest),
      eventCounts: counts.map((row) => ({
        type: row.type,
        severity: row.severity,
        last24Hours: row.day,
        last7Days: row.week,
      })),
    };
  }

  async listEvents(query: SecurityEventQuery): Promise<Page<SecurityLogItem>> {
    const cursor = decodeDateCursor(query.cursor);
    const where: Prisma.SecurityEventWhereInput = {
      AND: [
        dayRange('occurredAt', query.from, query.to),
        query.type?.length ? { type: { in: query.type } } : {},
        query.severity?.length ? { severity: { in: query.severity } } : {},
        query.userId ? { userId: query.userId } : {},
        query.countryCode ? { countryCode: query.countryCode } : {},
        keysetWhere('occurredAt', cursor, 'desc'),
      ],
    };
    const rows = await this.prisma.securityEvent.findMany({
      where,
      orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
      take: query.limit + 1,
    });
    const visible = rows.slice(0, query.limit);
    const items = await this.items(visible);
    const byId = new Map(items.map((item) => [item.id, item]));
    return toPage(
      rows,
      query.limit,
      (row) => [iso(row.occurredAt), row.id],
      (row) => byId.get(row.id)!,
    );
  }

  private async items(rows: readonly SecurityEvent[]): Promise<SecurityLogItem[]> {
    const person = await this.people.of(rows.map((row) => row.userId));
    return rows.map((row) => itemOf(row, person));
  }

  /** The last check of the hash chain, as A31 shows it. */
  private async chainOf(
    last: { occurredAt: Date; after: Prisma.JsonValue } | null,
  ): Promise<SecurityCenterOverview['auditChain']> {
    if (!last) return null;
    const after = (last.after ?? {}) as { state?: string; checkedAt?: string; brokenAtSeq?: number | null };
    const broken =
      typeof after.brokenAtSeq === 'number'
        ? await this.prisma.auditLog.findFirst({
            where: { seq: BigInt(after.brokenAtSeq) },
            select: { id: true },
          })
        : null;
    return {
      isIntact: after.state !== 'BROKEN',
      verifiedAt: after.checkedAt ?? iso(last.occurredAt),
      firstBrokenEntryId: broken?.id ?? null,
    };
  }

  /** From the configuration and the last real scan: a configured scanner that never scanned is not called OK. */
  private scannerOf(
    last: { engine: string; verdict: string; signatureVersion: string | null } | null,
  ): SecurityCenterOverview['uploadScanner'] {
    if (this.config.get('MALWARE_SCANNER') === 'none') {
      return { status: 'AWAITING_CONFIGURATION', engine: null, signatureVersion: null };
    }
    if (!last || last.engine === 'none') return { status: 'UNKNOWN', engine: null, signatureVersion: null };
    return {
      status: last.verdict === 'ERROR' ? 'DOWN' : 'OK',
      engine: last.engine,
      signatureVersion: last.signatureVersion,
    };
  }
}

function itemOf(row: SecurityEvent, person: (id: string | null) => PersonRef | null): SecurityLogItem {
  return {
    id: row.id,
    occurredAt: iso(row.occurredAt),
    type: row.type,
    severity: row.severity,
    user: person(row.userId),
    sessionId: row.sessionId,
    deviceId: row.deviceId,
    networkRef: networkRefOf(row.ipHash),
    countryCode: row.countryCode,
    userAgent: row.userAgent,
    route: row.route,
    requestId: row.requestId,
    signals: cleanSignals(row.signals),
  };
}
