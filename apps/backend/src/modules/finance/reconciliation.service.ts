import type {
  FinanceReconciliationItem,
  FinanceReconciliationRun,
  Page,
  ReconciliationIssue,
  ReconciliationItemStatus,
  ReconciliationKind,
  RunStatus,
} from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import { Prisma, type ReconciliationItem, type ReconciliationRun } from '@prisma/client';
import { AppError, notFound } from '../../common/errors/app-error';
import { AuditService } from '../../kernel/audit/audit.service';
import { Clock } from '../../kernel/clock/clock';
import { ContextService } from '../../kernel/context/request-context';
import { decodeDateCursor, keysetWhere, toPage } from '../../kernel/util/pagination';
import { DAY, addMs, iso, isoOrNull } from '../../kernel/util/time';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { CAPTURED_STATUSES } from './finance.data';
import { runView } from './wallet-health.service';

type ItemRow = ReconciliationItem & { run: ReconciliationRun };

interface Finding {
  issue: ReconciliationIssue;
  paymentId: string;
  expected: Prisma.InputJsonObject;
  actual: Prisma.InputJsonObject;
  differenceMinor: number | null;
  currency: string | null;
}

/** The kinds this service can check now. The others need a provider report or a bank import first. */
const STARTABLE: ReadonlySet<ReconciliationKind> = new Set(['GATEWAY_PAYMENTS']);
const REFUND_KINDS = ['REFUND', 'VOIDED_PURCHASE'] as const;

/**
 * Differences between two sources of the same money (BR-358, BR-892). A check only compares and records items; it never
 * changes a payment, a balance or a ledger row. A person closes an item with an explanation, which is audited.
 */
@Injectable()
export class ReconciliationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly context: ContextService,
    private readonly clock: Clock,
  ) {}

  async runs(query: {
    kind?: ReconciliationKind[];
    status?: RunStatus;
    cursor?: string;
    limit: number;
  }): Promise<Page<FinanceReconciliationRun>> {
    const cursor = decodeDateCursor(query.cursor);
    const rows = await this.prisma.reconciliationRun.findMany({
      where: {
        AND: [
          query.kind ? { kind: { in: query.kind } } : {},
          query.status ? { status: query.status } : {},
          keysetWhere('startedAt', cursor, 'desc'),
        ],
      },
      orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
      take: query.limit + 1,
    });
    return toPage(rows, query.limit, (row) => [iso(row.startedAt), row.id], runView);
  }

  async items(query: {
    runId?: string;
    kind?: ReconciliationKind[];
    issue?: ReconciliationIssue[];
    status: ReconciliationItemStatus;
    cursor?: string;
    limit: number;
  }): Promise<Page<FinanceReconciliationItem>> {
    const cursor = decodeDateCursor(query.cursor);
    const rows = await this.prisma.reconciliationItem.findMany({
      where: {
        AND: [
          { status: query.status },
          query.runId ? { runId: query.runId } : {},
          query.kind ? { run: { kind: { in: query.kind } } } : {},
          query.issue ? { issue: { in: query.issue } } : {},
          keysetWhere('lastSeenAt', cursor, 'desc'),
        ],
      },
      include: { run: true },
      orderBy: [{ lastSeenAt: 'desc' }, { id: 'desc' }],
      take: query.limit + 1,
    });
    const staff = await this.staffRefs(rows.flatMap((row) => (row.resolvedById ? [row.resolvedById] : [])));
    return toPage(rows, query.limit, (row) => [iso(row.lastSeenAt), row.id], (row) => itemView(row, staff));
  }

  /** RESOLVED or ACCEPTED with an explanation. Nothing else changes (BR-358). */
  async resolve(
    itemId: string,
    body: { status: 'RESOLVED' | 'ACCEPTED'; resolution: string },
  ): Promise<FinanceReconciliationItem> {
    const actor = this.context.user();
    const now = this.clock.now();
    return this.prisma.inTransaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM reconciliation_items WHERE id = ${itemId}::uuid FOR UPDATE`;
      const item = await tx.reconciliationItem.findUnique({ where: { id: itemId }, include: { run: true } });
      if (!item) throw notFound('reconciliation_item');
      if (item.status !== 'OPEN') throw new AppError('INVALID_STATE', { currentState: item.status });
      const updated = await tx.reconciliationItem.update({
        where: { id: itemId },
        data: { status: body.status, resolution: body.resolution, resolvedAt: now, resolvedById: actor.userId },
        include: { run: true },
      });
      this.audit.record(tx, {
        action: 'finance.reconciliation.resolve',
        entityType: 'reconciliation_item',
        entityId: itemId,
        before: { status: item.status, issue: item.issue, entityType: item.entityType, entityId: item.entityId },
        after: { status: body.status, resolution: body.resolution },
        reasonText: body.resolution,
      });
      const staff = await this.staffRefs([actor.userId], tx);
      return itemView(updated, staff);
    });
  }

  /**
   * Compares the web payments of the window with their own event trail (payment_events): a capture without its event,
   * an event with another amount or currency, refunds that the trail does not show. Test payments are left out.
   */
  async start(body: { kind: ReconciliationKind; period?: { from: string; to: string } }): Promise<FinanceReconciliationRun> {
    if (!STARTABLE.has(body.kind)) {
      throw new AppError('INTEGRATION_AWAITING_CONFIGURATION', { integration: `reconciliation.${body.kind.toLowerCase()}` });
    }
    const now = this.clock.now();
    const periodEnd = body.period ? new Date(body.period.to) : now;
    const periodStart = body.period ? new Date(body.period.from) : addMs(now, -7 * DAY);
    if (!(periodEnd > periodStart)) {
      throw new AppError('VALIDATION_FAILED', [{ path: 'period.to', code: 'too_small', message: 'The period must end after it starts' }]);
    }
    return this.prisma.inTransaction(
      async (tx) => {
        // One check of a kind at a time.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`reconciliation:${body.kind}`}, 0))`;
        const running = await tx.reconciliationRun.findFirst({ where: { kind: body.kind, status: 'RUNNING' } });
        if (running) throw new AppError('CONFLICT');
        const run = await tx.reconciliationRun.create({
          data: { kind: body.kind, periodStart, periodEnd, status: 'RUNNING', startedAt: now },
        });
        const payments = await tx.payment.findMany({
          where: { provider: 'GATEWAY', isTest: false, purchasedAt: { gte: periodStart, lte: periodEnd } },
          select: {
            id: true,
            status: true,
            grossMinor: true,
            currency: true,
            events: { select: { type: true, amountMinor: true, currency: true } },
            refunds: { select: { kind: true, status: true, amountMinor: true } },
          },
        });
        const findings = payments.flatMap(findingsOf);
        for (const finding of findings) await this.record(tx, run.id, finding, now);
        const finished = await tx.reconciliationRun.update({
          where: { id: run.id },
          data: {
            status: 'SUCCEEDED',
            finishedAt: this.clock.now(),
            checkedCount: payments.length,
            mismatchCount: findings.length,
            details: { source: 'payment_events', provider: 'GATEWAY' },
          },
        });
        this.audit.record(tx, {
          action: 'finance.reconciliation.start',
          entityType: 'reconciliation_run',
          entityId: run.id,
          after: {
            kind: body.kind,
            periodStart: iso(periodStart),
            periodEnd: iso(periodEnd),
            checkedCount: payments.length,
            mismatchCount: findings.length,
          },
        });
        return runView(finished);
      },
      { timeoutMs: 120_000 },
    );
  }

  /** One open item per thing and issue (ux_reconciliation_items_open): a repeat only moves `lastSeenAt`. */
  private async record(tx: Tx, runId: string, finding: Finding, now: Date): Promise<void> {
    const open = await tx.reconciliationItem.findFirst({
      where: { entityType: 'payment', entityId: finding.paymentId, issue: finding.issue, status: 'OPEN' },
    });
    if (open) {
      await tx.reconciliationItem.update({ where: { id: open.id }, data: { lastSeenAt: now, actual: finding.actual } });
      return;
    }
    await tx.reconciliationItem.create({
      data: {
        runId,
        issue: finding.issue,
        entityType: 'payment',
        entityId: finding.paymentId,
        expected: finding.expected,
        actual: finding.actual,
        differenceMinor: finding.differenceMinor === null ? null : BigInt(finding.differenceMinor),
        currency: finding.currency,
        lastSeenAt: now,
      },
    });
  }

  private async staffRefs(ids: string[], db: Tx | PrismaService = this.prisma): Promise<Map<string, { id: string; displayName: string }>> {
    const unique = [...new Set(ids)];
    if (unique.length === 0) return new Map();
    const users = await db.user.findMany({
      where: { id: { in: unique } },
      select: { id: true, profile: { select: { displayName: true } } },
    });
    return new Map(users.map((user) => [user.id, { id: user.id, displayName: user.profile?.displayName ?? `#${user.id.slice(-8)}` }]));
  }
}

/** The differences of one payment against its event trail. */
export function findingsOf(payment: {
  id: string;
  status: string;
  grossMinor: number;
  currency: string;
  events: { type: string; amountMinor: number | null; currency: string | null }[];
  refunds: { kind: string; status: string; amountMinor: number }[];
}): Finding[] {
  const out: Finding[] = [];
  const captured = payment.events.filter((event) => event.type === 'CAPTURED');
  const isCaptured = (CAPTURED_STATUSES as readonly string[]).includes(payment.status);
  const base = { paymentId: payment.id, currency: payment.currency };
  if (isCaptured && captured.length === 0) {
    out.push({
      ...base,
      issue: 'STATUS_MISMATCH',
      expected: { status: payment.status, event: 'CAPTURED' },
      actual: { events: payment.events.map((event) => event.type) },
      differenceMinor: null,
    });
  }
  if (!isCaptured && captured.length > 0) {
    out.push({
      ...base,
      issue: 'STATUS_MISMATCH',
      expected: { status: 'COMPLETED' },
      actual: { status: payment.status, event: 'CAPTURED' },
      differenceMinor: null,
    });
  }
  const event = captured.find((row) => row.amountMinor !== null);
  if (event && event.amountMinor !== payment.grossMinor && (event.currency ?? payment.currency) === payment.currency) {
    out.push({
      ...base,
      issue: 'AMOUNT_MISMATCH',
      expected: { amountMinor: payment.grossMinor, currency: payment.currency },
      actual: { amountMinor: event.amountMinor, currency: event.currency },
      differenceMinor: event.amountMinor! - payment.grossMinor,
    });
  }
  if (event?.currency && event.currency !== payment.currency) {
    out.push({
      ...base,
      issue: 'CURRENCY_MISMATCH',
      expected: { currency: payment.currency },
      actual: { currency: event.currency },
      differenceMinor: null,
    });
  }
  const refunded = payment.refunds
    .filter((refund) => refund.status === 'SUCCEEDED' && (REFUND_KINDS as readonly string[]).includes(refund.kind))
    .reduce((total, refund) => total + refund.amountMinor, 0);
  // The trail may hold the refund once per refund row and once more from a status poll, so only presence is compared.
  const trail = payment.events.filter((row) => row.type === 'REFUNDED').length;
  if ((refunded > 0) !== (trail > 0)) {
    out.push({
      ...base,
      issue: 'REFUND_MISMATCH',
      expected: { refundedMinor: refunded },
      actual: { refundEvents: trail },
      differenceMinor: null,
    });
  }
  return out;
}

function itemView(row: ItemRow, staff: Map<string, { id: string; displayName: string }>): FinanceReconciliationItem {
  return {
    id: row.id,
    runId: row.runId,
    kind: row.run.kind,
    issue: row.issue,
    status: row.status,
    entityType: row.entityType,
    entityId: row.entityId,
    providerReference: shorten(row.providerReference),
    expected: (row.expected as Record<string, unknown> | null) ?? null,
    actual: (row.actual as Record<string, unknown> | null) ?? null,
    differenceMinor: row.differenceMinor === null ? null : Number(row.differenceMinor),
    currency: row.currency,
    lastSeenAt: iso(row.lastSeenAt),
    resolvedAt: isoOrNull(row.resolvedAt),
    resolvedBy: row.resolvedById ? (staff.get(row.resolvedById) ?? null) : null,
    resolution: row.resolution,
  };
}

/** A purchase token works like a key: only its ends are shown. */
const shorten = (reference: string | null): string | null =>
  reference && reference.length > 40 ? `${reference.slice(0, 12)}…${reference.slice(-6)}` : reference;
