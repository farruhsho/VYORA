import type {
  ActorType,
  AdminReasonCode,
  CoinBucket,
  CoinOperationType,
  CoinSource,
  CoinTxnType,
  DebtEntryType,
  VerificationState,
  WalletStatus,
} from '@platform/contracts';
import { Prisma } from '@prisma/client';
import type { Tx } from '../../prisma/prisma.service';

/** The wallet row as `SELECT … FOR UPDATE` returns it. */
export interface WalletRow {
  id: string;
  userId: string;
  purchasedBalance: number;
  bonusBalance: number;
  testBalance: number;
  coinDebt: number;
  lastSeq: bigint;
  status: WalletStatus;
}

/** A lot with what a movement needs to know about it. */
export interface LotRow {
  id: string;
  bucket: CoinBucket;
  source: CoinSource;
  originalAmount: number;
  remaining: number;
  unitValueMicros: bigint;
  unitCurrency: string | null;
  usdUnitValueMicros: bigint;
  expiresAt: Date | null;
  isTest: boolean;
  paymentId: string | null;
  originLotId: string | null;
  createdAt: Date;
}

/** The fields of one operation row that the caller decides. */
export interface OperationFields {
  operationType: CoinOperationType;
  idempotencyKey: string;
  requestHash: string;
  resultCode: string;
  response: Prisma.InputJsonObject;
  netAmount: number;
  creditedAmount?: number;
  actorType: ActorType;
  actorId: string | null;
  reasonCode?: AdminReasonCode | null;
  reasonText?: string | null;
  approvalId?: string | null;
  isTest: boolean;
}

interface Movement {
  type: CoinTxnType;
  source: CoinSource;
  sourceRef?: string | null;
  paymentId?: string | null;
  episodeUnlockId?: string | null;
  reversedEntryId?: string | null;
}

export const currencyOf = (bucket: CoinBucket): 'VYC' | 'VYT' => (bucket === 'TEST' ? 'VYT' : 'VYC');

/**
 * Every row of one wallet operation, computed in memory under the wallet lock: lots, ledger rows with their gapless
 * sequence and running balances, debt entries, and the wallet afterwards (BR-351, BR-352, BR-703). `write` stores it
 * in the order the foreign keys need; the deferred triggers then check the sums at commit (BR-358).
 */
export class Booking {
  private readonly balances: Record<CoinBucket, number>;
  private seq: bigint;
  private debt: number;
  private readonly newLots = new Map<string, Prisma.CoinLotCreateManyInput>();
  private readonly remaining = new Map<string, number>();
  private readonly rows: Prisma.CoinTransactionUncheckedCreateInput[] = [];
  private readonly debts: Prisma.WalletDebtEntryUncheckedCreateInput[] = [];

  constructor(
    private readonly wallet: WalletRow,
    readonly operationId: string,
    private readonly common: {
      now: Date;
      idempotencyKey: string;
      verification: VerificationState;
      actorType: ActorType;
      actorId: string | null;
      reasonCode?: AdminReasonCode | null;
    },
  ) {
    this.balances = {
      PURCHASED: wallet.purchasedBalance,
      BONUS: wallet.bonusBalance,
      TEST: wallet.testBalance,
    };
    this.seq = wallet.lastSeq;
    this.debt = wallet.coinDebt;
  }

  /** The cached total as the ledger shows it: expired lots stay in it until the expiry job runs. */
  get total(): number {
    return this.balances.PURCHASED + this.balances.BONUS + this.balances.TEST;
  }

  get coinDebt(): number {
    return this.debt;
  }

  get hasRows(): boolean {
    return this.rows.length > 0 || this.debts.length > 0;
  }

  /** The wallet as this booking leaves it, for the next operation in the same transaction. */
  walletAfter(): WalletRow {
    return {
      ...this.wallet,
      purchasedBalance: this.balances.PURCHASED,
      bonusBalance: this.balances.BONUS,
      testBalance: this.balances.TEST,
      coinDebt: this.debt,
      lastSeq: this.seq,
    };
  }

  /** A new lot, without a ledger row yet: `move` books the coins into it. */
  addLot(id: string, lot: Omit<LotRow, 'id' | 'remaining' | 'createdAt'>): LotRow {
    const row: LotRow = { ...lot, id, remaining: 0, createdAt: this.common.now };
    this.newLots.set(id, {
      id,
      walletId: this.wallet.id,
      userId: this.wallet.userId,
      bucket: lot.bucket,
      source: lot.source,
      originalAmount: lot.originalAmount,
      remaining: 0,
      unitValueMicros: lot.unitValueMicros,
      unitCurrency: lot.unitCurrency,
      usdUnitValueMicros: lot.usdUnitValueMicros,
      expiresAt: lot.expiresAt,
      isTest: lot.isTest,
      paymentId: lot.paymentId,
      originLotId: lot.originLotId,
      createdByOperationId: this.operationId,
      createdAt: this.common.now,
    });
    return row;
  }

  /** One ledger row: `amount` coins into (positive) or out of (negative) the lot. */
  move(id: string, lot: LotRow, amount: number, movement: Movement): void {
    if (!Number.isInteger(amount) || amount === 0)
      throw new Error(`A ledger row moves whole coins, not ${amount}`);
    const before = this.total;
    const remaining = (this.remaining.get(lot.id) ?? lot.remaining) + amount;
    if (remaining < 0 || remaining > lot.originalAmount) {
      throw new Error(`Lot ${lot.id} would hold ${remaining} of ${lot.originalAmount} coins`);
    }
    this.remaining.set(lot.id, remaining);
    this.balances[lot.bucket] += amount;
    this.seq += 1n;
    this.rows.push({
      id,
      walletId: this.wallet.id,
      userId: this.wallet.userId,
      seq: this.seq,
      operationId: this.operationId,
      type: movement.type,
      bucket: lot.bucket,
      lotId: lot.id,
      amount,
      currency: currencyOf(lot.bucket),
      balanceBefore: before,
      balanceAfter: this.total,
      bucketBalanceAfter: this.balances[lot.bucket],
      source: movement.source,
      sourceRef: movement.sourceRef ?? null,
      idempotencyKey: this.common.idempotencyKey,
      verificationState: this.common.verification,
      isTest: lot.bucket === 'TEST',
      actorType: this.common.actorType,
      actorId: this.common.actorId,
      reasonCode: this.common.reasonCode ?? null,
      reversedEntryId: movement.reversedEntryId ?? null,
      paymentId: movement.paymentId ?? null,
      episodeUnlockId: movement.episodeUnlockId ?? null,
      createdAt: this.common.now,
    });
  }

  /** What `remaining` of a lot is now, with the movements of this booking. */
  remainingOf(lot: LotRow): number {
    return this.remaining.get(lot.id) ?? lot.remaining;
  }

  changeDebt(
    id: string,
    type: DebtEntryType,
    amount: number,
    entry: { causeRef: string; idempotencyKey: string; refundId?: string | null; isTest: boolean },
  ): void {
    const before = this.debt;
    this.debt = type === 'DEBT_CREATED' ? before + amount : before - amount;
    if (amount <= 0 || this.debt < 0)
      throw new Error(`A debt entry of ${amount} from ${before} is not possible`);
    this.debts.push({
      id,
      walletId: this.wallet.id,
      userId: this.wallet.userId,
      type,
      amount,
      debtBefore: before,
      debtAfter: this.debt,
      causeRef: entry.causeRef,
      operationId: this.operationId,
      refundId: entry.refundId ?? null,
      idempotencyKey: entry.idempotencyKey,
      isTest: entry.isTest,
      createdAt: this.common.now,
    });
  }

  /**
   * The operation row first, with its final response: lots, ledger rows, debt entries and unlocks reference it through
   * immediate foreign keys, and it can never be changed afterwards (ARCHITECTURE 9.2).
   */
  async writeOperation(tx: Tx, fields: OperationFields): Promise<void> {
    await tx.coinOperation.create({
      data: {
        id: this.operationId,
        walletId: this.wallet.id,
        userId: this.wallet.userId,
        operationType: fields.operationType,
        idempotencyKey: fields.idempotencyKey,
        requestHash: fields.requestHash,
        resultCode: fields.resultCode,
        response: fields.response,
        netAmount: fields.netAmount,
        creditedAmount: fields.creditedAmount ?? 0,
        actorType: fields.actorType,
        actorId: fields.actorId,
        reasonCode: fields.reasonCode ?? null,
        reasonText: fields.reasonText ?? null,
        approvalId: fields.approvalId ?? null,
        isTest: fields.isTest,
        createdAt: this.common.now,
      },
    });
  }

  /** Everything after the operation row. One ledger row per statement, because each checks the one before it. */
  async writeRows(tx: Tx, wallet: { status?: WalletStatus } = {}): Promise<void> {
    if (this.newLots.size > 0) {
      await tx.coinLot.createMany({
        data: [...this.newLots.values()].map((lot) => ({
          ...lot,
          remaining: this.remaining.get(lot.id!) ?? 0,
        })),
      });
    }
    for (const [lotId, remaining] of this.remaining) {
      if (!this.newLots.has(lotId)) await tx.coinLot.update({ where: { id: lotId }, data: { remaining } });
    }
    for (const data of this.rows) await tx.coinTransaction.create({ data });
    for (const data of this.debts) await tx.walletDebtEntry.create({ data });
    await tx.coinWallet.update({
      where: { id: this.wallet.id },
      data: {
        purchasedBalance: this.balances.PURCHASED,
        bonusBalance: this.balances.BONUS,
        testBalance: this.balances.TEST,
        coinDebt: this.debt,
        lastSeq: this.seq,
        updatedAt: this.common.now,
        ...wallet,
      },
    });
  }
}
