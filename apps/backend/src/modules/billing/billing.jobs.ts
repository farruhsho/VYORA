import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { Clock } from '../../kernel/clock/clock';
import { JobHandler, PermanentJobError, type JobContext, type JobHandlerOf } from '../../kernel/jobs/job-handler';
import { JobsService } from '../../kernel/jobs/jobs.service';
import { DAY, addMs } from '../../kernel/util/time';
import { CheckoutService } from './checkout.service';
import { FiscalReceiptsService } from './fiscal-receipts';
import { RefundsService } from './refunds.service';

const BATCH = 50;
/** Orders that ended without money are asked again this long: a bank may still complete them (BR-416). */
const LATE_MONEY_MS = 7 * DAY;

@Injectable()
@JobHandler('billing.checkout-poll')
export class CheckoutPollHandler implements JobHandlerOf<'billing.checkout-poll'> {
  constructor(private readonly checkouts: CheckoutService) {}

  handle({ checkoutSessionId }: { checkoutSessionId: string }): Promise<void> {
    return this.checkouts.poll(checkoutSessionId);
  }
}

/** Every minute: orders past their time, each looked at once per run. */
@Injectable()
@JobHandler('billing.checkout-due')
export class CheckoutDueHandler implements JobHandlerOf<'billing.checkout-due'> {
  constructor(private readonly checkouts: CheckoutService) {}

  async handle(_data: unknown, job: JobContext): Promise<void> {
    await this.checkouts.expireDue(BATCH, job.signal);
  }
}

/**
 * Asks a provider about one payment again. For a bank gateway `store` is the provider key and `transactionId` our
 * merchant reference: a charge without an answer is looked up before anything is charged again.
 */
@Injectable()
@JobHandler('billing.sync')
export class SyncHandler implements JobHandlerOf<'billing.sync'> {
  constructor(
    private readonly checkouts: CheckoutService,
    private readonly prisma: PrismaService,
  ) {}

  async handle({ store, transactionId }: { store: string; transactionId: string }): Promise<void> {
    const order = await this.prisma.checkoutSession.findUnique({ where: { merchantReference: transactionId } });
    if (!order || order.providerKey !== store) {
      throw new PermanentJobError('UNKNOWN_ORDER', `No order ${transactionId} of ${store}`);
    }
    await this.checkouts.confirm(transactionId);
  }
}

@Injectable()
@JobHandler('billing.refund')
export class RefundHandler implements JobHandlerOf<'billing.refund'> {
  constructor(private readonly refunds: RefundsService) {}

  handle({ refundId }: { refundId: string }, job: JobContext): Promise<void> {
    return this.refunds.sendToBank(refundId, job.isLastAttempt);
  }
}

@Injectable()
@JobHandler('billing.receipt')
export class ReceiptHandler implements JobHandlerOf<'billing.receipt'> {
  constructor(private readonly receipts: FiscalReceiptsService) {}

  handle({ receiptId }: { receiptId: string }, job: JobContext): Promise<void> {
    return this.receipts.issue(receiptId, job.isLastAttempt);
  }
}

/**
 * Nightly: receipts that wait for the cash service are queued again, refunds without an answer of the bank for 24 hours
 * go to a person (BR-726), and orders that ended without money in the last week are asked once more, because a bank may
 * finish a payment after the page expired.
 */
@Injectable()
@JobHandler('billing.reconcile')
export class ReconcileHandler implements JobHandlerOf<'billing.reconcile'> {
  constructor(
    private readonly prisma: PrismaService,
    private readonly checkouts: CheckoutService,
    private readonly refunds: RefundsService,
    private readonly jobs: JobsService,
    private readonly clock: Clock,
  ) {}

  async handle(_data: unknown, job: JobContext): Promise<void> {
    const receipts = await this.prisma.fiscalReceipt.findMany({ where: { status: 'PENDING' }, select: { id: true }, take: 1000 });
    for (const { id } of receipts) await this.jobs.enqueue('billing.receipt', { receiptId: id }, { dedupeKey: `${id}:${this.clock.now().toISOString().slice(0, 10)}` });
    await this.refunds.flagUnanswered();
    const ended = await this.prisma.checkoutSession.findMany({
      where: {
        provider: 'GATEWAY',
        status: { in: ['EXPIRED', 'FAILED'] },
        paymentId: null,
        // A page of the bank was opened, or a saved card was charged without a page.
        OR: [{ providerSessionId: { not: null } }, { purpose: 'SUBSCRIPTION_RENEWAL' }],
        expiresAt: { gt: addMs(this.clock.now(), -LATE_MONEY_MS) },
      },
      select: { merchantReference: true },
      take: 500,
    });
    for (const { merchantReference } of ended) {
      if (job.signal.aborted) return;
      try {
        await this.checkouts.confirm(merchantReference);
      } catch (error) {
        job.logger.warn(`Order ${merchantReference}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }
}
