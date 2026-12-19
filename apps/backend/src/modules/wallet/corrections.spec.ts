import { routes } from '@platform/contracts';
import { Module } from '@nestjs/common';
import type { Payment, User } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { TestApp, type SignedIn } from '../../../test/harness';
import { ContextService } from '../../kernel/context/request-context';
import { MetricsService } from '../../kernel/metrics/metrics.service';
import { contentHash } from '../../kernel/util/canonical-json';
import { DAY, HOUR, MINUTE, addMs, iso } from '../../kernel/util/time';
import { EPISODE_MS, makeTitle, type TestEpisode } from '../access/titles.fixture-spec';
import { CatalogService } from '../catalog/catalog.service';
import { WalletData } from './wallet.ports';
import { fund, inTx, lotsOf, rowsOf, unexplainedWallets, unlock, walletOf } from './wallet.fixture-spec';
import { WalletReconciler } from './wallet.jobs';
import { WalletModule } from './wallet.module';
import { WalletService } from './wallet.service';
import { WalletStore } from './wallet.store';
import { REWARDED_UNLOCK_LIST, type RewardedUnlockCover, type RewardedUnlockListPort } from './wallet.types';

const { wallet: api, playback } = routes;

let app: TestApp;
const covers = new Map<string, RewardedUnlockCover[]>();

/** Stands in for `ads`, which owns the rewarded unlocks. */
@Module({
  providers: [
    {
      provide: REWARDED_UNLOCK_LIST,
      useValue: {
        liveCovers: (userId: string) => Promise.resolve(covers.get(userId) ?? []),
      } satisfies RewardedUnlockListPort,
    },
  ],
})
class RewardedCoversModule {}

beforeAll(async () => {
  app = await TestApp.start({ imports: [WalletModule, RewardedCoversModule] });
});
afterAll(() => app.close());

const wallet = () => app.get(WalletService);

/** One locked episode at this price. */
async function lockedAt(price: number): Promise<TestEpisode> {
  const title = await makeTitle(app, {
    episodes: 3,
    series: { freeEpisodeCount: 2, coinPriceDefault: price },
  });
  return title.episodes[2]!;
}

function refundOf(payment: Payment, coins: number) {
  return app.prisma.refund.create({
    data: {
      paymentId: payment.id,
      provider: payment.provider,
      providerKey: payment.providerKey,
      kind: 'REFUND',
      initiator: 'PSP',
      amountMinor: payment.grossMinor,
      coinsClawedBack: coins,
      currency: payment.currency,
      occurredAt: app.clock.now(),
      createdAt: app.clock.now(),
      refundReference: randomUUID(),
    },
  });
}

/** The refund of the whole first purchase P1 of 550 coins, as billing asks for it (BR-701). */
async function refundFirstPurchase(person: SignedIn) {
  const [p1] = await lotsOf(app, person.user);
  const payment = await app.prisma.payment.findUniqueOrThrow({ where: { id: p1!.paymentId! } });
  const refund = await refundOf(payment, 550);
  const key = `clawback:${refund.id}`;
  const claw = () =>
    inTx(app, (tx) =>
      wallet().clawback(tx, {
        userId: person.user.id,
        paymentId: payment.id,
        refundId: refund.id,
        kind: 'REFUND_CLAWBACK',
        coins: 550,
        idempotencyKey: key,
        requestHash: contentHash({ refundId: refund.id }),
        actor: { type: 'SYSTEM', id: null },
        isTest: false,
      }),
    );
  return { p1: p1!, payment, refund, claw };
}

/** P1: 550 coins bought, 450 of them spent; then 30 bonus coins (TV-14, TV-15). */
async function spentMostOfP1(): Promise<SignedIn> {
  const person = await app.make.signedIn();
  await fund(app, person.user, { bucket: 'PURCHASED', amount: 550, createdAt: addMs(app.clock.now(), -DAY) });
  await unlock(person.client, await lockedAt(450), 450);
  await fund(app, person.user, { bucket: 'BONUS', amount: 30, expiresAt: addMs(app.clock.now(), 3 * DAY) });
  return person;
}

const debtRows = (user: User) =>
  app.prisma.walletDebtEntry.findMany({ where: { userId: user.id }, orderBy: { createdAt: 'asc' } });

const spendsOf = async (person: SignedIn) =>
  (await rowsOf(app, person.user)).filter(({ type }) => type === 'SPEND_UNLOCK');

const removalRefunds = (userId: string) =>
  app.prisma.coinOperation.count({ where: { userId, operationType: 'CONTENT_REMOVAL_REFUND' } });

/** An approved LEDGER_REVERSAL of one ledger row of this person, executed by an owner (BR-359, BR-853). */
async function reverseRow(person: SignedIn, entryId: string) {
  const owner = await app.make.staff('owner');
  const approvalId = await inTx(app, async (tx) => {
    const createdAt = app.clock.now();
    const { id } = await tx.approval.create({
      data: {
        action: 'LEDGER_REVERSAL',
        payload: { entryId },
        payloadHash: contentHash({ entryId }),
        requiredPermission: 'finance.approval.decide',
        targetUserId: person.user.id,
        requestedById: owner.user.id,
        requestReason: 'Written by a test',
        createdAt,
        expiresAt: addMs(createdAt, 72 * HOUR),
      },
    });
    await tx.approval.update({
      where: { id },
      data: { status: 'APPROVED', decidedById: owner.user.id, decidedAt: createdAt, isOwnerDecision: true },
    });
    return id;
  });
  const reason = { reasonCode: 'TEST' as const, reasonText: 'The unlock was charged twice' };
  return app.asPerson(owner, () =>
    app.prisma.inTransaction((tx) =>
      wallet().reverseEntry(tx, { entryId, approvalId, reason, actor: app.get(ContextService).user() }),
    ),
  );
}

const removeEpisode = async (episode: TestEpisode) => {
  await inTx(app, (tx) => app.get(CatalogService).transitionEpisode(tx, episode.id, 'REMOVED'));
  return app.jobs.drain();
};

describe('clawback after a refund (BR-701, BR-710)', () => {
  it('takes the refunded lot, then bonus, then other purchases; no debt (TV-14)', async () => {
    const person = await spentMostOfP1();
    await fund(app, person.user, { bucket: 'PURCHASED', amount: 1150 });
    const { p1, claw } = await refundFirstPurchase(person);
    const lots = await lotsOf(app, person.user);
    const bonus = lots.find(({ bucket }) => bucket === 'BONUS')!;
    const p2 = lots.find(({ bucket, id }) => bucket === 'PURCHASED' && id !== p1.id)!;

    const result = await claw();

    expect(result).toMatchObject({ recovered: 550, debtCreated: 0, netAmount: -550, balanceAfter: 730 });
    const clawed = (await rowsOf(app, person.user)).filter(({ type }) => type === 'REFUND_CLAWBACK');
    expect(clawed.map(({ lotId, amount }) => [lotId, amount])).toEqual([
      [p1.id, -100],
      [bonus.id, -30],
      [p2.id, -420],
    ]);
    expect((await lotsOf(app, person.user)).find(({ id }) => id === p2.id)!.remaining).toBe(730);
    expect(await walletOf(app, person.user)).toMatchObject({
      purchasedBalance: 730,
      bonusBalance: 0,
      coinDebt: 0,
    });

    // The same refund again is answered with the first result.
    const before = await rowsOf(app, person.user);
    expect(await claw()).toMatchObject({ replayed: true, recovered: 550, debtCreated: 0 });
    expect(await rowsOf(app, person.user)).toHaveLength(before.length);
  });

  it('turns what no lot covers into coin debt (TV-15)', async () => {
    const person = await spentMostOfP1();
    const { refund, claw } = await refundFirstPurchase(person);

    expect(await claw()).toMatchObject({ recovered: 130, debtCreated: 420, balanceAfter: 0 });
    expect(await walletOf(app, person.user)).toMatchObject({
      purchasedBalance: 0,
      bonusBalance: 0,
      coinDebt: 420,
    });
    expect(await debtRows(person.user)).toEqual([
      expect.objectContaining({
        type: 'DEBT_CREATED',
        amount: 420,
        debtBefore: 0,
        debtAfter: 420,
        refundId: refund.id,
      }),
    ]);
    expect(await person.client.call(api.getWallet)).toMatchObject({ balance: 0, debt: 420 });
    const [entry] = (await person.client.call(api.listLedger, { query: { type: 'PURCHASED' } })).items;
    expect(entry).toMatchObject({ type: 'REFUND_CLAWBACK', amount: -130, debtChange: 420 });
  });

  it('repays the debt with the next coins that arrive (TV-16)', async () => {
    const person = await spentMostOfP1();
    await (await refundFirstPurchase(person)).claw();

    const [credit] = await fund(app, person.user, { bucket: 'BONUS', amount: 10 });

    expect(credit).toMatchObject({ netAmount: 0, balanceAfter: 0 });
    const rows = await rowsOf(app, person.user);
    expect(rows.slice(-2).map(({ type, amount, balanceAfter }) => [type, amount, balanceAfter])).toEqual([
      ['BONUS_CREDIT', 10, 10],
      ['DEBT_REPAYMENT', -10, 0],
    ]);
    expect(await walletOf(app, person.user)).toMatchObject({ bonusBalance: 0, coinDebt: 410 });
    expect((await debtRows(person.user)).at(-1)).toMatchObject({
      type: 'DEBT_REPAID',
      amount: 10,
      debtAfter: 410,
    });
    const [repayment] = (await person.client.call(api.listLedger, { query: { type: 'PURCHASED' } })).items;
    expect(repayment).toMatchObject({ type: 'DEBT_REPAYMENT', amount: -10, debtChange: -10 });
  });

  it('cancels the debt and gives the coins back when the refund is reversed (TV-17)', async () => {
    const person = await spentMostOfP1();
    const { p1, refund, claw } = await refundFirstPurchase(person);
    const clawback = await claw();
    const reverse = () =>
      inTx(app, (tx) =>
        wallet().reverseClawback(tx, {
          clawbackOperationId: clawback.operationId,
          idempotencyKey: `clawback-reversal:${clawback.operationId}`,
        }),
      );

    expect(await reverse()).toMatchObject({ netAmount: 130, balanceAfter: 130, replayed: false });

    expect(await walletOf(app, person.user)).toMatchObject({
      purchasedBalance: 100,
      bonusBalance: 30,
      coinDebt: 0,
    });
    expect((await debtRows(person.user)).at(-1)).toMatchObject({
      type: 'DEBT_CANCELLED',
      amount: 420,
      debtAfter: 0,
    });
    const back = (await lotsOf(app, person.user)).filter(({ originLotId }) => originLotId !== null);
    const purchased = back.find(({ bucket }) => bucket === 'PURCHASED')!;
    expect(purchased).toMatchObject({
      remaining: 100,
      unitValueMicros: p1.unitValueMicros,
      unitCurrency: p1.unitCurrency,
      paymentId: p1.paymentId,
      originLotId: p1.id,
    });
    const bonus = back.find(({ bucket }) => bucket === 'BONUS')!;
    expect(bonus.remaining).toBe(30);
    expect(bonus.expiresAt!.getTime()).toBeGreaterThanOrEqual(addMs(app.clock.now(), 7 * DAY).getTime());
    expect(await reverse()).toMatchObject({ replayed: true, netAmount: 130 });

    // The same clawback under another key gets the first answer: the cancelled debt does not come back as coins.
    const rows = await rowsOf(app, person.user);
    expect(
      await inTx(app, (tx) =>
        wallet().reverseClawback(tx, {
          clawbackOperationId: clawback.operationId,
          idempotencyKey: `clawback-reversal:${refund.id}`,
        }),
      ),
    ).toMatchObject({ replayed: true, netAmount: 130, balanceAfter: 130 });
    expect(await rowsOf(app, person.user)).toHaveLength(rows.length);
    expect(await walletOf(app, person.user)).toMatchObject({
      purchasedBalance: 100,
      bonusBalance: 30,
      coinDebt: 0,
    });
    expect(await unexplainedWallets(app)).toEqual([]);
  });

  it('cancels only the debt of a deleted account when the refund is reversed (BR-325, BR-712)', async () => {
    const person = await spentMostOfP1();
    const clawback = await (await refundFirstPurchase(person)).claw();
    await inTx(app, (tx) => app.get(WalletData).erase(tx, person.user.id));

    const result = await inTx(app, (tx) =>
      wallet().reverseClawback(tx, {
        clawbackOperationId: clawback.operationId,
        idempotencyKey: `clawback-reversal:${clawback.operationId}`,
      }),
    );

    expect(result).toMatchObject({ netAmount: 0, balanceAfter: 0, replayed: false });
    expect(await walletOf(app, person.user)).toMatchObject({
      status: 'CLOSED',
      purchasedBalance: 0,
      bonusBalance: 0,
      coinDebt: 0,
    });
    expect((await lotsOf(app, person.user)).filter(({ originLotId }) => originLotId !== null)).toEqual([]);
    expect((await debtRows(person.user)).at(-1)).toMatchObject({ type: 'DEBT_CANCELLED', amount: 420 });
    // Nor does a correction bring the forfeited coins back.
    const [spend] = await spendsOf(person);
    await expect(reverseRow(person, spend!.id)).rejects.toMatchObject({
      code: 'INVALID_STATE',
      details: { currentState: 'CLOSED' },
    });
    expect(await unexplainedWallets(app)).toEqual([]);
  });
});

describe('a removed episode gives the coins back (BR-260)', () => {
  async function watch(person: SignedIn, episode: TestEpisode, share: number) {
    const { playbackSessionId } = await person.client.call(playback.createPlaybackToken, {
      params: { episodeId: episode.id },
      body: {},
    });
    const positionMs = Math.round(EPISODE_MS * share);
    app.clock.advance(positionMs);
    await person.client.call(playback.reportProgress, {
      body: {
        events: [
          {
            episodeId: episode.id,
            playbackSessionId,
            positionMs,
            watchedMs: positionMs,
            clientTs: iso(app.clock.now()),
          },
        ],
      },
    });
  }

  it('refunds who saw less than 90 %, into the buckets the coins came from (TV-33)', async () => {
    const [u, v] = [await app.make.signedIn(), await app.make.signedIn()];
    await fund(app, u.user, { bucket: 'BONUS', amount: 30 }, { bucket: 'PURCHASED', amount: 100 });
    await fund(app, v.user, { bucket: 'PURCHASED', amount: 50 });
    const episode = await lockedAt(50);
    await unlock(u.client, episode, 50);
    await unlock(v.client, episode, 50);
    await watch(u, episode, 0.4);
    await watch(v, episode, 0.95);

    await inTx(app, (tx) => app.get(CatalogService).transitionEpisode(tx, episode.id, 'REMOVED'));
    await app.jobs.drain();

    const refunded = (await rowsOf(app, u.user)).filter(({ type }) => type === 'CONTENT_REMOVAL_REFUND');
    expect(refunded.map(({ bucket, amount, source }) => [bucket, amount, source])).toEqual([
      ['BONUS', 30, 'CONTENT_REMOVAL'],
      ['PURCHASED', 20, 'CONTENT_REMOVAL'],
    ]);
    const bonus = (await lotsOf(app, u.user)).find(({ id }) => id === refunded[0]!.lotId)!;
    expect(bonus.expiresAt!.getTime()).toBeGreaterThanOrEqual(addMs(app.clock.now(), 7 * DAY).getTime());
    expect(await walletOf(app, u.user)).toMatchObject({ purchasedBalance: 100, bonusBalance: 30 });
    expect(
      await app.prisma.coinOperation.count({
        where: { userId: v.user.id, operationType: 'CONTENT_REMOVAL_REFUND' },
      }),
    ).toBe(0);
    expect(await walletOf(app, v.user)).toMatchObject({ purchasedBalance: 0 });

    // The job again finds nothing to do.
    expect(await app.asSystem(() => wallet().refundRemovedEpisode(episode.id, null, 100))).toMatchObject({
      done: true,
      refunded: 0,
    });
    expect(await unexplainedWallets(app)).toEqual([]);
  });

  it('refunds who stopped when the credits began, before 90 % of the episode', async () => {
    const person = await app.make.signedIn();
    await fund(app, person.user, { bucket: 'PURCHASED', amount: 50 });
    const title = await makeTitle(app, {
      episodes: 3,
      series: { freeEpisodeCount: 2, coinPriceDefault: 50 },
      overrides: { 3: { creditsStartMs: Math.round(EPISODE_MS * 0.85) } },
    });
    const episode = title.episodes[2]!;
    await unlock(person.client, episode, 50);
    await watch(person, episode, 0.88);
    expect(
      await app.prisma.watchProgress.findFirstOrThrow({
        where: { userId: person.user.id, episodeId: episode.id },
      }),
    ).toMatchObject({ completed: true });

    await removeEpisode(episode);

    const refunded = (await rowsOf(app, person.user)).filter(({ type }) => type === 'CONTENT_REMOVAL_REFUND');
    expect(refunded.map(({ bucket, amount }) => [bucket, amount])).toEqual([['PURCHASED', 50]]);
    expect(await walletOf(app, person.user)).toMatchObject({ purchasedBalance: 50 });
  });

  it('gives back only what an approved correction has not given back already (BR-359)', async () => {
    const [u, v] = [await app.make.signedIn(), await app.make.signedIn()];
    for (const person of [u, v])
      await fund(app, person.user, { bucket: 'BONUS', amount: 30 }, { bucket: 'PURCHASED', amount: 100 });
    const episode = await lockedAt(50);
    await unlock(u.client, episode, 50);
    await unlock(v.client, episode, 50);
    // U got the bonus part back, V everything.
    await reverseRow(u, (await spendsOf(u))[0]!.id);
    for (const { id } of await spendsOf(v)) await reverseRow(v, id);

    await removeEpisode(episode);

    const refunded = (await rowsOf(app, u.user)).filter(({ type }) => type === 'CONTENT_REMOVAL_REFUND');
    expect(refunded.map(({ bucket, amount }) => [bucket, amount])).toEqual([['PURCHASED', 20]]);
    expect(await walletOf(app, u.user)).toMatchObject({ purchasedBalance: 100, bonusBalance: 30 });
    expect(await removalRefunds(v.user.id)).toBe(0);
    expect(await walletOf(app, v.user)).toMatchObject({ purchasedBalance: 100, bonusBalance: 30 });
    expect(await unexplainedWallets(app)).toEqual([]);
  });

  it('refunds everybody else when one refund fails, and still owes that one', async () => {
    const people = [await app.make.signedIn(), await app.make.signedIn()];
    const episode = await lockedAt(30);
    for (const person of people) {
      await fund(app, person.user, { bucket: 'PURCHASED', amount: 30 });
      await unlock(person.client, episode, 30);
    }
    // The job takes the unlocks in the order of their ids: the first one cannot be written.
    const [first, second] = await app.prisma.episodeUnlock.findMany({
      where: { episodeId: episode.id },
      orderBy: { id: 'asc' },
    });
    const store = app.get(WalletStore);
    const lock = store.lock.bind(store);
    const broken = jest
      .spyOn(store, 'lock')
      .mockImplementation((tx, userId) =>
        userId === first!.userId
          ? Promise.reject(new Error('This wallet cannot be written'))
          : lock(tx, userId),
      );
    const alert = jest.spyOn(app.get(MetricsService), 'alert');
    try {
      const { failed } = await removeEpisode(episode);

      expect(failed.filter(({ queue }) => queue === 'wallet.removal-refund')).not.toHaveLength(0);
      expect(await removalRefunds(second!.userId)).toBe(1);
      expect(await removalRefunds(first!.userId)).toBe(0);
      expect(alert).toHaveBeenCalledWith('wallet.removal-refund-failed', {
        episodeId: episode.id,
        unlockId: first!.id,
      });
    } finally {
      broken.mockRestore();
      alert.mockRestore();
    }

    expect(await app.asSystem(() => wallet().refundRemovedEpisode(episode.id, null, 100))).toMatchObject({
      refunded: 1,
      failed: 0,
    });
    expect(await removalRefunds(first!.userId)).toBe(1);
    expect(await unexplainedWallets(app)).toEqual([]);
  });
});

describe('corrections', () => {
  it('reverses one ledger row with an approved LEDGER_REVERSAL (BR-359)', async () => {
    const person = await app.make.signedIn();
    await fund(app, person.user, { bucket: 'PURCHASED', amount: 100 });
    await unlock(person.client, await lockedAt(40), 40);
    const [spend] = await spendsOf(person);

    const result = await reverseRow(person, spend!.id);

    expect(result).toMatchObject({ netAmount: 40, balanceAfter: 100 });
    const reversal = (await rowsOf(app, person.user)).at(-1)!;
    expect(reversal).toMatchObject({
      type: 'REVERSAL',
      amount: 40,
      reversedEntryId: spend!.id,
      lotId: spend!.lotId,
    });
    expect(
      await app.prisma.auditLog.count({ where: { action: 'wallet.entry.reverse', entityId: spend!.id } }),
    ).toBe(1);

    // The correction stands in the tab of the row it reverses (V12).
    const spent = await person.client.call(api.listLedger, { query: { type: 'SPENT' } });
    expect(spent.items.map(({ type, amount }) => [type, amount])).toEqual([
      ['REVERSAL', 40],
      ['SPEND_UNLOCK', -40],
    ]);
    const purchased = await person.client.call(api.listLedger, { query: { type: 'PURCHASED' } });
    expect(purchased.items.map(({ type }) => type)).toEqual(['PURCHASE_CREDIT']);
    const all = await person.client.call(api.listLedger, { query: {} });
    expect(all.items.map(({ type }) => type)).toEqual(['REVERSAL', 'SPEND_UNLOCK', 'PURCHASE_CREDIT']);
  });

  it('does not give back a spend that the removal refund gave back (BR-260, BR-359)', async () => {
    const person = await app.make.signedIn();
    await fund(app, person.user, { bucket: 'PURCHASED', amount: 100 });
    const episode = await lockedAt(50);
    await unlock(person.client, episode, 50);
    await removeEpisode(episode);
    expect(await walletOf(app, person.user)).toMatchObject({ purchasedBalance: 100 });
    const [spend] = await spendsOf(person);

    await expect(reverseRow(person, spend!.id)).rejects.toMatchObject({
      code: 'INVALID_STATE',
      details: { currentState: 'ALREADY_COMPENSATED' },
    });

    expect(await walletOf(app, person.user)).toMatchObject({ purchasedBalance: 100 });
    expect(await removalRefunds(person.user.id)).toBe(1);
    expect((await rowsOf(app, person.user)).some(({ type }) => type === 'REVERSAL')).toBe(false);
    expect(await unexplainedWallets(app)).toEqual([]);
  });

  it('does not give back a clawback that the refund reversal gave back (BR-712, BR-359)', async () => {
    const person = await spentMostOfP1();
    const clawback = await (await refundFirstPurchase(person)).claw();
    await inTx(app, (tx) =>
      wallet().reverseClawback(tx, {
        clawbackOperationId: clawback.operationId,
        idempotencyKey: `clawback-reversal:${clawback.operationId}`,
      }),
    );
    const restored = { purchasedBalance: 100, bonusBalance: 30, coinDebt: 0 };
    expect(await walletOf(app, person.user)).toMatchObject(restored);
    const clawed = (await rowsOf(app, person.user)).filter(({ type }) => type === 'REFUND_CLAWBACK');
    expect(clawed).toHaveLength(2);

    for (const { id } of clawed) {
      await expect(reverseRow(person, id)).rejects.toMatchObject({
        code: 'INVALID_STATE',
        details: { currentState: 'ALREADY_COMPENSATED' },
      });
    }

    expect(await walletOf(app, person.user)).toMatchObject(restored);
    expect(await unexplainedWallets(app)).toEqual([]);
  });

  it('owes the debt again when a repayment is reversed (BR-703, BR-710)', async () => {
    const person = await spentMostOfP1();
    await (await refundFirstPurchase(person)).claw();
    await fund(app, person.user, { bucket: 'BONUS', amount: 10 });
    const repayment = (await rowsOf(app, person.user)).at(-1)!;
    expect(repayment).toMatchObject({ type: 'DEBT_REPAYMENT', amount: -10 });
    expect(await walletOf(app, person.user)).toMatchObject({ bonusBalance: 0, coinDebt: 410 });

    const result = await reverseRow(person, repayment.id);

    expect(result).toMatchObject({ netAmount: 10, balanceAfter: 10 });
    expect(await walletOf(app, person.user)).toMatchObject({ bonusBalance: 10, coinDebt: 420 });
    expect(await debtRows(person.user)).toContainEqual(
      expect.objectContaining({
        type: 'DEBT_CREATED',
        amount: 10,
        debtBefore: 410,
        debtAfter: 420,
        causeRef: `entry:${repayment.id}`,
        operationId: result.operationId,
      }),
    );
    const [entry] = (await person.client.call(api.listLedger, { query: { type: 'PURCHASED' } })).items;
    expect(entry).toMatchObject({ type: 'REVERSAL', amount: 10, debtChange: 10 });
    expect(await unexplainedWallets(app)).toEqual([]);
  });

  it('puts coins of an expired bonus lot back into a lot of their own (BR-322, BR-359)', async () => {
    const person = await app.make.signedIn();
    const expiry = addMs(app.clock.now(), MINUTE);
    await fund(app, person.user, { bucket: 'BONUS', amount: 80, expiresAt: expiry });
    await unlock(person.client, await lockedAt(40), 40);
    const [spend] = await spendsOf(person);
    app.clock.set(expiry);
    await app.jobs.runCron('wallet.expire-lots');
    expect((await rowsOf(app, person.user)).at(-1)).toMatchObject({ type: 'EXPIRY', amount: -40 });

    expect(await reverseRow(person, spend!.id)).toMatchObject({ netAmount: 40, balanceAfter: 40 });

    const reversal = (await rowsOf(app, person.user)).at(-1)!;
    expect(reversal).toMatchObject({ type: 'REVERSAL', amount: 40, reversedEntryId: spend!.id });
    const lots = await lotsOf(app, person.user);
    expect(lots.find(({ id }) => id === spend!.lotId)).toMatchObject({ remaining: 0 });
    const back = lots.find(({ id }) => id === reversal.lotId)!;
    expect(back).toMatchObject({ bucket: 'BONUS', remaining: 40, originLotId: spend!.lotId });
    expect(back.expiresAt!.getTime()).toBeGreaterThanOrEqual(addMs(app.clock.now(), 7 * DAY).getTime());
    expect(await person.client.call(api.getWallet)).toMatchObject({ balance: 40, bonus: 40 });
    await app.jobs.runCron('wallet.expire-lots');
    expect(await walletOf(app, person.user)).toMatchObject({ bonusBalance: 40 });
    expect(await unexplainedWallets(app)).toEqual([]);
  });

  it('forfeits every coin and closes the wallet at hard deletion (BR-325)', async () => {
    const person = await app.make.signedIn();
    await fund(app, person.user, { bucket: 'PURCHASED', amount: 70 }, { bucket: 'BONUS', amount: 5 });

    await inTx(app, (tx) => app.get(WalletData).erase(tx, person.user.id));

    expect(await walletOf(app, person.user)).toMatchObject({
      status: 'CLOSED',
      purchasedBalance: 0,
      bonusBalance: 0,
    });
    const forfeited = (await rowsOf(app, person.user)).filter(({ type }) => type === 'FORFEIT');
    expect(forfeited.map(({ amount }) => amount).sort()).toEqual([-5, -70].sort());
    await inTx(app, (tx) => app.get(WalletData).erase(tx, person.user.id));
    expect(await rowsOf(app, person.user)).toHaveLength(4);
  });

  it('pages through the history without gaps or repeats', async () => {
    const person = await spentMostOfP1();
    await (await refundFirstPurchase(person)).claw();
    await fund(app, person.user, { bucket: 'BONUS', amount: 10 });
    const all = (await person.client.call(api.listLedger, { query: { limit: 50 } })).items;
    const paged: typeof all = [];
    let cursor: string | undefined;
    do {
      const page = await person.client.call(api.listLedger, {
        query: { limit: 1, ...(cursor ? { cursor } : {}) },
      });
      paged.push(...page.items);
      cursor = page.nextCursor ?? undefined;
    } while (cursor);

    expect(paged).toEqual(all);
    expect(all.map(({ type, amount }) => [type, amount])).toEqual([
      ['DEBT_REPAYMENT', -10],
      ['BONUS_CREDIT', 10],
      ['REFUND_CLAWBACK', -130],
      ['BONUS_CREDIT', 30],
      ['SPEND_UNLOCK', -450],
      ['PURCHASE_CREDIT', 550],
    ]);
  });

  it('lists coin unlocks and live rewarded unlocks together; a permanent unlock wins (V19)', async () => {
    const person = await app.make.signedIn();
    await fund(app, person.user, { bucket: 'PURCHASED', amount: 100 });
    const title = await makeTitle(app, { episodes: 4, series: { freeEpisodeCount: 2 } });
    const other = await makeTitle(app, { episodes: 3, series: { freeEpisodeCount: 2 } });
    const [, , third, fourth] = title.episodes;
    await unlock(person.client, third!, 40);
    const now = app.clock.now();
    const until = addMs(now, 48 * HOUR);
    covers.set(person.user.id, [
      { episodeId: fourth!.id, seriesId: title.id, unlockedAt: addMs(now, -HOUR), accessUntil: until },
      { episodeId: third!.id, seriesId: title.id, unlockedAt: addMs(now, -2 * HOUR), accessUntil: until },
      {
        episodeId: other.episodes[2]!.id,
        seriesId: other.id,
        unlockedAt: addMs(now, -DAY),
        accessUntil: now,
      },
    ]);

    const series = await person.client.call(api.listUnlockedSeries, { query: {} });
    expect(series.items.map(({ series: { id }, episodeCount }) => [id, episodeCount])).toEqual([
      [title.id, 2],
    ]);
    const episodes = await person.client.call(api.listUnlockedEpisodes, { params: { seriesId: title.id } });
    expect(
      episodes.items.map(({ episode, source, accessUntil }) => [episode.id, source, accessUntil]),
    ).toEqual([
      [third!.id, 'COINS', null],
      [fourth!.id, 'REWARDED_AD', iso(until)],
    ]);
  });

  it('counts and pages only the unlocked episodes that are still shown (V19, BR-260)', async () => {
    const person = await app.make.signedIn();
    await fund(app, person.user, { bucket: 'PURCHASED', amount: 100 });
    const title = await makeTitle(app, { episodes: 4, series: { freeEpisodeCount: 2 } });
    const other = await makeTitle(app, { episodes: 3, series: { freeEpisodeCount: 2 } });
    const [, , third, fourth] = title.episodes;
    await unlock(person.client, third!, 40);
    await unlock(person.client, fourth!, 40);
    const now = app.clock.now();
    covers.set(person.user.id, [
      {
        episodeId: other.episodes[2]!.id,
        seriesId: other.id,
        unlockedAt: now,
        accessUntil: addMs(now, 48 * HOUR),
      },
    ]);
    // The removal refund gives the coins back and leaves the unlock in place.
    await removeEpisode(third!);
    await removeEpisode(other.episodes[2]!);
    expect(await removalRefunds(person.user.id)).toBe(1);

    const series = await person.client.call(api.listUnlockedSeries, { query: {} });
    expect(series.items.map(({ series: { id }, episodeCount }) => [id, episodeCount])).toEqual([
      [title.id, 1],
    ]);
    const page = await person.client.call(api.listUnlockedEpisodes, {
      params: { seriesId: title.id },
      query: { limit: 1 },
    });
    expect(page.items.map(({ episode }) => episode.id)).toEqual([fourth!.id]);
    expect(page.nextCursor).toBeNull();
    expect(
      (await person.client.call(api.listUnlockedEpisodes, { params: { seriesId: other.id } })).items,
    ).toEqual([]);
  });

  it('finds nothing to freeze while every wallet adds up', async () => {
    expect(await app.get(WalletReconciler).run(null)).toEqual([]);
    expect(await unexplainedWallets(app)).toEqual([]);
  });

  it('raises an alert and freezes a wallet whose lots do not add up (BR-358)', async () => {
    const person = await app.make.signedIn();
    await fund(
      app,
      person.user,
      { bucket: 'PURCHASED', amount: 100, createdAt: addMs(app.clock.now(), -DAY) },
      { bucket: 'PURCHASED', amount: 50 },
    );
    await unlock(person.client, await lockedAt(40), 40);
    const [spent, full] = await lotsOf(app, person.user);
    // One coin moved by hand between two lots of one bucket: the sums still match, so the database lets it pass.
    const move = (from: string, to: string) =>
      app.prisma.$transaction([
        app.prisma.$executeRaw`UPDATE coin_lots SET remaining = remaining - 1 WHERE id = ${from}::uuid`,
        app.prisma.$executeRaw`UPDATE coin_lots SET remaining = remaining + 1 WHERE id = ${to}::uuid`,
      ]);
    await move(full!.id, spent!.id);
    const alert = jest.spyOn(app.get(MetricsService), 'alert');
    try {
      expect(await app.asSystem(() => app.get(WalletReconciler).run(null))).toEqual([person.user.id]);

      const after = await walletOf(app, person.user);
      expect(alert).toHaveBeenCalledWith('wallet.reconcile-mismatch', { walletId: after.id });
      expect(after).toMatchObject({ status: 'FROZEN', frozenReason: 'RECONCILIATION_MISMATCH' });
    } finally {
      alert.mockRestore();
      await move(spent!.id, full!.id);
    }
    expect(await unexplainedWallets(app)).toEqual([]);
  });
});
