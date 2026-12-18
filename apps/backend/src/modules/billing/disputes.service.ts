import type {
  FinanceCloseDisputeRequest,
  FinanceDispute,
  FinanceRecordDisputeRequest,
  Page,
} from '@platform/contracts';
import { parseSort } from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import type { Payment, Product, Refund } from '@prisma/client';
import { AppError, notFound } from '../../common/errors/app-error';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { AuditService } from '../../kernel/audit/audit.service';
import { ContextService } from '../../kernel/context/request-context';
import { StaffOperationsService } from '../../kernel/staff-operations/staff-operations.service';
import { decodeDateCursor, keysetWhere, toPage } from '../../kernel/util/pagination';
import { DAY, addMs, iso } from '../../kernel/util/time';
import { DirectoryService } from '../users/directory.service';
import { BillingService } from './billing.service';
import { paymentRef, userRef } from './payments.service';

export interface DisputeListQuery {
  state?: 'OPEN' | 'WON' | 'LOST';
  userId?: string;
  includeTest: boolean;
  from?: string;
  to?: string;
  sort: 'openedAt' | '-openedAt';
  cursor?: string;
  limit: number;
}

type DisputeRow = Refund & { payment: Payment & { product: Product | null } };

const STATE_OF: Record<Refund['status'], FinanceDispute['state']> = {
  PENDING: 'OPEN',
  SUCCEEDED: 'LOST',
  FAILED: 'WON',
  REVERSED: 'WON',
};
const STATUS_OF: Record<FinanceDispute['state'], Refund['status']> = { OPEN: 'PENDING', LOST: 'SUCCEEDED', WON: 'FAILED' };

/**
 * Disputes of web payments, entered by finance from the letter of the bank (BR-720..722): the refund row of kind
 * CHARGEBACK is the dispute. Gateways without dispute notifications are handled only this way.
 */
@Injectable()
export class DisputesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly billing: BillingService,
    private readonly staffOperations: StaffOperationsService,
    private readonly directory: DirectoryService,
    private readonly audit: AuditService,
    private readonly context: ContextService,
  ) {}

  async list(query: DisputeListQuery): Promise<Page<FinanceDispute>> {
    const { direction } = parseSort(query.sort);
    const cursor = decodeDateCursor(query.cursor);
    const rows = await this.prisma.refund.findMany({
      where: {
        AND: [
          { kind: 'CHARGEBACK' },
          query.includeTest ? {} : { isTest: false },
          query.state ? { status: STATUS_OF[query.state] } : {},
          query.userId ? { payment: { userId: query.userId } } : {},
          query.from ? { occurredAt: { gte: new Date(`${query.from}T00:00:00Z`) } } : {},
          query.to ? { occurredAt: { lt: addMs(new Date(`${query.to}T00:00:00Z`), DAY) } } : {},
          keysetWhere('occurredAt', cursor, direction),
        ],
      },
      include: { payment: { include: { product: true } } },
      orderBy: [{ occurredAt: direction }, { id: direction }],
      take: query.limit + 1,
    });
    const views = await this.views(rows.slice(0, query.limit));
    return toPage(rows, query.limit, (row) => [iso(row.occurredAt), row.id], (row) => views.get(row.id)!);
  }

  /** BR-720: takes the coins no refund took yet, ends a plan and blocks web purchases until it is closed. */
  async record(paymentId: string, body: FinanceRecordDisputeRequest): Promise<FinanceDispute> {
    const actor = this.context.user();
    return this.prisma.inTransaction((tx) =>
      this.staffOperations.once(tx, async () => {
        const payment = await this.billing.lockPayment(tx, paymentId);
        if (payment.userId === actor.userId) throw new AppError('SELF_TARGET_FORBIDDEN');
        const { refundId } = await this.billing.applyDispute(tx, {
          paymentId,
          state: 'OPENED',
          amount: { amountMinor: payment.grossMinor, currency: payment.currency },
          reference: body.providerDisputeId,
          actor: { type: 'USER', id: actor.userId },
          occurredAt: new Date(body.openedAt),
          feeMinor: body.feeMinor,
          reason: body.reason ?? null,
        });
        this.audit.record(tx, {
          action: 'billing.dispute.record',
          entityType: 'payment',
          entityId: paymentId,
          after: { disputeId: refundId, providerDisputeId: body.providerDisputeId, amountMinor: payment.grossMinor, feeMinor: body.feeMinor },
        });
        return this.view(tx, refundId);
      }),
    );
  }

  /** WON gives the coins back (BR-712, BR-721); LOST makes the clawback final with the fee (BR-722). */
  async close(disputeId: string, body: FinanceCloseDisputeRequest): Promise<FinanceDispute> {
    const actor = this.context.user();
    return this.prisma.inTransaction((tx) =>
      this.staffOperations.once(tx, async () => {
        const dispute = await tx.refund.findUnique({ where: { id: disputeId }, include: { payment: true } });
        if (!dispute || dispute.kind !== 'CHARGEBACK') throw notFound('dispute');
        if (dispute.payment.userId === actor.userId) throw new AppError('SELF_TARGET_FORBIDDEN');
        await this.billing.applyDispute(tx, {
          paymentId: dispute.paymentId,
          state: body.outcome,
          amount: { amountMinor: dispute.amountMinor, currency: dispute.currency },
          reference: dispute.providerRefundId!,
          actor: { type: 'USER', id: actor.userId },
          occurredAt: new Date(body.closedAt),
          feeMinor: body.feeMinor ?? dispute.feeMinor,
          reason: null,
        });
        this.audit.record(tx, {
          action: 'billing.dispute.close',
          entityType: 'payment',
          entityId: dispute.paymentId,
          before: { disputeId, state: STATE_OF[dispute.status] },
          after: { disputeId, state: body.outcome, feeMinor: body.feeMinor ?? dispute.feeMinor },
          reasonCode: body.reasonCode,
          reasonText: body.reasonText,
          ...(body.outcome === 'LOST' ? { flagged: true } : {}),
        });
        return this.view(tx, disputeId);
      }),
    );
  }

  private async view(tx: Tx, disputeId: string): Promise<FinanceDispute> {
    const row = await tx.refund.findUniqueOrThrow({ where: { id: disputeId }, include: { payment: { include: { product: true } } } });
    return (await this.views([row])).get(row.id)!;
  }

  private async views(rows: readonly DisputeRow[]): Promise<Map<string, FinanceDispute>> {
    const users = await this.directory.refs(rows.map((row) => row.payment.userId));
    return new Map(
      rows.map((row) => [
        row.id,
        {
          id: row.id,
          payment: paymentRef(row.payment),
          user: userRef(row.payment.userId, users),
          providerDisputeId: row.providerRefundId ?? row.id,
          state: STATE_OF[row.status],
          reason: row.reason,
          amount: { amountMinor: row.amountMinor, currency: row.currency },
          feeMinor: row.feeMinor,
          evidenceDueAt: null,
          evidenceSubmittedAt: null,
          isTest: row.isTest,
          openedAt: iso(row.occurredAt),
          closedAt: row.status === 'PENDING' ? null : iso(row.updatedAt),
        } satisfies FinanceDispute,
      ]),
    );
  }
}
