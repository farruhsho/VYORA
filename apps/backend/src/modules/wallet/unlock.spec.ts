import { routes, type UnlockResult } from '@platform/contracts';
import type { User } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { TestApp, type SignedIn, type TestClient } from '../../../test/harness';
import { SettingsService } from '../../kernel/settings/settings.service';
import { DAY, MINUTE, addMs, iso } from '../../kernel/util/time';
import { SQLSTATE, sqlStateOf } from '../../prisma/sqlstate';
import { EPISODE_MS, makeTitle, type TestEpisode, type TestTitle } from '../access/titles.fixture-spec';
import { REGISTRATION_POLICY, type RegistrationPolicyPort } from '../auth/auth.types';
import { fund, inTx, lotsOf, rowsOf, unexplainedWallets, unlock, walletOf } from './wallet.fixture-spec';
import { WalletReconciler } from './wallet.jobs';
import { WalletModule } from './wallet.module';
import { WalletService } from './wallet.service';

const { wallet: api, playback, users } = routes;

let app: TestApp;

beforeAll(async () => {
  // The unlock route is served by `playback`, which the application module brings along.
  app = await TestApp.start({ imports: [WalletModule] });
});
afterAll(() => app.close());

/** Episodes 1 and 2 are free, every other one costs `price` coins. */
const titleAt = (price: number, episodes = 6): Promise<TestTitle> =>
  makeTitle(app, { episodes, series: { freeEpisodeCount: 2, coinPriceDefault: price } });

const lockedOf = (title: TestTitle): TestEpisode[] => title.episodes.slice(2);

const play = (client: TestClient, episode: TestEpisode) =>
  client.call(playback.createPlaybackToken, { params: { episodeId: episode.id }, body: {} });

/** Plays the episode to its end and reports it. */
async function finish(person: SignedIn, episode: TestEpisode) {
  const { playbackSessionId } = await play(person.client, episode);
  app.clock.advance(EPISODE_MS);
  const event = {
    episodeId: episode.id,
    playbackSessionId,
    positionMs: EPISODE_MS,
    watchedMs: EPISODE_MS,
    clientTs: iso(app.clock.now()),
  };
  return person.client.call(playback.reportProgress, { body: { events: [event] } });
}

const counts = async (user: User) => ({
  operations: await app.prisma.coinOperation.count({ where: { userId: user.id } }),
  rows: await app.prisma.coinTransaction.count({ where: { userId: user.id } }),
  unlocks: await app.prisma.episodeUnlock.count({ where: { userId: user.id } }),
});

/** One unlock request, answered or refused. */
async function attempt(client: TestClient, episode: TestEpisode, expectedPrice: number) {
  const { status, body } = await client.send(api.unlockEpisode, {
    params: { episodeId: episode.id },
    body: { expectedPrice },
  });
  return status === 200
    ? { status, code: null, result: body as UnlockResult }
    : { status, code: (body as { error: { code: string } }).error.code, result: null };
}

async function failure(
  client: TestClient,
  episode: TestEpisode,
  expectedPrice: number,
  idempotencyKey?: string,
) {
  return client.fail(api.unlockEpisode, {
    params: { episodeId: episode.id },
    body: { expectedPrice },
    ...(idempotencyKey ? { idempotencyKey } : {}),
  });
}

describe('[B6-16] an episode opened with coins', () => {
  it('debits the right lots in one operation and the episode plays (TV-04)', async () => {
    const person = await app.make.signedIn();
    const now = app.clock.now();
    await fund(
      app,
      person.user,
      { bucket: 'PURCHASED', amount: 100, createdAt: addMs(now, -5 * DAY) },
      { bucket: 'BONUS', amount: 20, expiresAt: addMs(now, 2 * DAY), createdAt: addMs(now, -3 * DAY) },
      { bucket: 'BONUS', amount: 30, expiresAt: addMs(now, 10 * DAY), createdAt: addMs(now, -2 * DAY) },
      { bucket: 'PURCHASED', amount: 50, createdAt: addMs(now, -DAY) },
    );
    const [p1, b1, b2, p2] = await lotsOf(app, person.user);
    const episode = lockedOf(await titleAt(60))[0]!;

    const result = await unlock(person.client, episode, 60);

    expect(result).toMatchObject({
      status: 'UNLOCKED',
      debited: 60,
      wallet: { status: 'ACTIVE', balance: 140, purchased: 140, bonus: 0, debt: 0 },
      playback: { episodeId: episode.id, accessSource: 'COIN_UNLOCK' },
    });
    const spent = (await rowsOf(app, person.user)).filter(({ type }) => type === 'SPEND_UNLOCK');
    expect(
      spent.map(({ lotId, amount, balanceBefore, balanceAfter }) => [
        lotId,
        amount,
        balanceBefore,
        balanceAfter,
      ]),
    ).toEqual([
      [b1!.id, -20, 200, 180],
      [b2!.id, -30, 180, 150],
      [p1!.id, -10, 150, 140],
    ]);
    expect(new Set(spent.map(({ operationId }) => operationId)).size).toBe(1);
    const after = new Map((await lotsOf(app, person.user)).map((lot) => [lot.id, lot.remaining]));
    expect([after.get(p1!.id), after.get(b1!.id), after.get(b2!.id), after.get(p2!.id)]).toEqual([
      90, 0, 0, 50,
    ]);
    const unlockRow = await app.prisma.episodeUnlock.findFirstOrThrow({ where: { userId: person.user.id } });
    expect(unlockRow).toMatchObject({
      source: 'COINS',
      coinsSpent: 60,
      priceSnapshot: 60,
      operationId: spent[0]!.operationId,
    });
    expect(spent.every(({ episodeUnlockId }) => episodeUnlockId === unlockRow.id)).toBe(true);

    // The episode plays, also on the next request.
    expect((await play(person.client, episode)).episodeId).toBe(episode.id);

    // The history shows the spend with the balance before and after.
    const ledger = await person.client.call(api.listLedger, { query: {} });
    expect(ledger.items[0]).toMatchObject({
      operationType: 'EPISODE_UNLOCK',
      type: 'SPEND_UNLOCK',
      amount: -60,
      balanceAfter: 140,
      parts: [
        { bucket: 'PURCHASED', amount: -10 },
        { bucket: 'BONUS', amount: -50 },
      ],
      episode: { episodeId: episode.id, number: 3 },
    });
    expect(ledger.items[1]).toMatchObject({ type: 'PURCHASE_CREDIT', amount: 50, balanceAfter: 200 });
    const spentTab = await person.client.call(api.listLedger, { query: { type: 'SPENT' } });
    expect(spentTab.items.map(({ type }) => type)).toEqual(['SPEND_UNLOCK']);

    // And the unlocked lists name the title and the episode.
    const series = await person.client.call(api.listUnlockedSeries, { query: {} });
    expect(series.items).toEqual([
      expect.objectContaining({ series: expect.objectContaining({ id: episode.seriesId }), episodeCount: 1 }),
    ]);
    const episodes = await person.client.call(api.listUnlockedEpisodes, {
      params: { seriesId: episode.seriesId },
    });
    expect(episodes.items).toEqual([
      expect.objectContaining({
        episode: expect.objectContaining({ id: episode.id }),
        source: 'COINS',
        coinsSpent: 60,
      }),
    ]);
    expect(await unexplainedWallets(app)).toEqual([]);
  });

  it('answers without a grant when the stream limit refuses, and keeps the unlock', async () => {
    const person = await app.make.signedIn();
    await fund(app, person.user, { bucket: 'PURCHASED', amount: 100 });
    const [free, , locked] = (await titleAt(40)).episodes;
    const { client: other } = await app.make.signIn(person.user);
    const running = await play(other, free!);
    await other.call(playback.sendHeartbeat, { body: { playbackSessionId: running.playbackSessionId } });

    const result = await unlock(person.client, locked!, 40);
    expect(result).toMatchObject({
      status: 'UNLOCKED',
      debited: 40,
      playback: null,
      wallet: { balance: 60 },
    });
    expect(await app.prisma.episodeUnlock.count({ where: { userId: person.user.id } })).toBe(1);
  });
});

describe('[B6-17] not enough coins', () => {
  it('answers INSUFFICIENT_COINS with the shortfall and writes nothing', async () => {
    const person = await app.make.signedIn();
    await fund(app, person.user, { bucket: 'BONUS', amount: 30 });
    const episode = lockedOf(await titleAt(60))[0]!;
    const before = await counts(person.user);

    expect(await failure(person.client, episode, 60)).toMatchObject({
      status: 402,
      code: 'INSUFFICIENT_COINS',
      details: { shortfall: 30 },
    });
    expect(await counts(person.user)).toEqual(before);
    expect(await person.client.call(api.getWallet)).toMatchObject({ balance: 30, bonus: 30 });
  });

  it('answers PRICE_CHANGED with the current price instead of a debit', async () => {
    const person = await app.make.signedIn();
    await fund(app, person.user, { bucket: 'PURCHASED', amount: 100 });
    const episode = lockedOf(await titleAt(60))[0]!;
    const before = await counts(person.user);

    expect(await failure(person.client, episode, 50)).toMatchObject({
      status: 409,
      code: 'PRICE_CHANGED',
      details: { currentPrice: 60 },
    });
    expect(await counts(person.user)).toEqual(before);
  });

  it('counts only bonus coins that have not expired yet (TV-05)', async () => {
    const [early, late] = [await app.make.signedIn(), await app.make.signedIn()];
    const expiry = addMs(app.clock.now(), MINUTE);
    for (const person of [early, late])
      await fund(app, person.user, { bucket: 'BONUS', amount: 40, expiresAt: expiry });
    const [first, second] = lockedOf(await titleAt(40));

    app.clock.set(addMs(expiry, -1));
    expect(await unlock(early.client, first!, 40)).toMatchObject({ status: 'UNLOCKED', debited: 40 });
    app.clock.set(expiry);
    expect(await failure(late.client, second!, 40)).toMatchObject({
      status: 402,
      code: 'INSUFFICIENT_COINS',
      details: { shortfall: 40 },
    });

    await app.jobs.runCron('wallet.expire-lots');
    const expired = (await rowsOf(app, late.user)).filter(({ type }) => type === 'EXPIRY');
    expect(expired.map(({ amount, source }) => [amount, source])).toEqual([[-40, 'EXPIRY']]);
    expect((await rowsOf(app, early.user)).some(({ type }) => type === 'EXPIRY')).toBe(false);
    expect(await late.client.call(api.getWallet)).toMatchObject({ balance: 0, bonus: 0, nextExpiry: null });
    expect(await unexplainedWallets(app)).toEqual([]);
  });

  it('refuses a frozen wallet with WALLET_FROZEN', async () => {
    const person = await app.make.signedIn();
    await fund(app, person.user, { bucket: 'PURCHASED', amount: 100 });
    await inTx(app, (tx) => app.get(WalletService).freeze(tx, person.user.id, 'TEST'));
    const episode = lockedOf(await titleAt(10))[0]!;

    expect(await failure(person.client, episode, 10)).toMatchObject({ status: 423, code: 'WALLET_FROZEN' });
    expect(await person.client.call(api.getWallet)).toMatchObject({ status: 'FROZEN', balance: 100 });
  });
});

describe('[B6-18] at most one debit, whatever arrives at the same moment', () => {
  it('debits once when ten requests open the same episode (TV-06)', async () => {
    const person = await app.make.signedIn();
    await fund(app, person.user, { bucket: 'PURCHASED', amount: 50 });
    const episode = lockedOf(await titleAt(50))[0]!;

    const results = await Promise.all(Array.from({ length: 10 }, () => unlock(person.client, episode, 50)));

    expect(results.filter(({ status }) => status === 'UNLOCKED').map(({ debited }) => debited)).toEqual([50]);
    expect(
      results.filter(({ status }) => status === 'ALREADY_ENTITLED').map(({ debited }) => debited),
    ).toEqual(Array(9).fill(0));
    expect(await walletOf(app, person.user)).toMatchObject({ purchasedBalance: 0 });
    expect(await counts(person.user)).toEqual({ operations: 2, rows: 2, unlocks: 1 });
  });

  it('opens only one of two episodes that the coins pay for once (TV-07)', async () => {
    const person = await app.make.signedIn();
    await fund(app, person.user, { bucket: 'PURCHASED', amount: 50 });
    const [first, second] = lockedOf(await titleAt(50));

    const results = await Promise.all(
      Array.from({ length: 10 }, (_, index) => attempt(person.client, index % 2 ? first! : second!, 50)),
    );

    const answers = results.map(({ status, code, result }) => result?.status ?? `${status} ${code}`);
    expect(answers.filter((answer) => answer === 'UNLOCKED')).toHaveLength(1);
    expect(answers.filter((answer) => answer === 'ALREADY_ENTITLED')).toHaveLength(4);
    expect(answers.filter((answer) => answer === '402 INSUFFICIENT_COINS')).toHaveLength(5);
    expect(await walletOf(app, person.user)).toMatchObject({ purchasedBalance: 0 });
    expect(await counts(person.user)).toEqual({ operations: 2, rows: 2, unlocks: 1 });
  });

  it('answers a repeated key with the first answer, and refuses it for another episode (TV-08)', async () => {
    const person = await app.make.signedIn();
    await fund(app, person.user, { bucket: 'PURCHASED', amount: 100 });
    const [first, second] = lockedOf(await titleAt(30));
    const key = randomUUID();

    const results = await Promise.all(
      Array.from({ length: 10 }, () => unlock(person.client, first!, 30, key)),
    );
    for (const result of results)
      expect(result).toMatchObject({ status: 'UNLOCKED', debited: 30, wallet: { balance: 70 } });
    const before = await counts(person.user);
    expect(await unlock(person.client, first!, 30, key)).toMatchObject({
      status: 'UNLOCKED',
      debited: 30,
      wallet: { balance: 70 },
    });
    expect(await counts(person.user)).toEqual(before);
    expect(before).toEqual({ operations: 2, rows: 2, unlocks: 1 });

    expect(await failure(person.client, second!, 30, key)).toMatchObject({
      status: 409,
      code: 'IDEMPOTENCY_CONFLICT',
    });
    expect(await counts(person.user)).toEqual(before);
  });

  it('answers a retry after the network changed with the first answer (BR-354)', async () => {
    const person = await app.make.signedIn();
    await fund(app, person.user, { bucket: 'PURCHASED', amount: 100 });
    const [episode] = lockedOf(await titleAt(30));
    const key = randomUUID();
    const send = (networkMode: 'WIFI' | 'CELLULAR') =>
      person.client.call(api.unlockEpisode, {
        params: { episodeId: episode!.id },
        body: { expectedPrice: 30, networkMode },
        idempotencyKey: key,
      });

    expect(await send('WIFI')).toMatchObject({ status: 'UNLOCKED', debited: 30, wallet: { balance: 70 } });
    const before = await counts(person.user);
    expect(await send('CELLULAR')).toMatchObject({
      status: 'UNLOCKED',
      debited: 30,
      wallet: { balance: 70 },
    });
    expect(await counts(person.user)).toEqual(before);
    // Another price under the same key is another request.
    expect(await failure(person.client, episode!, 40, key)).toMatchObject({
      status: 409,
      code: 'IDEMPOTENCY_CONFLICT',
    });
  });

  it('keeps every wallet explained by its ledger when fifty people unlock at once', async () => {
    const [a, b] = lockedOf(await titleAt(20, 4));
    const people = await Promise.all(Array.from({ length: 50 }, () => app.make.signedIn()));
    for (const [index, person] of people.entries()) {
      const bonus = index % 7;
      await fund(app, person.user, { bucket: 'PURCHASED', amount: 30 + (index % 3) * 10 });
      if (bonus > 0) await fund(app, person.user, { bucket: 'BONUS', amount: bonus });
    }
    const coinsOf = (index: number) => 30 + (index % 3) * 10 + (index % 7);

    const results = await Promise.all(
      people.flatMap((person) => [a!, b!, a!].map((episode) => attempt(person.client, episode, 20))),
    );

    expect(new Set(results.map(({ code, result }) => code ?? result!.status))).toEqual(
      new Set(['UNLOCKED', 'ALREADY_ENTITLED', 'INSUFFICIENT_COINS']),
    );
    for (const [index, person] of people.entries()) {
      const unlocked = await app.prisma.episodeUnlock.count({ where: { userId: person.user.id } });
      const wallet = await walletOf(app, person.user);
      expect(unlocked).toBe(Math.min(2, Math.floor(coinsOf(index) / 20)));
      expect(wallet.purchasedBalance + wallet.bonusBalance).toBe(coinsOf(index) - unlocked * 20);
    }
    expect(await unexplainedWallets(app)).toEqual([]);
    expect(await app.get(WalletReconciler).run(null)).toEqual([]);
  });
});

describe('auto-unlock (BR-215)', () => {
  async function watcher(coins: number) {
    const person = await app.make.signedIn();
    await app.prisma.profile.update({ where: { userId: person.user.id }, data: { autoUnlockEnabled: true } });
    await fund(app, person.user, { bucket: 'PURCHASED', amount: coins });
    return person;
  }

  it('opens the next episode when one is completed, once, at the current price', async () => {
    const person = await watcher(100);
    const [, second, third] = (await titleAt(25)).episodes;

    const result = await finish(person, second!);
    expect(result.autoUnlocks).toEqual([
      { episodeId: third!.id, seriesId: third!.seriesId, number: 3, coinsSpent: 25, balanceAfter: 75 },
    ]);
    const operation = await app.prisma.coinOperation.findFirstOrThrow({
      where: { userId: person.user.id, operationType: 'AUTO_UNLOCK' },
    });
    expect(operation.idempotencyKey).toBe(`auto:${person.user.id}:${third!.id}`);
    // A second completion of the same episode changes nothing.
    expect((await finish(person, second!)).autoUnlocks).toEqual([]);
    expect(await walletOf(app, person.user)).toMatchObject({ purchasedBalance: 75 });
  });

  it('stops silently at the daily maximum, when the coins are short and when it is off', async () => {
    const settings = app.get(SettingsService);
    const owner = await app.make.staff('owner');
    const reason = { reasonCode: 'TEST' as const, reasonText: 'One auto-unlock a day' };
    await app.asPerson(owner, () =>
      app.prisma.inTransaction((tx) => settings.set(tx, 'access.auto_unlock_daily_max', 1, reason)),
    );
    try {
      const person = await watcher(100);
      const episodes = (await titleAt(10, 6)).episodes;
      expect((await finish(person, episodes[1]!)).autoUnlocks).toHaveLength(1);
      expect((await finish(person, episodes[2]!)).autoUnlocks).toEqual([]);
      expect(await app.prisma.episodeUnlock.count({ where: { userId: person.user.id } })).toBe(1);

      const poor = await watcher(5);
      const [, second] = (await titleAt(10)).episodes;
      expect((await finish(poor, second!)).autoUnlocks).toEqual([]);

      const off = await app.make.signedIn();
      await fund(app, off.user, { bucket: 'PURCHASED', amount: 100 });
      const [, next] = (await titleAt(10)).episodes;
      expect((await finish(off, next!)).autoUnlocks).toEqual([]);
      expect(
        await app.prisma.coinOperation.count({
          where: { userId: off.user.id, operationType: 'AUTO_UNLOCK' },
        }),
      ).toBe(0);
    } finally {
      await app.asPerson(owner, () =>
        app.prisma.inTransaction((tx) => settings.set(tx, 'access.auto_unlock_daily_max', 20, reason)),
      );
    }
  });

  it('takes no coins while a major version of the terms waits for acceptance (BR-1411)', async () => {
    // A person who never accepted the terms that apply now: for them they are a pending major version.
    const registration = jest
      .spyOn(app.get<RegistrationPolicyPort>(REGISTRATION_POLICY), 'requiredDocuments')
      .mockResolvedValueOnce([]);
    const person = await watcher(100);
    registration.mockRestore();
    const pending = (await person.client.call(users.getMe)).pendingDocuments;
    expect(pending.length).toBeGreaterThan(0);
    expect(pending.every(({ blocking }) => blocking)).toBe(true);
    const [, second, third] = (await titleAt(25)).episodes;

    expect(await failure(person.client, third!, 25)).toMatchObject({
      status: 403,
      code: 'LEGAL_ACCEPTANCE_REQUIRED',
    });
    expect((await finish(person, second!)).autoUnlocks).toEqual([]);
    expect(await counts(person.user)).toMatchObject({ unlocks: 0 });
    expect(await walletOf(app, person.user)).toMatchObject({ purchasedBalance: 100 });

    // Once accepted, the next completion opens the next episode again.
    await person.client.call(users.acceptLegalDocuments, {
      body: { locale: 'en-US', documents: pending.map(({ docType, version }) => ({ docType, version })) },
    });
    const [, otherSecond, otherThird] = (await titleAt(25)).episodes;
    expect((await finish(person, otherSecond!)).autoUnlocks).toEqual([
      expect.objectContaining({ episodeId: otherThird!.id, coinsSpent: 25, balanceAfter: 75 }),
    ]);
  });
});

describe('the database refuses a balance changed by hand', () => {
  it('rolls back a cached balance that the lots do not explain', async () => {
    const person = await app.make.signedIn();
    await fund(app, person.user, { bucket: 'PURCHASED', amount: 100 });
    const refusal = await app.prisma
      .$executeRaw`UPDATE coin_wallets SET purchased_balance = purchased_balance + 500 WHERE user_id = ${person.user.id}::uuid`.then(
      () => null,
      (error: unknown) => sqlStateOf(error),
    );
    expect(refusal).toBe(SQLSTATE.WALLET_MISMATCH);
    const lotRefusal = await app.prisma
      .$executeRaw`UPDATE coin_lots SET remaining = remaining - 1 WHERE user_id = ${person.user.id}::uuid`.then(
      () => null,
      (error: unknown) => sqlStateOf(error),
    );
    expect(lotRefusal).toBe(SQLSTATE.WALLET_MISMATCH);
    expect(await walletOf(app, person.user)).toMatchObject({ purchasedBalance: 100 });
  });
});
