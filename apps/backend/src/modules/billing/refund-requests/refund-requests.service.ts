import type { FinanceDeclineRefundRequest, FinanceRefundRequestItem, Page } from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import { Prisma, type SupportTicket } from '@prisma/client';
import { AppError, notFound } from '../../../common/errors/app-error';
import { PrismaService } from '../../../prisma/prisma.service';
import { AuditService } from '../../../kernel/audit/audit.service';
import { Clock } from '../../../kernel/clock/clock';
import type { UserActor } from '../../../kernel/context/actor';
import { decodeDateCursor, toPage } from '../../../kernel/util/pagination';
import { iso } from '../../../kernel/util/time';
import { TicketsService } from '../../moderation/tickets.service';
import { DirectoryService } from '../../users/directory.service';
import { paymentRef } from '../payments.service';
import { RefundsService } from '../refunds.service';

/**
 * Rows that make a request no longer open: a refund of the payment that is pending or paid, or a web refund that waits
 * for a second person (BR-853) and has not expired. `paymentId` is an SQL expression of type uuid.
 */
function refundUnderWay(paymentId: Prisma.Sql, now: Date): Prisma.Sql {
  return Prisma.sql`
    SELECT 1 FROM refunds r
    WHERE r.payment_id = ${paymentId} AND r.kind = 'REFUND' AND r.status IN ('PENDING', 'SUCCEEDED')
    UNION ALL
    SELECT 1 FROM approvals a
    WHERE a.action = 'WEB_REFUND' AND a.status IN ('PENDING', 'APPROVED') AND a.expires_at > ${now}::timestamptz
      AND a.payload->>'paymentId' = (${paymentId})::text`;
}

/**
 * A refund request is a support ticket about one of the person's own payments that is still open and whose payment has
 * no refund yet (BR-723). Approving it is the refund of W2-3 (`refundPayment` with `ticketId`); declining it answers the
 * person with a text and closes the request.
 */
@Injectable()
export class RefundRequestsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly audit: AuditService,
    private readonly refunds: RefundsService,
    private readonly tickets: TicketsService,
    private readonly directory: DirectoryService,
  ) {}

  /**
   * Oldest first: the person who waited longest. A request whose payment already has a refund under way, or a refund
   * waiting for a second person, is no longer open. The check is a NOT EXISTS per row in SQL, so the query does not grow
   * with the number of refunds on the platform.
   */
  async list(query: { cursor?: string; limit: number }): Promise<Page<FinanceRefundRequestItem>> {
    const cursor = decodeDateCursor(query.cursor);
    const found = await this.prisma.$queryRaw<{ id: string }[]>`
      SELECT t.id
      FROM support_tickets t
      WHERE t.category IN ('PAYMENT', 'FINANCE_REVIEW')
        AND t.related_entity_type = 'PAYMENT'
        AND t.related_entity_id IS NOT NULL
        AND t.status NOT IN ('RESOLVED', 'CLOSED')
        AND NOT EXISTS (${refundUnderWay(Prisma.sql`t.related_entity_id`, this.clock.now())})
        ${cursor ? Prisma.sql`AND (t.created_at, t.id) > (${cursor.at}::timestamptz, ${cursor.id}::uuid)` : Prisma.empty}
      ORDER BY t.created_at ASC, t.id ASC
      LIMIT ${query.limit + 1}`;
    const byId = new Map(
      (await this.prisma.supportTicket.findMany({ where: { id: { in: found.map(({ id }) => id) } } })).map((row) => [row.id, row]),
    );
    const rows = found.map(({ id }) => byId.get(id)).filter((row): row is SupportTicket => row !== undefined);
    const items = new Map((await this.views(rows.slice(0, query.limit))).map((item) => [item.id, item]));
    const page = toPage(rows, query.limit, (row) => [iso(row.createdAt), row.id], (row) => items.get(row.id));
    return { items: page.items.filter((item): item is FinanceRefundRequestItem => item !== undefined), nextCursor: page.nextCursor };
  }

  /** The person gets the text by e-mail and in the ticket; the request is resolved. */
  async decline(actor: UserActor, ticketId: string, body: FinanceDeclineRefundRequest): Promise<FinanceRefundRequestItem> {
    const ticket = await this.prisma.inTransaction(async (tx) => {
      const before = await this.tickets.lock(tx, ticketId);
      const isRequest =
        ['PAYMENT', 'FINANCE_REVIEW'].includes(before.category) &&
        before.relatedEntityType === 'PAYMENT' &&
        before.relatedEntityId !== null;
      if (!isRequest) throw notFound('refund request');
      if (before.status === 'RESOLVED' || before.status === 'CLOSED') {
        throw new AppError('INVALID_STATE', { currentState: before.status });
      }
      const payment = await tx.payment.findUnique({ where: { id: before.relatedEntityId! }, select: { userId: true } });
      if (!payment) throw notFound('payment');
      if (payment.userId === actor.userId || before.userId === actor.userId) throw new AppError('SELF_TARGET_FORBIDDEN');
      // A refund locks the payment row (RefundsService.refund); taking the same lock here means a refund started from a
      // stale sheet is either seen below or starts after this answer. A person is never told no while the money goes back.
      await tx.$queryRaw`SELECT id FROM payments WHERE id = ${before.relatedEntityId!}::uuid FOR UPDATE`;
      const [underWay] = await tx.$queryRaw<{ found: number }[]>`
        SELECT 1 AS found WHERE EXISTS (${refundUnderWay(Prisma.sql`${before.relatedEntityId!}::uuid`, this.clock.now())})`;
      if (underWay) throw new AppError('INVALID_STATE', { currentState: 'REFUND_IN_PROGRESS' });
      const message = await this.tickets.addStaffMessage(tx, actor, before, body.message, false);
      const updated = await tx.supportTicket.update({
        where: { id: ticketId },
        data: { status: 'RESOLVED', closedAt: this.clock.now(), assignedToId: before.assignedToId ?? actor.userId },
      });
      this.audit.record(tx, {
        action: 'finance.refund-request.decline',
        entityType: 'support_ticket',
        entityId: ticketId,
        before: { status: before.status },
        after: { status: updated.status, paymentId: before.relatedEntityId!, messageId: message.id },
        reasonCode: body.reasonCode,
        reasonText: body.reasonText,
      });
      return updated;
    });
    const [view] = await this.views([ticket]);
    if (!view) throw notFound('payment');
    return view;
  }

  /** Figures come from the refund preview of W2-3, so the screen shows exactly what an approval would do. */
  private async views(rows: readonly SupportTicket[]): Promise<FinanceRefundRequestItem[]> {
    const paymentIds = rows.map(({ relatedEntityId }) => relatedEntityId!);
    const payments = await this.prisma.payment.findMany({ where: { id: { in: paymentIds } }, include: { product: true } });
    const byId = new Map(payments.map((payment) => [payment.id, payment]));
    const people = await this.directory.refs(payments.map(({ userId }) => userId));
    const items: FinanceRefundRequestItem[] = [];
    for (const row of rows) {
      const payment = byId.get(row.relatedEntityId!);
      if (!payment) continue;
      const preview = await this.refunds.preview(payment.id);
      items.push({
        id: row.id,
        reference: row.reference,
        user: people.get(payment.userId) ?? { id: payment.userId, displayName: `#${payment.userId.slice(-8)}`, isTestAccount: false },
        payment: paymentRef(payment),
        reason: row.body,
        requestedAt: iso(row.createdAt),
        coinsLeft: preview.clawback.fromPurchase,
        eligibility: preview.eligibility,
      });
    }
    return items;
  }
}
