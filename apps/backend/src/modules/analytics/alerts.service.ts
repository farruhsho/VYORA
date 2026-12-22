import { hasPermission, type AnalyticsAlert, type PermissionName } from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import { Clock } from '../../kernel/clock/clock';
import type { UserActor } from '../../kernel/context/actor';
import { DAY, addMs, iso } from '../../kernel/util/time';
import { PrismaService } from '../../prisma/prisma.service';

type Kind = AnalyticsAlert['kind'];
type Severity = AnalyticsAlert['severity'];

interface Rule {
  kind: Kind;
  severity: Severity;
  /** Whoever holds one of these sees the alert. */
  permissions: readonly PermissionName[];
  path: string;
  message: (count: number) => string;
  /** Count of affected things and the oldest of them. Zero = no alert. */
  read: () => Promise<{ count: number; since: Date | null }>;
}

const ORDER: Record<Severity, number> = { P0: 0, P1: 1, P2: 2, P3: 3 };

/**
 * Open problems that need a person (A01), read from the state of record: the last audit chain check, dead jobs, failed
 * webhooks, providers in error, open circuits and failed schedules. They disappear by themselves when the cause is
 * gone; nothing here is stored or dismissed. Each caller sees the alerts of the areas he works in.
 */
@Injectable()
export class AlertsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
  ) {}

  async list(actor: UserActor): Promise<{ items: AnalyticsAlert[] }> {
    const rules = this.rules().filter((rule) => hasPermission(actor.permissions, rule.permissions));
    const found = await Promise.all(rules.map(async (rule) => ({ rule, ...(await rule.read()) })));
    const items = found
      .filter(({ count }) => count > 0)
      .map(({ rule, count, since }) => ({
        id: rule.kind,
        kind: rule.kind,
        severity: rule.severity,
        count,
        message: rule.message(count),
        since: iso(since ?? this.clock.now()),
        path: rule.path,
      }))
      .sort((a, b) => ORDER[a.severity] - ORDER[b.severity] || a.since.localeCompare(b.since));
    return { items };
  }

  private rules(): Rule[] {
    const db = this.prisma.replica;
    const one = async (rows: Promise<{ count: number; since: Date | null }[]>) =>
      (await rows)[0] ?? { count: 0, since: null };
    return [
      {
        kind: 'AUDIT_CHAIN_BROKEN',
        severity: 'P0',
        permissions: ['security.center', 'system.health.read'],
        path: '/admin/audit',
        message: () => 'The last check of the audit log chain found a break',
        read: () =>
          one(db.$queryRaw`
            SELECT CASE WHEN l.after->>'state' = 'BROKEN' THEN 1 ELSE 0 END::int AS count, l.occurred_at AS since
              FROM audit_logs l WHERE l.action = 'audit.chain.verify'
             ORDER BY l.occurred_at DESC LIMIT 1`),
      },
      {
        kind: 'WEBHOOK_FAILURES',
        severity: 'P1',
        permissions: ['system.health.read', 'finance.operations.read'],
        path: '/admin/system/health',
        message: (count) => `${count} webhook events failed and need a look`,
        read: () =>
          one(db.$queryRaw`
            SELECT count(*)::int AS count, min(updated_at) AS since FROM webhook_event_states
             WHERE status IN ('FAILED', 'DEAD')`),
      },
      {
        kind: 'PAYMENT_PROVIDER_ERROR',
        severity: 'P1',
        permissions: ['finance.operations.read', 'system.health.read'],
        path: '/admin/payments',
        message: (count) => `${count} payment providers report an error`,
        read: () =>
          one(db.$queryRaw`
            SELECT count(*)::int AS count, min(coalesce(last_checked_at, updated_at)) AS since
              FROM payment_providers WHERE status = 'ERROR'`),
      },
      {
        kind: 'PROVIDER_CIRCUIT_OPEN',
        severity: 'P1',
        permissions: ['system.health.read'],
        // The page of the AI models is not built yet; the system health page is where this permission works today.
        path: '/admin/system/health',
        message: (count) => `${count} AI models are switched off after repeated failures`,
        read: () =>
          one(db.$queryRaw`
            SELECT count(*)::int AS count, min(coalesce(opened_at, updated_at)) AS since
              FROM ai_model_circuits WHERE state = 'OPEN'`),
      },
      {
        kind: 'AD_PROVIDER_ERROR',
        severity: 'P2',
        permissions: ['finance.operations.read', 'system.health.read', 'analytics.platform.read'],
        path: '/admin/ads',
        message: (count) => `${count} ad networks report an error`,
        read: () =>
          one(db.$queryRaw`
            SELECT count(*)::int AS count, min(coalesce(last_checked_at, updated_at)) AS since
              FROM ad_providers WHERE status = 'ERROR'`),
      },
      {
        kind: 'DEAD_LETTERS',
        severity: 'P2',
        permissions: ['system.health.read'],
        path: '/admin/system/health',
        message: (count) => `${count} background jobs failed for good`,
        read: () =>
          one(db.$queryRaw`
            SELECT count(*)::int AS count, min(created_at) AS since FROM dead_letter_jobs WHERE status = 'OPEN'`),
      },
      {
        kind: 'SCHEDULE_FAILED',
        severity: 'P2',
        permissions: ['content.publish'],
        path: '/admin/publishing',
        message: (count) => `${count} scheduled episodes were not published`,
        read: () =>
          one(db.$queryRaw`
            SELECT count(*)::int AS count, min(coalesce(publish_at, updated_at)) AS since
              FROM episodes WHERE status = 'SCHEDULE_FAILED' AND deleted_at IS NULL`),
      },
      {
        kind: 'SUSPICIOUS_VIEWS',
        severity: 'P3',
        permissions: ['analytics.platform.read'],
        path: '/admin/reports',
        message: (count) => `${count} views of the last 24 hours were marked suspicious`,
        read: () =>
          one(db.$queryRaw`
            SELECT count(*)::int AS count, min(w.started_at) AS since
              FROM watch_history w LEFT JOIN users u ON u.id = w.user_id
             WHERE w.suspicion_reason IS NOT NULL AND u.is_test_account IS NOT TRUE
               AND w.started_at >= ${addMs(this.clock.now(), -DAY)}`),
      },
    ];
  }
}
