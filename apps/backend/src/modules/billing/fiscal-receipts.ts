import type { IntegrationStatus } from '@platform/contracts';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { AppError } from '../../common/errors/app-error';
import { PrismaService } from '../../prisma/prisma.service';
import { Clock } from '../../kernel/clock/clock';
import { FISCAL_RECEIPTS, type FiscalReceiptPort } from './billing.types';

/**
 * No registered cash service is chosen yet (BR-418, B-11): every receipt waits as PENDING and nothing invents a number.
 * A real service replaces this provider of FISCAL_RECEIPTS.
 */
@Injectable()
export class AwaitingFiscalService implements FiscalReceiptPort {
  status(): Promise<IntegrationStatus> {
    return Promise.resolve('AWAITING_CONFIGURATION');
  }

  issue(): Promise<{ receiptNumber: string; url: string | null }> {
    return Promise.reject(new AppError('INTEGRATION_AWAITING_CONFIGURATION', { integration: 'fiscal-receipts' }));
  }
}

/** Job `billing.receipt`: issues one receipt of a payment or refund, once. */
@Injectable()
export class FiscalReceiptsService {
  private readonly logger = new Logger(FiscalReceiptsService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(FISCAL_RECEIPTS) private readonly service: FiscalReceiptPort,
    private readonly clock: Clock,
  ) {}

  /** While the service waits for its configuration the row stays PENDING; the nightly reconciliation queues it again. */
  async issue(receiptId: string, isLastAttempt: boolean): Promise<void> {
    const receipt = await this.prisma.fiscalReceipt.findUnique({
      where: { id: receiptId },
      include: { payment: { include: { product: { include: { plan: true } } } } },
    });
    if (!receipt || receipt.status !== 'PENDING') return;
    if ((await this.service.status()) === 'AWAITING_CONFIGURATION') return;
    const { payment } = receipt;
    try {
      const issued = await this.service.issue({
        paymentId: payment.id,
        amount: { amountMinor: receipt.amountMinor, currency: receipt.currency },
        title: payment.product?.coins ? `${payment.product.coins} coins` : `Plan ${payment.product?.plan?.code ?? ''}`.trim(),
        buyerEmail: null,
        kind: receipt.kind,
      });
      await this.prisma.fiscalReceipt.updateMany({
        where: { id: receiptId, status: 'PENDING' },
        data: { status: 'ISSUED', number: issued.receiptNumber, url: issued.url, issuedAt: this.clock.now(), attempts: { increment: 1 } },
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Receipt ${receiptId}: ${message}`);
      await this.prisma.fiscalReceipt.updateMany({
        where: { id: receiptId, status: 'PENDING' },
        data: isLastAttempt
          ? { status: 'FAILED', errorMessage: message.slice(0, 1000), attempts: { increment: 1 } }
          : { attempts: { increment: 1 } },
      });
      throw error;
    }
  }
}
