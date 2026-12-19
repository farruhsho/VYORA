import type { CoinOperationType } from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import { Prisma, type PrismaClient } from '@prisma/client';
import { AppError } from '../../common/errors/app-error';
import type { Tx } from '../../prisma/prisma.service';
import { Clock } from '../../kernel/clock/clock';
import { CryptoService } from '../../kernel/crypto/crypto.service';
import type { LotRow, WalletRow } from './book';

const WALLET_COLUMNS =
  Prisma.raw(`id, user_id AS "userId", purchased_balance AS "purchasedBalance", bonus_balance AS "bonusBalance",
  test_balance AS "testBalance", coin_debt AS "coinDebt", last_seq AS "lastSeq", status::text AS status`);

const LOT_COLUMNS =
  Prisma.raw(`id, bucket::text AS bucket, source::text AS source, original_amount AS "originalAmount", remaining,
  unit_value_micros AS "unitValueMicros", unit_currency AS "unitCurrency", usd_unit_value_micros AS "usdUnitValueMicros",
  expires_at AS "expiresAt", is_test AS "isTest", payment_id AS "paymentId", origin_lot_id AS "originLotId",
  created_at AS "createdAt"`);

/** Rows of the wallet tables, read the way a movement needs them. Only the wallet module uses it. */
@Injectable()
export class WalletStore {
  constructor(
    private readonly clock: Clock,
    private readonly crypto: CryptoService,
  ) {}

  /**
   * The row lock that serializes every coin movement of one person (BR-357), creating the wallet on first use. The
   * caller reads the clock after this, so that the moment belongs to the holder of the lock.
   */
  async lock(tx: Tx, userId: string): Promise<WalletRow> {
    const now = this.clock.now();
    await tx.$executeRaw`
      INSERT INTO coin_wallets (id, user_id, created_at, updated_at)
      VALUES (${this.crypto.newId()}::uuid, ${userId}::uuid, ${now}, ${now})
      ON CONFLICT (user_id) DO NOTHING`;
    const [wallet] = await tx.$queryRaw<WalletRow[]>`
      SELECT ${WALLET_COLUMNS} FROM coin_wallets WHERE user_id = ${userId}::uuid FOR UPDATE`;
    return wallet!;
  }

  /**
   * The same row lock for another module's movement that must not cross a coin movement of this person, without
   * creating a wallet: a person without one has no coins to move. True when the person has a wallet.
   */
  async lockIfExists(tx: Tx, userId: string): Promise<boolean> {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM coin_wallets WHERE user_id = ${userId}::uuid FOR UPDATE`;
    return rows.length > 0;
  }

  /** Without a lock, and without creating it. */
  async find(db: Tx | PrismaClient, userId: string): Promise<WalletRow | null> {
    const [wallet] = await db.$queryRaw<WalletRow[]>`
      SELECT ${WALLET_COLUMNS} FROM coin_wallets WHERE user_id = ${userId}::uuid`;
    return wallet ?? null;
  }

  /**
   * The stored answer of an operation with this key, read after the wallet lock: a duplicate that arrived at the same
   * moment has waited for the first one. Another request under the same key is a conflict (BR-354).
   */
  async replay<T extends Prisma.JsonObject>(
    tx: Tx,
    userId: string,
    operationType: CoinOperationType,
    idempotencyKey: string,
    requestHash: string,
  ): Promise<T | null> {
    const operation = await tx.coinOperation.findUnique({
      where: { userId_operationType_idempotencyKey: { userId, operationType, idempotencyKey } },
      select: { requestHash: true, response: true },
    });
    if (!operation) return null;
    if (operation.requestHash !== requestHash) throw new AppError('IDEMPOTENCY_CONFLICT');
    return operation.response as T;
  }

  /** Lots that still hold coins, locked in the order of BR-310. Expired ones too: the caller decides. */
  lots(tx: Tx, walletId: string): Promise<LotRow[]> {
    return tx.$queryRaw<LotRow[]>`
      SELECT ${LOT_COLUMNS} FROM coin_lots WHERE wallet_id = ${walletId}::uuid AND remaining > 0
       ORDER BY CASE bucket WHEN 'TEST' THEN 0 WHEN 'BONUS' THEN 1 ELSE 2 END, expires_at NULLS LAST, created_at, id
       FOR UPDATE`;
  }

  /** Lots by id, locked. Also empty ones, for a correction or a refund into the same lot. */
  lotsById(tx: Tx, ids: readonly string[]): Promise<LotRow[]> {
    if (ids.length === 0) return Promise.resolve([]);
    return tx.$queryRaw<LotRow[]>`
      SELECT ${LOT_COLUMNS} FROM coin_lots WHERE id = ANY (${[...ids]}::uuid[]) ORDER BY id FOR UPDATE`;
  }
}
