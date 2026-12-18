import type { Wallet } from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { WalletService } from '../wallet/wallet.service';
import type {
  ClawbackCommand,
  ClawbackResult,
  CreditCommand,
  OperationResult,
  ReverseClawbackCommand,
} from '../wallet/wallet.types';
import { BillingWallet, type PurchaseLot } from './billing.types';

/**
 * Billing's view of the wallet. Every movement goes through `WalletService`. The two reads look at the lot and the debt
 * rows of a payment without changing them, until the wallet offers them (changeRequests of W2-3).
 */
@Injectable()
export class WalletBridge extends BillingWallet {
  constructor(
    private readonly wallet: WalletService,
    private readonly prisma: PrismaService,
  ) {
    super();
  }

  balance(userId: string): Promise<Wallet> {
    return this.wallet.balance(userId);
  }

  credit(tx: Tx, cmd: CreditCommand): Promise<OperationResult> {
    return this.wallet.credit(tx, cmd);
  }

  clawback(tx: Tx, cmd: ClawbackCommand): Promise<ClawbackResult> {
    return this.wallet.clawback(tx, cmd);
  }

  reverseClawback(tx: Tx, cmd: ReverseClawbackCommand): Promise<OperationResult> {
    return this.wallet.reverseClawback(tx, cmd);
  }

  async purchaseLot(paymentId: string, tx?: Tx): Promise<PurchaseLot | null> {
    const lot = await (tx ?? this.prisma).coinLot.findFirst({
      where: { paymentId, source: 'PURCHASE', originLotId: null },
    });
    if (!lot) return null;
    return {
      id: lot.id,
      operationId: lot.createdByOperationId,
      bucket: lot.bucket,
      source: lot.source,
      originalAmount: lot.originalAmount,
      remaining: lot.remaining,
      unitValueMicros: lot.unitValueMicros,
      unitCurrency: lot.unitCurrency,
      expiresAt: lot.expiresAt,
      createdAt: lot.createdAt,
    };
  }

  async debtCreated(refundIds: readonly string[]): Promise<Map<string, number>> {
    if (refundIds.length === 0) return new Map();
    const rows = await this.prisma.walletDebtEntry.groupBy({
      by: ['refundId'],
      where: { refundId: { in: [...refundIds] }, type: 'DEBT_CREATED' },
      _sum: { amount: true },
    });
    return new Map(rows.flatMap((row) => (row.refundId ? [[row.refundId, row._sum.amount ?? 0] as const] : [])));
  }
}
