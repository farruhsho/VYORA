import type { CoinOperationType, LedgerPage, LedgerQuery, Wallet } from '@platform/contracts';
import { Injectable, Logger } from '@nestjs/common';
import { Prisma, type CoinTransaction } from '@prisma/client';
import { AppError, notFound } from '../../common/errors/app-error';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { AuditService, type OverrideReason } from '../../kernel/audit/audit.service';
import { Clock } from '../../kernel/clock/clock';
import { CryptoService } from '../../kernel/crypto/crypto.service';
import { OutboxService } from '../../kernel/events/outbox.service';
import { MetricsService } from '../../kernel/metrics/metrics.service';
import { PortsService } from '../../kernel/ports/ports';
import { SettingsService } from '../../kernel/settings/settings.service';
import { contentHash } from '../../kernel/util/canonical-json';
import { DAY, addMs } from '../../kernel/util/time';
import { AccessService } from '../access/access.service';
import type { WalletStatePort } from '../access/access.types';
import { UnlocksService } from '../access/unlocks.service';
import { AnalyticsService } from '../analytics/analytics.service';
import { CatalogService } from '../catalog/catalog.service';
import { UsersService } from '../users/users.service';
import type { ViewerContext } from '../users/users.types';
import { Booking, type LotRow } from './book';
import { clawback as planClawback, repayments, spend } from './coin-rules';
import { WalletReads } from './wallet-reads.service';
import { WalletStore } from './wallet.store';
import {
  WATCHED_SHARE,
  type ClawbackCommand,
  type ClawbackResult,
  type CoinUnlockResult,
  type CreditCommand,
  type OperationResult,
  type RemovalRefundPage,
  type ReverseClawbackCommand,
  type ReverseEntryCommand,
  type UnlockCommand,
  type WatchedSharePort,
} from './wallet.types';

/** What a frozen wallet still takes: money that was really paid, and corrections of the system (BR-358). */
const FROZEN_CREDITS: ReadonlySet<CoinOperationType> = new Set([
  'PURCHASE_CREDIT',
  'PLAN_BONUS_CREDIT',
  'TEST_CREDIT',
  'REFUND_REVERSAL',
  'CONTENT_REMOVAL_REFUND',
]);
/** BR-260: whoever saw this much of a removed episode gets nothing back. */
const WATCHED_ENOUGH = 0.9;
/** BR-260, BR-712: bonus coins that come back live at least this long. */
const RETURNED_BONUS_MS = 7 * DAY;

type StoredUnlock = Pick<CoinUnlockResult, 'status' | 'debited' | 'balanceAfter'> & { episodeId: string };
type StoredOperation = Omit<OperationResult, 'replayed'> & {
  recovered?: number;
  debtCreated?: number;
  paymentId?: string;
};

/** A lot that comes back, with the movement that books it. */
interface ReturnedCoins {
  lot: Omit<LotRow, 'id' | 'remaining' | 'createdAt' | 'originalAmount'>;
  amount: number;
  movement: Parameters<Booking['move']>[3];
}

/** An ad or a promotion opened the episode between our check and our insert. */
class UnlockRaceLost extends Error {}

/**
 * Coins arrive, are spent and are taken back only here, each movement in one transaction under the row lock of the
 * wallet, with its idempotency key and append-only ledger rows (ARCHITECTURE 9.1 to 9.3, BR-300 to BR-359, BR-700 to BR-712).
 */
@Injectable()
export class WalletService implements WalletStatePort {
  private readonly logger = new Logger(WalletService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly crypto: CryptoService,
    private readonly settings: SettingsService,
    private readonly outbox: OutboxService,
    private readonly audit: AuditService,
    private readonly metrics: MetricsService,
    private readonly ports: PortsService,
    private readonly analytics: AnalyticsService,
    private readonly users: UsersService,
    private readonly access: AccessService,
    private readonly unlocks: UnlocksService,
    private readonly catalog: CatalogService,
    private readonly store: WalletStore,
    private readonly reads: WalletReads,
  ) {}

  /** Spendable coins come from the lots, never from the cached columns: expired lots stay there until the job runs. */
  balance(userId: string): Promise<Wallet> {
    return this.reads.wallet(userId, this.clock.now());
  }

  ledger(userId: string, query: LedgerQuery): Promise<LedgerPage> {
    return this.reads.ledger(userId, query);
  }

  /**
   * Waits for and then holds the lock of this person's coin movements until the transaction ends, without creating a
   * wallet. An ad unlock takes it after its own attempt, so a coin unlock of the same episode either finished before
   * and is seen, or waits and then sees the ad unlock (BR-219).
   */
  async holdCoinMovements(tx: Tx, userId: string): Promise<void> {
    await this.store.lockIfExists(tx, userId);
  }

  /** WALLET_STATE of `access`: what the locked sheet says about coins (BR-204). */
  async stateOf(userId: string): Promise<{ spendable: number; isFrozen: boolean }> {
    const wallet = await this.balance(userId);
    return { spendable: wallet.balance, isFrozen: wallet.status !== 'ACTIVE' };
  }

  /** BR-210: at most one debit, whatever arrives at the same moment. Playback adds the grant afterwards. */
  async unlockEpisode(cmd: UnlockCommand): Promise<CoinUnlockResult> {
    const viewer = await this.users.viewerContext(cmd.user, cmd.countryCode);
    try {
      return await this.prisma.inTransaction((tx) => this.unlockOnce(tx, viewer, cmd));
    } catch (error) {
      if (!(error instanceof UnlockRaceLost)) throw error;
      // The other unlock is committed now, so the resolver finds it and nothing is charged.
      return this.prisma.inTransaction((tx) => this.unlockOnce(tx, viewer, cmd));
    }
  }

  /** BR-303, BR-710. Rewards on a frozen wallet are refused with WALLET_FROZEN, and the caller holds them. */
  async credit(tx: Tx, cmd: CreditCommand): Promise<OperationResult> {
    requireLots(cmd);
    const wallet = await this.store.lock(tx, cmd.userId);
    const stored = await this.store.replay<StoredOperation>(
      tx,
      cmd.userId,
      cmd.operationType,
      cmd.idempotencyKey,
      cmd.requestHash,
    );
    if (stored) return resultOf(stored);
    if (wallet.status === 'CLOSED') throw new AppError('INVALID_STATE', { currentState: 'CLOSED' });
    if (wallet.status === 'FROZEN' && !FROZEN_CREDITS.has(cmd.operationType))
      throw new AppError('WALLET_FROZEN');
    const now = this.clock.now();
    const booking = new Booking(wallet, this.crypto.newId(), {
      now,
      idempotencyKey: cmd.idempotencyKey,
      verification: cmd.verification,
      actorType: cmd.actor.type,
      actorId: cmd.actor.id,
      reasonCode: cmd.reason?.reasonCode ?? null,
    });
    const credited = cmd.lots.reduce((sum, lot) => sum + lot.amount, 0);
    const repaid = this.returnCoins(
      booking,
      cmd.lots.map((lot) => ({
        lot: {
          bucket: lot.bucket,
          source: lot.source,
          unitValueMicros: lot.unitValue?.micros ?? 0n,
          unitCurrency: lot.unitValue?.currency ?? null,
          usdUnitValueMicros: lot.unitValue?.usdMicros ?? 0n,
          expiresAt: lot.bucket === 'BONUS' ? lot.expiresAt : null,
          isTest: lot.bucket === 'TEST',
          paymentId: cmd.paymentId ?? null,
          originLotId: lot.originLotId ?? null,
        },
        amount: lot.amount,
        movement: {
          type:
            lot.bucket === 'PURCHASED'
              ? 'PURCHASE_CREDIT'
              : lot.bucket === 'BONUS'
                ? 'BONUS_CREDIT'
                : 'TEST_CREDIT',
          source: lot.source,
          sourceRef: cmd.sourceRef,
          paymentId: cmd.paymentId ?? null,
        },
      })),
    );
    const result = {
      operationId: booking.operationId,
      netAmount: credited - repaid,
      balanceAfter: booking.total,
    };
    await booking.writeOperation(tx, {
      operationType: cmd.operationType,
      idempotencyKey: cmd.idempotencyKey,
      requestHash: cmd.requestHash,
      resultCode: 'CREDITED',
      response: result,
      netAmount: result.netAmount,
      creditedAmount: credited,
      actorType: cmd.actor.type,
      actorId: cmd.actor.id,
      reasonCode: cmd.reason?.reasonCode ?? null,
      reasonText: cmd.reason?.reasonText ?? null,
      approvalId: cmd.approvalId ?? null,
      isTest: cmd.isTest,
    });
    await booking.writeRows(tx);
    await this.announce(tx, cmd.userId, booking.operationId, { credited, debtChange: -repaid });
    return { ...result, replayed: false };
  }

  /** BR-701, BR-710. Works on frozen and closed wallets too: what was not paid for is always taken back. */
  async clawback(tx: Tx, cmd: ClawbackCommand): Promise<ClawbackResult> {
    if (!Number.isInteger(cmd.coins) || cmd.coins < 0) throw new Error(`A clawback of ${cmd.coins} coins`);
    const wallet = await this.store.lock(tx, cmd.userId);
    const stored = await this.store.replay<StoredOperation>(
      tx,
      cmd.userId,
      cmd.kind,
      cmd.idempotencyKey,
      cmd.requestHash,
    );
    if (stored)
      return { ...resultOf(stored), recovered: stored.recovered!, debtCreated: stored.debtCreated! };
    const now = this.clock.now();
    const plan = planClawback(
      await this.store.lots(tx, wallet.id),
      cmd.paymentId,
      cmd.coins,
      now,
      cmd.isTest,
    );
    const booking = new Booking(wallet, this.crypto.newId(), {
      now,
      idempotencyKey: cmd.idempotencyKey,
      verification: 'NOT_REQUIRED',
      actorType: cmd.actor.type,
      actorId: cmd.actor.id,
    });
    const source = cmd.kind === 'REFUND_CLAWBACK' ? 'REFUND' : 'CHARGEBACK';
    for (const { lot, amount } of plan.slices) {
      booking.move(this.crypto.newId(), lot, -amount, {
        type: cmd.kind,
        source,
        sourceRef: `refund:${cmd.refundId}`,
        paymentId: cmd.paymentId,
      });
    }
    if (plan.debt > 0) {
      booking.changeDebt(this.crypto.newId(), 'DEBT_CREATED', plan.debt, {
        causeRef: `refund:${cmd.refundId}`,
        idempotencyKey: `debt:${booking.operationId}`,
        refundId: cmd.refundId,
        isTest: cmd.isTest,
      });
    }
    const recovered = cmd.coins - plan.debt;
    const result = {
      operationId: booking.operationId,
      netAmount: -recovered,
      balanceAfter: booking.total,
      recovered,
      debtCreated: plan.debt,
    };
    await booking.writeOperation(tx, {
      operationType: cmd.kind,
      idempotencyKey: cmd.idempotencyKey,
      requestHash: cmd.requestHash,
      resultCode: 'CLAWED_BACK',
      response: { ...result, paymentId: cmd.paymentId },
      netAmount: -recovered,
      actorType: cmd.actor.type,
      actorId: cmd.actor.id,
      isTest: cmd.isTest,
    });
    await booking.writeRows(tx);
    await this.announce(tx, cmd.userId, booking.operationId, { credited: 0, debtChange: plan.debt });
    return { ...result, replayed: false };
  }

  /**
   * BR-712: the debt of that clawback is cancelled first, the rest comes back as new lots in the original buckets.
   * Coins that repaid this debt in the meantime come back too, at the value of the refunded purchase; coins that an
   * approved correction gave back already do not (BR-359).
   */
  async reverseClawback(
    tx: Tx,
    { clawbackOperationId, idempotencyKey }: ReverseClawbackCommand,
  ): Promise<OperationResult> {
    const original = await tx.coinOperation.findUnique({
      where: { id: clawbackOperationId },
      include: { transactions: { orderBy: { seq: 'asc' } }, debtEntries: true },
    });
    if (!original || !['REFUND_CLAWBACK', 'CHARGEBACK_CLAWBACK'].includes(original.operationType))
      throw notFound('coin_operation');
    const wallet = await this.store.lock(tx, original.userId);
    const requestHash = contentHash({ clawbackOperationId });
    const stored = await this.store.replay<StoredOperation>(
      tx,
      original.userId,
      'REFUND_REVERSAL',
      idempotencyKey,
      requestHash,
    );
    if (stored) return resultOf(stored);
    // The same clawback under another key: the debt it cancelled would count as repaid and come back a second time.
    const earlier = await tx.coinOperation.findFirst({
      where: { userId: original.userId, operationType: 'REFUND_REVERSAL', requestHash },
      select: { response: true },
    });
    if (earlier) return resultOf(earlier.response as StoredOperation);
    const now = this.clock.now();
    const booking = new Booking(wallet, this.crypto.newId(), {
      now,
      idempotencyKey,
      verification: 'NOT_REQUIRED',
      actorType: 'SYSTEM',
      actorId: null,
    });
    // BR-325: the coins of a deleted account were forfeited. Only its debt goes.
    const isClosed = wallet.status === 'CLOSED';
    const created = original.debtEntries
      .filter(({ type }) => type === 'DEBT_CREATED')
      .reduce((sum, { amount }) => sum + amount, 0);
    const cancelled = Math.min(created, wallet.coinDebt);
    const refundId = original.debtEntries[0]?.refundId ?? null;
    if (cancelled > 0) {
      booking.changeDebt(this.crypto.newId(), 'DEBT_CANCELLED', cancelled, {
        causeRef: `operation:${clawbackOperationId}`,
        idempotencyKey: `cancel:${booking.operationId}`,
        refundId,
        isTest: original.isTest,
      });
    }
    const paymentId = (original.response as StoredOperation).paymentId ?? null;
    const paid = isClosed ? 0 : created - cancelled;
    const clawed = isClosed ? [] : await this.unreversed(tx, original.transactions);
    const lots = byId(
      await this.store.lotsById(tx, [
        ...clawed.map(({ lotId }) => lotId),
        ...(paid > 0 && paymentId ? await this.paymentLotIds(tx, paymentId) : []),
      ]),
    );
    const movement = (paymentRef: string | null) => ({
      type: 'REFUND_REVERSAL_CREDIT' as const,
      source: original.operationType === 'REFUND_CLAWBACK' ? ('REFUND' as const) : ('CHARGEBACK' as const),
      sourceRef: original.transactions[0]?.sourceRef ?? null,
      paymentId: paymentRef,
    });
    const items: ReturnedCoins[] = clawed.map((row) => ({
      lot: returnedLot(lots.get(row.lotId)!, now),
      amount: -row.amount,
      movement: movement(row.paymentId),
    }));
    const paymentLot = paymentId
      ? [...lots.values()].find((lot) => lot.paymentId === paymentId && !lot.originLotId)
      : undefined;
    if (paid > 0) {
      if (!paymentLot)
        throw new Error(`The coins of payment ${paymentId} cannot be returned without its lot`);
      items.push({ lot: returnedLot(paymentLot, now), amount: paid, movement: movement(paymentId) });
    }
    const returned = items.reduce((sum, { amount }) => sum + amount, 0);
    const repaid = this.returnCoins(booking, items);
    const result = {
      operationId: booking.operationId,
      netAmount: returned - repaid,
      balanceAfter: booking.total,
    };
    await booking.writeOperation(tx, {
      operationType: 'REFUND_REVERSAL',
      idempotencyKey,
      requestHash,
      resultCode: 'REVERSED',
      response: result,
      netAmount: result.netAmount,
      creditedAmount: returned,
      actorType: 'SYSTEM',
      actorId: null,
      isTest: original.isTest,
    });
    await booking.writeRows(tx);
    await this.announce(tx, original.userId, booking.operationId, {
      credited: returned,
      debtChange: -(cancelled + repaid),
    });
    return { ...result, replayed: false };
  }

  /**
   * BR-359: executor of an approved LEDGER_REVERSAL. A compensating row into the same lot, never below zero. A row that
   * a removal refund or a refund reversal gave back already is not given back twice, and a repayment that is undone
   * leaves its debt owed again (BR-703).
   */
  async reverseEntry(
    tx: Tx,
    { entryId, approvalId, reason, actor }: ReverseEntryCommand,
  ): Promise<OperationResult> {
    const entry = await tx.coinTransaction.findUnique({ where: { id: entryId } });
    if (!entry) throw notFound('coin_transaction');
    if (entry.type === 'REVERSAL') throw new AppError('INVALID_STATE', { currentState: 'REVERSAL' });
    const wallet = await this.store.lock(tx, entry.userId);
    const idempotencyKey = `reversal:${entryId}`;
    const requestHash = contentHash({ entryId, approvalId });
    const stored = await this.store.replay<StoredOperation>(
      tx,
      entry.userId,
      'LEDGER_REVERSAL',
      idempotencyKey,
      requestHash,
    );
    if (stored) return resultOf(stored);
    if (await this.compensated(tx, entry))
      throw new AppError('INVALID_STATE', { currentState: 'ALREADY_COMPENSATED' });
    const [lot] = await this.store.lotsById(tx, [entry.lotId]);
    const amount = -entry.amount;
    // BR-325: the coins of a deleted account were forfeited; none come back.
    if (amount > 0 && wallet.status === 'CLOSED')
      throw new AppError('INVALID_STATE', { currentState: 'CLOSED' });
    const now = this.clock.now();
    // Coins put back into an expired lot could never be spent, and its expiry has run or will take them at once. They
    // come back in a lot of their own that lives seven more days, as after a removal (BR-260).
    const intoNewLot = amount > 0 && lot!.expiresAt !== null && lot!.expiresAt <= now;
    const after = lot!.remaining + amount;
    if (!intoNewLot && (after < 0 || after > lot!.originalAmount))
      throw new AppError('INVALID_STATE', { currentState: 'LOT_CHANGED' });
    const booking = new Booking(wallet, this.crypto.newId(), {
      now,
      idempotencyKey,
      verification: 'NOT_REQUIRED',
      actorType: 'STAFF',
      actorId: actor.userId,
      reasonCode: reason.reasonCode,
    });
    const target = intoNewLot
      ? booking.addLot(this.crypto.newId(), { ...returnedLot(lot!, now), originalAmount: amount })
      : lot!;
    booking.move(this.crypto.newId(), target, amount, {
      type: 'REVERSAL',
      source: 'REVERSAL',
      sourceRef: `entry:${entryId}`,
      reversedEntryId: entryId,
      paymentId: entry.paymentId,
      episodeUnlockId: entry.episodeUnlockId,
    });
    const debtCreated = entry.type === 'DEBT_REPAYMENT' ? amount : 0;
    if (debtCreated > 0) {
      booking.changeDebt(this.crypto.newId(), 'DEBT_CREATED', debtCreated, {
        causeRef: `entry:${entryId}`,
        idempotencyKey: `debt:${booking.operationId}`,
        isTest: entry.isTest,
      });
    }
    const result = { operationId: booking.operationId, netAmount: amount, balanceAfter: booking.total };
    await booking.writeOperation(tx, {
      operationType: 'LEDGER_REVERSAL',
      idempotencyKey,
      requestHash,
      resultCode: 'REVERSED',
      response: result,
      netAmount: amount,
      actorType: 'STAFF',
      actorId: actor.userId,
      reasonCode: reason.reasonCode,
      reasonText: reason.reasonText,
      approvalId,
      isTest: entry.isTest,
    });
    await booking.writeRows(tx);
    this.audit.record(tx, {
      action: 'wallet.entry.reverse',
      entityType: 'coin_transaction',
      entityId: entryId,
      before: { type: entry.type, amount: entry.amount, lotId: entry.lotId },
      after: { operationId: booking.operationId, amount, lotId: target.id, debtCreated },
      reasonCode: reason.reasonCode,
      reasonText: reason.reasonText,
      approvalId,
    });
    await this.announce(tx, entry.userId, booking.operationId, { credited: 0, debtChange: debtCreated });
    return { ...result, replayed: false };
  }

  /**
   * BR-260, job `wallet.removal-refund`: coin unlocks of a removed episode whose owner saw less than 90 % get their
   * coins back in the buckets they came from. One transaction per person; a refunded unlock is not looked at again.
   * A refund that fails holds up nobody else: it is counted, raises an alert and stays owed for the next run.
   */
  async refundRemovedEpisode(
    episodeId: string,
    afterUnlockId: string | null,
    limit: number,
  ): Promise<RemovalRefundPage> {
    const episode = await this.catalog.episodeFactsInTx(this.prisma, episodeId);
    if (episode?.status !== 'REMOVED') return { done: true, last: afterUnlockId, refunded: 0, failed: 0 };
    const after = afterUnlockId === null ? Prisma.empty : Prisma.sql`AND u.id > ${afterUnlockId}::uuid`;
    // `episode_unlocks` belongs to `access`, which has no list of unlocks yet (changeRequests of W2-1).
    const unlocks = await this.prisma.$queryRaw<{ id: string; userId: string; operationId: string }[]>`
      SELECT u.id, u.user_id AS "userId", u.operation_id AS "operationId" FROM episode_unlocks u
       WHERE u.episode_id = ${episodeId}::uuid AND u.source = 'COINS' AND u.revoked_at IS NULL ${after}
         AND NOT EXISTS (SELECT 1 FROM coin_operations o
                          WHERE o.user_id = u.user_id AND o.operation_type = 'CONTENT_REMOVAL_REFUND'
                            AND o.idempotency_key = 'removal:' || u.id::text)
       ORDER BY u.id LIMIT ${limit}`;
    const shares = await this.ports.require<WatchedSharePort>(WATCHED_SHARE).maxShares(
      episodeId,
      unlocks.map(({ userId }) => userId),
    );
    let refunded = 0;
    let failed = 0;
    for (const unlock of unlocks) {
      if ((shares.get(unlock.userId) ?? 0) >= WATCHED_ENOUGH) continue;
      try {
        if (await this.prisma.inTransaction((tx) => this.refundUnlock(tx, episodeId, unlock))) refunded += 1;
      } catch (error) {
        failed += 1;
        this.logger.error(
          { err: error, episodeId, unlockId: unlock.id },
          'The coins of an unlock could not come back',
        );
        this.metrics.alert('wallet.removal-refund-failed', { episodeId, unlockId: unlock.id });
      }
    }
    return { done: unlocks.length < limit, last: unlocks.at(-1)?.id ?? afterUnlockId, refunded, failed };
  }

  /** BR-322, job `wallet.expire-lots`: one EXPIRY row per lot, key `expiry:{lotId}`. Frozen wallets wait for review. */
  async expireLots(limit: number): Promise<number> {
    const due = await this.prisma.$queryRaw<{ id: string; userId: string }[]>`
      SELECT l.id, l.user_id AS "userId" FROM coin_lots l JOIN coin_wallets w ON w.id = l.wallet_id
       WHERE l.bucket = 'BONUS' AND l.remaining > 0 AND l.expires_at <= ${this.clock.now()} AND w.status <> 'FROZEN'
       ORDER BY l.expires_at, l.id LIMIT ${limit}`;
    const byUser = new Map<string, string[]>();
    for (const { id, userId } of due) byUser.set(userId, [...(byUser.get(userId) ?? []), id]);
    let expired = 0;
    for (const [userId, lotIds] of byUser) {
      try {
        expired += await this.prisma.inTransaction((tx) => this.expire(tx, userId, lotIds));
      } catch (error) {
        this.logger.error({ err: error, userId }, 'Bonus coins of a wallet could not expire');
      }
    }
    return expired;
  }

  /** BR-325: at hard deletion every lot is emptied and the wallet closes. Runs inside the erase of `users`. */
  async forfeit(tx: Tx, userId: string): Promise<void> {
    if (!(await this.store.find(tx, userId))) return;
    const wallet = await this.store.lock(tx, userId);
    if (wallet.status === 'CLOSED') return;
    const idempotencyKey = `forfeit:${userId}`;
    const now = this.clock.now();
    const lots = await this.store.lots(tx, wallet.id);
    const booking = new Booking(wallet, this.crypto.newId(), {
      now,
      idempotencyKey,
      verification: 'NOT_REQUIRED',
      actorType: 'SYSTEM',
      actorId: null,
    });
    for (const lot of lots) {
      booking.move(this.crypto.newId(), lot, -lot.remaining, { type: 'FORFEIT', source: 'ACCOUNT_DELETION' });
    }
    const forfeited = lots.reduce((sum, { remaining }) => sum + remaining, 0);
    await booking.writeOperation(tx, {
      operationType: 'ACCOUNT_FORFEIT',
      idempotencyKey,
      requestHash: contentHash({ userId }),
      resultCode: 'FORFEITED',
      response: { operationId: booking.operationId, netAmount: -forfeited, balanceAfter: 0 },
      netAmount: -forfeited,
      actorType: 'SYSTEM',
      actorId: null,
      isTest: false,
    });
    await booking.writeRows(tx, { status: 'CLOSED' });
  }

  /** BR-358: spending answers WALLET_FROZEN until a person looks. Purchases are still credited. */
  async freeze(tx: Tx, userId: string, reason: string): Promise<void> {
    const wallet = await this.store.lock(tx, userId);
    if (wallet.status !== 'ACTIVE') return;
    const now = this.clock.now();
    await tx.coinWallet.update({
      where: { id: wallet.id },
      data: { status: 'FROZEN', frozenReason: reason.slice(0, 500), frozenAt: now, updatedAt: now },
    });
    await this.outbox.publish(tx, 'wallet.frozen', { userId, reason });
    this.audit.record(tx, {
      action: 'wallet.freeze',
      entityType: 'coin_wallet',
      entityId: wallet.id,
      after: { reason },
      flagged: true,
    });
  }

  async unfreeze(tx: Tx, userId: string, reason: OverrideReason): Promise<void> {
    const wallet = await this.store.lock(tx, userId);
    if (wallet.status !== 'FROZEN') return;
    const before = await tx.coinWallet.findUniqueOrThrow({
      where: { id: wallet.id },
      select: { frozenReason: true, frozenAt: true },
    });
    await tx.coinWallet.update({
      where: { id: wallet.id },
      data: { status: 'ACTIVE', frozenReason: null, frozenAt: null, updatedAt: this.clock.now() },
    });
    this.audit.record(tx, {
      action: 'wallet.unfreeze',
      entityType: 'coin_wallet',
      entityId: wallet.id,
      before: { reason: before.frozenReason, frozenAt: before.frozenAt?.toISOString() ?? null },
      reasonCode: reason.reasonCode,
      reasonText: reason.reasonText,
    });
  }

  private async unlockOnce(tx: Tx, viewer: ViewerContext, cmd: UnlockCommand): Promise<CoinUnlockResult> {
    const { user, episodeId, idempotency } = cmd;
    const operationType = cmd.mode === 'AUTO' ? 'AUTO_UNLOCK' : 'EPISODE_UNLOCK';
    const wallet = await this.store.lock(tx, user.userId);
    const now = this.clock.now();
    const stored = await this.store.replay<StoredUnlock>(
      tx,
      user.userId,
      operationType,
      idempotency.key,
      idempotency.requestHash,
    );
    if (stored) {
      const { status, debited, balanceAfter } = stored;
      return { status, debited, balanceAfter, replayed: true };
    }
    if (wallet.status !== 'ACTIVE') throw new AppError('WALLET_FROZEN');
    if (cmd.mode === 'AUTO') {
      // BR-1403: never for a minor, whatever the stored preference says.
      if (viewer.isMinor) throw new AppError('UNLOCK_METHOD_UNAVAILABLE');
      await this.requireAutoRoom(tx, user.userId, now);
    }
    const { decision, facts } = await this.access.resolve(viewer, episodeId, { tx });
    const total = wallet.purchasedBalance + wallet.bonusBalance + wallet.testBalance;
    if (decision.status === 'ALLOW')
      return { status: 'ALREADY_ENTITLED', debited: 0, balanceAfter: total, replayed: false };
    if (decision.status === 'DENY') throw this.access.toError(decision);
    const offer = decision.offers.find((candidate) => candidate.type === 'COINS');
    if (!offer) throw new AppError('UNLOCK_METHOD_UNAVAILABLE');
    const { price } = offer;
    if (price !== cmd.expectedPrice) throw new AppError('PRICE_CHANGED', { currentPrice: price });
    const planned = spend(await this.store.lots(tx, wallet.id), price, now);
    if (!planned.slices) throw new AppError('INSUFFICIENT_COINS', { shortfall: planned.shortfall });
    const isTest = user.isTestAccount || planned.slices.some(({ lot }) => lot.bucket === 'TEST');
    const booking = new Booking(wallet, this.crypto.newId(), {
      now,
      idempotencyKey: idempotency.key,
      verification: 'NOT_REQUIRED',
      actorType: 'USER',
      actorId: user.userId,
    });
    const response: StoredUnlock = {
      status: 'UNLOCKED',
      debited: price,
      balanceAfter: total - price,
      episodeId,
    };
    await booking.writeOperation(tx, {
      operationType,
      idempotencyKey: idempotency.key,
      requestHash: idempotency.requestHash,
      resultCode: 'UNLOCKED',
      response,
      netAmount: -price,
      actorType: 'USER',
      actorId: user.userId,
      isTest,
    });
    const unlock = await this.unlocks.create(tx, {
      userId: user.userId,
      episodeId,
      seriesId: facts.seriesId,
      source: 'COINS',
      isTest,
      coinsSpent: price,
      priceSnapshot: price,
      operationId: booking.operationId,
      promoRedemptionId: null,
      grantedById: null,
    });
    if (!unlock) throw new UnlockRaceLost();
    const isFilm = facts.contentType === 'FILM';
    for (const { lot, amount } of planned.slices) {
      booking.move(this.crypto.newId(), lot, -amount, {
        type: 'SPEND_UNLOCK',
        source: isFilm ? 'FILM_UNLOCK' : 'EPISODE_UNLOCK',
        sourceRef: `episode:${episodeId}`,
        episodeUnlockId: unlock.unlockId,
      });
    }
    await booking.writeRows(tx);
    await this.analytics.track(
      tx,
      'episode_unlocked',
      {
        seriesId: facts.seriesId,
        episodeId,
        source: 'COINS',
        scope: isFilm ? 'FILM' : 'EPISODE',
        coinsSpent: price,
        auto: cmd.mode === 'AUTO',
      },
      { userId: user.userId, isTest },
    );
    return { status: 'UNLOCKED', debited: price, balanceAfter: booking.total, replayed: false };
  }

  /** BR-215: at most `access.auto_unlock_daily_max` auto-unlocks per reward day, counted under the wallet lock. */
  private async requireAutoRoom(tx: Tx, userId: string, now: Date): Promise<void> {
    const max = await this.settings.getInTx(tx, 'access.auto_unlock_daily_max');
    const zone =
      (await this.settings.getInTx(tx, 'rewards.unlock.reset_time_zone')) ??
      (await this.settings.getInTx(tx, 'platform.time_zone'));
    const [row] = await tx.$queryRaw<{ used: number }[]>`
      SELECT count(*)::int AS used FROM coin_operations o, app_reward_window(${now}::timestamptz, ${zone}) w
       WHERE o.user_id = ${userId}::uuid AND o.operation_type = 'AUTO_UNLOCK' AND o.created_at >= w.window_start`;
    if (row!.used >= max) throw new AppError('UNLOCK_METHOD_UNAVAILABLE');
  }

  private async refundUnlock(
    tx: Tx,
    episodeId: string,
    unlock: { id: string; userId: string; operationId: string },
  ): Promise<boolean> {
    const wallet = await this.store.lock(tx, unlock.userId);
    const idempotencyKey = `removal:${unlock.id}`;
    const requestHash = contentHash({ unlockId: unlock.id });
    if (await this.store.replay(tx, unlock.userId, 'CONTENT_REMOVAL_REFUND', idempotencyKey, requestHash))
      return false;
    if (wallet.status === 'CLOSED') return false;
    const spent = await this.unreversed(
      tx,
      await tx.coinTransaction.findMany({
        where: { operationId: unlock.operationId, type: 'SPEND_UNLOCK' },
        orderBy: { seq: 'asc' },
      }),
    );
    // An approved correction gave every coin back already (BR-359).
    if (spent.length === 0) return false;
    const lots = byId(
      await this.store.lotsById(
        tx,
        spent.map(({ lotId }) => lotId),
      ),
    );
    const now = this.clock.now();
    const booking = new Booking(wallet, this.crypto.newId(), {
      now,
      idempotencyKey,
      verification: 'NOT_REQUIRED',
      actorType: 'SYSTEM',
      actorId: null,
    });
    const items: ReturnedCoins[] = spent.map((row) => ({
      lot: returnedLot(lots.get(row.lotId)!, now),
      amount: -row.amount,
      movement: {
        type: 'CONTENT_REMOVAL_REFUND',
        source: 'CONTENT_REMOVAL',
        sourceRef: `episode:${episodeId}`,
        episodeUnlockId: unlock.id,
      },
    }));
    const returned = items.reduce((sum, { amount }) => sum + amount, 0);
    const repaid = this.returnCoins(booking, items);
    const result = {
      operationId: booking.operationId,
      netAmount: returned - repaid,
      balanceAfter: booking.total,
    };
    await booking.writeOperation(tx, {
      operationType: 'CONTENT_REMOVAL_REFUND',
      idempotencyKey,
      requestHash,
      resultCode: 'REFUNDED',
      response: result,
      netAmount: result.netAmount,
      creditedAmount: returned,
      actorType: 'SYSTEM',
      actorId: null,
      isTest: items.some(({ lot }) => lot.isTest),
    });
    await booking.writeRows(tx);
    await this.announce(tx, unlock.userId, booking.operationId, { credited: returned, debtChange: -repaid });
    return true;
  }

  private async expire(tx: Tx, userId: string, lotIds: readonly string[]): Promise<number> {
    let wallet = await this.store.lock(tx, userId);
    // Frozen between the search and the lock: the lots wait for the review too.
    if (wallet.status === 'FROZEN') return 0;
    const now = this.clock.now();
    let expired = 0;
    for (const lot of await this.store.lotsById(tx, lotIds)) {
      if (lot.bucket !== 'BONUS' || lot.remaining === 0 || lot.expiresAt === null || lot.expiresAt > now)
        continue;
      const idempotencyKey = `expiry:${lot.id}`;
      const requestHash = contentHash({ lotId: lot.id });
      if (await this.store.replay(tx, userId, 'EXPIRY', idempotencyKey, requestHash)) continue;
      const booking = new Booking(wallet, this.crypto.newId(), {
        now,
        idempotencyKey,
        verification: 'NOT_REQUIRED',
        actorType: 'SYSTEM',
        actorId: null,
      });
      booking.move(this.crypto.newId(), lot, -lot.remaining, { type: 'EXPIRY', source: 'EXPIRY' });
      await booking.writeOperation(tx, {
        operationType: 'EXPIRY',
        idempotencyKey,
        requestHash,
        resultCode: 'EXPIRED',
        response: {
          operationId: booking.operationId,
          netAmount: -lot.remaining,
          balanceAfter: booking.total,
        },
        netAmount: -lot.remaining,
        actorType: 'SYSTEM',
        actorId: null,
        isTest: false,
      });
      await booking.writeRows(tx);
      wallet = booking.walletAfter();
      expired += 1;
    }
    return expired;
  }

  /**
   * New lots with their ledger rows, each followed at once by the repayment of a coin debt (BR-710). TEST coins never
   * repay. Returns the repaid coins.
   */
  private returnCoins(booking: Booking, items: readonly ReturnedCoins[]): number {
    const repays = repayments(
      items.map(({ lot, amount }) => ({ bucket: lot.bucket, amount })),
      booking.coinDebt,
    );
    items.forEach(({ lot, amount, movement }, index) => {
      const row = booking.addLot(this.crypto.newId(), { ...lot, originalAmount: amount });
      booking.move(this.crypto.newId(), row, amount, movement);
      const repay = repays[index]!;
      if (repay > 0) {
        booking.move(this.crypto.newId(), row, -repay, {
          type: 'DEBT_REPAYMENT',
          source: 'DEBT',
          sourceRef: movement.sourceRef ?? null,
          paymentId: movement.paymentId ?? null,
        });
      }
    });
    const repaid = repays.reduce((sum, repay) => sum + repay, 0);
    if (repaid > 0) {
      booking.changeDebt(this.crypto.newId(), 'DEBT_REPAID', repaid, {
        causeRef: `operation:${booking.operationId}`,
        idempotencyKey: `repay:${booking.operationId}`,
        isTest: false,
      });
    }
    return repaid;
  }

  private async paymentLotIds(tx: Tx, paymentId: string): Promise<string[]> {
    const lots = await tx.coinLot.findMany({
      where: { paymentId, originLotId: null },
      select: { id: true },
    });
    return lots.map(({ id }) => id);
  }

  /**
   * Whether another operation gave this row back already. A removal refund returns every spend of its unlock that no
   * correction returned, and a refund reversal every row of its clawback, each in full and once (BR-260, BR-712).
   */
  private async compensated(
    tx: Tx,
    entry: Pick<CoinTransaction, 'userId' | 'type' | 'operationId' | 'episodeUnlockId'>,
  ): Promise<boolean> {
    const by: Prisma.CoinOperationWhereInput | null =
      entry.type === 'SPEND_UNLOCK' && entry.episodeUnlockId
        ? {
            operationType: 'CONTENT_REMOVAL_REFUND',
            idempotencyKey: `removal:${entry.episodeUnlockId}`,
          }
        : entry.type === 'REFUND_CLAWBACK' || entry.type === 'CHARGEBACK_CLAWBACK'
          ? {
              operationType: 'REFUND_REVERSAL',
              requestHash: contentHash({ clawbackOperationId: entry.operationId }),
            }
          : null;
    return by !== null && (await tx.coinOperation.count({ where: { userId: entry.userId, ...by } })) > 0;
  }

  /** Ledger rows less what approved LEDGER_REVERSAL rows already gave back of them (BR-359); rows with nothing left go. */
  private async unreversed<T extends { id: string; amount: number }>(
    tx: Tx,
    rows: readonly T[],
  ): Promise<T[]> {
    if (rows.length === 0) return [];
    const reversals = await tx.coinTransaction.findMany({
      where: { type: 'REVERSAL', reversedEntryId: { in: rows.map(({ id }) => id) } },
      select: { reversedEntryId: true, amount: true },
    });
    const back = new Map<string, number>();
    for (const { reversedEntryId, amount } of reversals)
      back.set(reversedEntryId!, (back.get(reversedEntryId!) ?? 0) + amount);
    return rows.flatMap((row) => {
      const amount = row.amount + (back.get(row.id) ?? 0);
      return Math.sign(amount) === Math.sign(row.amount) ? [{ ...row, amount }] : [];
    });
  }

  /** Facts for `notifications` and `finance`, in the same transaction. */
  private async announce(
    tx: Tx,
    userId: string,
    operationId: string,
    { credited, debtChange }: { credited: number; debtChange: number },
  ): Promise<void> {
    if (credited > 0)
      await this.outbox.publish(tx, 'wallet.credited', { userId, operationId, amount: credited });
    if (debtChange !== 0)
      await this.outbox.publish(tx, 'wallet.debt-changed', { userId, operationId, amount: debtChange });
  }
}

function requireLots({ lots, isTest }: CreditCommand): void {
  if (lots.length === 0) throw new Error('A credit needs at least one lot');
  for (const lot of lots) {
    if (!Number.isInteger(lot.amount) || lot.amount < 1)
      throw new Error(`A lot of ${lot.amount} coins (BR-300)`);
    if ((lot.bucket === 'BONUS') !== (lot.expiresAt !== null))
      throw new Error('Bonus coins and only bonus coins expire (BR-320, BR-321)');
    if (lot.bucket === 'TEST' && !isTest) throw new Error('TEST coins belong to a test credit (BR-801)');
  }
}

const resultOf = ({ operationId, netAmount, balanceAfter }: StoredOperation): OperationResult => ({
  operationId,
  netAmount,
  balanceAfter,
  replayed: true,
});

const byId = (lots: readonly LotRow[]): Map<string, LotRow> => new Map(lots.map((lot) => [lot.id, lot]));

/** The lot that coins come back into: the same bucket and value; bonus coins live at least seven more days. */
function returnedLot(lot: LotRow, now: Date): ReturnedCoins['lot'] {
  const floor = addMs(now, RETURNED_BONUS_MS);
  return {
    bucket: lot.bucket,
    source: lot.source,
    unitValueMicros: lot.unitValueMicros,
    unitCurrency: lot.unitCurrency,
    usdUnitValueMicros: lot.usdUnitValueMicros,
    expiresAt: lot.bucket === 'BONUS' ? (lot.expiresAt! > floor ? lot.expiresAt : floor) : null,
    isTest: lot.isTest,
    paymentId: lot.paymentId,
    originLotId: lot.originLotId ?? lot.id,
  };
}
