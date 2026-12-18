import { routes, type CoinBucket, type UnlockResult } from '@platform/contracts';
import type { Payment, User } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import type { TestApp, TestClient } from '../../../test/harness';
import { contentHash } from '../../kernel/util/canonical-json';
import { DAY, addMs } from '../../kernel/util/time';
import type { Tx } from '../../prisma/prisma.service';
import type { TestEpisode } from '../access/titles.fixture-spec';
import { WalletService } from './wallet.service';
import type { OperationResult } from './wallet.types';

/** Coins as billing and the rewards leave them, and the checks that every wallet still adds up. */

type Person = Pick<User, 'id'>;

export interface Grant {
  bucket: Exclude<CoinBucket, 'TEST'>;
  amount: number;
  /** BONUS only. Default: in 30 days. */
  expiresAt?: Date;
  /** The moment of the credit, for the order of BR-310. Default: now. */
  createdAt?: Date;
}

export const inTx = <T>(app: TestApp, fn: (tx: Tx) => Promise<T>): Promise<T> =>
  app.asSystem(() => app.prisma.inTransaction(fn));

/** A captured and verified coin pack. */
export function pay(app: TestApp, user: Person, coins: number): Promise<Payment> {
  const now = app.clock.now();
  return app.prisma.payment.create({
    data: {
      userId: user.id,
      provider: 'GATEWAY',
      providerKey: 'bank',
      kind: 'COIN_PACK',
      providerTransactionId: randomUUID(),
      status: 'COMPLETED',
      environment: 'PRODUCTION',
      authorizedAt: now,
      capturedAt: now,
      verifiedAt: now,
      grossMinor: coins * 100,
      netMinor: coins * 97,
      currency: 'KGS',
      coinsCredited: coins,
      purchasedAt: now,
      createdAt: now,
    },
  });
}

/** One credit per grant, each at its own moment. Purchased coins come with a payment of their own. */
export async function fund(app: TestApp, user: Person, ...grants: Grant[]): Promise<OperationResult[]> {
  const now = app.clock.now();
  const results: OperationResult[] = [];
  for (const grant of grants) {
    app.clock.set(grant.createdAt ?? now);
    try {
      results.push(await credit(app, user, grant));
    } finally {
      app.clock.set(now);
    }
  }
  return results;
}

async function credit(
  app: TestApp,
  user: Person,
  grant: Grant,
): Promise<OperationResult & { paymentId?: string }> {
  const { bucket, amount } = grant;
  const wallet = app.get(WalletService);
  if (bucket === 'BONUS') {
    const key = `daily:${randomUUID()}`;
    return inTx(app, (tx) =>
      wallet.credit(tx, {
        userId: user.id,
        operationType: 'DAILY_CLAIM',
        idempotencyKey: key,
        requestHash: contentHash({ key }),
        lots: [
          {
            bucket,
            source: 'DAILY',
            amount,
            expiresAt: grant.expiresAt ?? addMs(app.clock.now(), 30 * DAY),
          },
        ],
        verification: 'NOT_REQUIRED',
        sourceRef: null,
        actor: { type: 'SYSTEM', id: null },
        isTest: false,
      }),
    );
  }
  const payment = await pay(app, user, amount);
  const result = await inTx(app, (tx) =>
    wallet.credit(tx, {
      userId: user.id,
      operationType: 'PURCHASE_CREDIT',
      idempotencyKey: `payment:${payment.id}`,
      requestHash: contentHash({ paymentId: payment.id }),
      lots: [
        {
          bucket,
          source: 'PURCHASE',
          amount,
          expiresAt: null,
          unitValue: { micros: 1_000_000n, currency: 'KGS', usdMicros: 11_500n },
        },
      ],
      verification: 'VERIFIED',
      sourceRef: `payment:${payment.id}`,
      paymentId: payment.id,
      actor: { type: 'SYSTEM', id: null },
      isTest: false,
    }),
  );
  return { ...result, paymentId: payment.id };
}

export const lotsOf = (app: TestApp, user: Person) =>
  app.prisma.coinLot.findMany({ where: { userId: user.id }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });

export const rowsOf = (app: TestApp, user: Person) =>
  app.prisma.coinTransaction.findMany({ where: { userId: user.id }, orderBy: { seq: 'asc' } });

export const walletOf = (app: TestApp, user: Person) =>
  app.prisma.coinWallet.findUniqueOrThrow({ where: { userId: user.id } });

export const unlock = (
  client: TestClient,
  episode: Pick<TestEpisode, 'id'>,
  expectedPrice: number,
  idempotencyKey?: string,
): Promise<UnlockResult> =>
  client.call(routes.wallet.unlockEpisode, {
    params: { episodeId: episode.id },
    body: { expectedPrice },
    ...(idempotencyKey ? { idempotencyKey } : {}),
  });

/**
 * Wallets whose ledger does not explain them: per bucket, the sum of the ledger rows = the cached balance = what the
 * lots hold; per lot, what is left = the sum of its rows; the debt = the sum of the debt journal.
 */
export async function unexplainedWallets(app: TestApp): Promise<string[]> {
  const rows = await app.prisma.$queryRaw<{ userId: string }[]>`
    SELECT w.user_id AS "userId" FROM coin_wallets w
     CROSS JOIN LATERAL (
       SELECT coalesce(sum(amount) FILTER (WHERE bucket = 'PURCHASED'), 0) AS p,
              coalesce(sum(amount) FILTER (WHERE bucket = 'BONUS'), 0) AS b,
              coalesce(sum(amount) FILTER (WHERE bucket = 'TEST'), 0) AS t
         FROM coin_transactions r WHERE r.wallet_id = w.id) AS ledger
     CROSS JOIN LATERAL (
       SELECT coalesce(sum(remaining) FILTER (WHERE bucket = 'PURCHASED'), 0) AS p,
              coalesce(sum(remaining) FILTER (WHERE bucket = 'BONUS'), 0) AS b,
              coalesce(sum(remaining) FILTER (WHERE bucket = 'TEST'), 0) AS t
         FROM coin_lots l WHERE l.wallet_id = w.id) AS lots
     WHERE (w.purchased_balance, w.bonus_balance, w.test_balance) IS DISTINCT FROM (ledger.p, ledger.b, ledger.t)
        OR (w.purchased_balance, w.bonus_balance, w.test_balance) IS DISTINCT FROM (lots.p, lots.b, lots.t)
        OR EXISTS (SELECT 1 FROM coin_lots l
                    WHERE l.wallet_id = w.id
                      AND l.remaining <> (SELECT coalesce(sum(amount), 0) FROM coin_transactions r WHERE r.lot_id = l.id))
        OR w.coin_debt <> (SELECT coalesce(sum(debt_after - debt_before), 0) FROM wallet_debt_ledger d
                            WHERE d.wallet_id = w.id)`;
  return rows.map(({ userId }) => userId);
}
