import type { AccessSource, Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { TestApp } from '../../../test/harness';
import { SettingsService } from '../../kernel/settings/settings.service';
import { contentHash } from '../../kernel/util/canonical-json';
import { DAY, HOUR, MINUTE, addMs } from '../../kernel/util/time';
import type { Tx } from '../../prisma/prisma.service';
import { AnalyticsService } from './analytics.service';
import { BACKFILL_DAYS, RECOMPUTED_DAYS, SeriesStatsStore, shiftDay } from './series-stats';

const MINUTE_MS = 60_000;

let app: TestApp;
beforeAll(async () => {
  app = await TestApp.start();
  // Noon, so that a few hours earlier or later is still the same day in UTC.
  app.clock.set(`${new Date().toISOString().slice(0, 10)}T12:00:00Z`);
});
afterAll(() => app.close());
beforeEach(async () => {
  await app.prisma.$executeRaw`TRUNCATE series_stats_daily, episode_stats_daily, watch_history`;
});

interface Title {
  id: string;
  seasonId: string;
  episodeIds: string[];
}

/** A series with episodes of one minute, as rows. Statistics do not ask whether it is public. */
async function title(episodes = 4): Promise<Title> {
  const slug = `stats-${randomUUID().slice(0, 8)}`;
  const { id } = await app.prisma.series.create({
    data: { slug, contentType: 'SERIES', originalLanguageCode: 'en-US' },
  });
  const { id: seasonId } = await app.prisma.season.create({ data: { seriesId: id, seasonNumber: 1 } });
  const episodeIds: string[] = [];
  for (let number = 1; number <= episodes; number++) {
    const episode = await app.prisma.episode.create({
      data: {
        seriesId: id,
        episodeNumber: number,
        sequenceIndex: number,
        originalLanguageCode: 'en-US',
        durationMs: MINUTE_MS,
      },
    });
    episodeIds.push(episode.id);
  }
  return { id, seasonId, episodeIds };
}

async function guest(): Promise<{ guestSessionId: string }> {
  const { id } = await app.prisma.guestSession.create({
    data: {
      tokenHash: randomUUID().replaceAll('-', '').padEnd(64, '0'),
      platform: 'WEB',
      expiresAt: addMs(app.clock.now(), 30 * DAY),
    },
  });
  return { guestSessionId: id };
}

type Owner = { userId: string } | { guestSessionId: string };
interface Session {
  watchedMs?: number;
  endMs?: number;
  completed?: boolean;
  valid?: boolean;
  suspicious?: boolean;
  source?: AccessSource;
  /** Start, relative to the clock of the test. */
  agoMs?: number;
}

/** One playback session as `playback` stores it. */
async function session(
  owner: Owner,
  series: Title,
  episode: number,
  {
    watchedMs = 40_000,
    endMs = watchedMs,
    completed = false,
    valid = true,
    suspicious = false,
    ...rest
  }: Session = {},
): Promise<string> {
  const startedAt = addMs(app.clock.now(), -(rest.agoMs ?? HOUR));
  const data: Prisma.WatchHistoryUncheckedCreateInput = {
    ...owner,
    episodeId: series.episodeIds[episode - 1]!,
    seriesId: series.id,
    accessSource: rest.source ?? 'FREE',
    startedAt,
    endedAt: addMs(startedAt, watchedMs),
    watchedMs,
    endPositionMs: endMs,
    completed,
    validViewAt: valid && !suspicious ? addMs(startedAt, 10_000) : null,
    suspicionReason: suspicious ? 'IMPOSSIBLE_SPEED' : null,
  };
  const { id } = await app.prisma.watchHistory.create({ data });
  return id;
}

const inTx = <T>(fn: (tx: Tx) => Promise<T>): Promise<T> => app.asSystem(() => app.prisma.inTransaction(fn));

/** An unlock for coins as `wallet` books it: the operation, then the unlock. */
const coinUnlock = (userId: string, series: Title, episode: number, isTest = false): Promise<string> =>
  inTx(async (tx) => {
    const wallet = await tx.coinWallet.upsert({ where: { userId }, create: { userId }, update: {} });
    const key = randomUUID();
    const operation = await tx.coinOperation.create({
      data: {
        walletId: wallet.id,
        userId,
        operationType: 'EPISODE_UNLOCK',
        idempotencyKey: key,
        requestHash: key.replaceAll('-', '').repeat(2),
        resultCode: 'OK',
        response: {},
        netAmount: -PRICE,
        actorType: 'USER',
        actorId: userId,
      },
    });
    const { id } = await tx.episodeUnlock.create({
      data: {
        userId,
        episodeId: series.episodeIds[episode - 1]!,
        seriesId: series.id,
        source: 'COINS',
        coinsSpent: PRICE,
        priceSnapshot: PRICE,
        operationId: operation.id,
        isTest,
        createdAt: app.clock.now(),
      },
    });
    return id;
  });
const PRICE = 40;

/**
 * An unlock after a rewarded ad under the live policy, through every step that the database allows; only the callback
 * of the network is replaced. A season unlock names the episode the viewer was about to play.
 */
async function adUnlock(
  userId: string,
  series: Title,
  episode: number,
  scope: 'EPISODE' | 'SEASON' = 'EPISODE',
): Promise<string> {
  const now = app.clock.now();
  const episodeId = series.episodeIds[episode - 1]!;
  const [id, adSessionId, key] = [randomUUID(), randomUUID(), randomUUID()];
  const expiresAt = addMs(now, 30 * MINUTE);
  const network = { platform: 'ANDROID', network: 'ADMOB' } as const;
  const placement = await app.prisma.adPlacement.create({
    data: { ...network, key, format: 'REWARDED', adUnitId: key },
  });
  const { id: policyId, ...rules } = await app.prisma.rewardedUnlockPolicy.findFirstOrThrow({
    where: { retiredAt: null },
    select: {
      id: true,
      dailyLimit: true,
      weeklyLimit: true,
      titleDailyLimit: true,
      cooldownSeconds: true,
      durationMode: true,
      durationHours: true,
      fixedEndAt: true,
    },
  });
  await app.prisma.adSession.create({
    data: {
      ...network,
      id: adSessionId,
      userId,
      placementId: placement.id,
      adUnitId: key,
      purpose: 'CONTENT_UNLOCK',
      episodeId,
      seriesId: series.id,
      rewardAmount: 1,
      verificationState: 'VERIFIED',
      providerTransactionId: key,
      createdAt: now,
      expiresAt,
    },
  });
  await app.prisma.rewardedUnlock.create({
    data: {
      ...network,
      id,
      userId,
      scope,
      seriesId: series.id,
      ...(scope === 'SEASON' ? { seasonId: series.seasonId } : { episodeId }),
      requestedEpisodeId: episodeId,
      policyId,
      ...rules,
      idempotencyKey: key,
      createdAt: now,
      expiresAt,
    },
  });
  await app.prisma.rewardedUnlock.update({
    where: { id },
    data: { status: 'AD_REQUESTED', adSessionId, adRequestedAt: now },
  });
  await app.prisma.rewardedUnlock.update({
    where: { id },
    data: {
      status: 'VERIFIED',
      verificationState: 'VERIFIED',
      verifiedAt: now,
      providerEventId: key,
      providerEventAt: now,
    },
  });
  const [done] = await app.prisma.$queryRaw<{ outcome: string }[]>`
    SELECT outcome FROM app_complete_rewarded_unlock(${id}::uuid, ${now}, 'UTC')`;
  expect(done?.outcome).toBe('UNLOCKED');
  return id;
}

/** Staff take a coin unlock back: fraud with a case reference (BR-253). */
async function revoke(unlockId: string): Promise<void> {
  const staff = await app.make.user();
  await app.prisma.episodeUnlock.update({
    where: { id: unlockId },
    data: {
      revokedAt: app.clock.now(),
      revokedById: staff.id,
      revokeReason: 'FRAUD',
      revokeCaseRef: 'CASE-1',
    },
  });
}

/** Staff reverse an ad unlock after a second person agreed. */
async function reverse(rewardedUnlockId: string, targetUserId: string): Promise<void> {
  const [asker, decider] = await Promise.all([app.make.user(), app.make.user()]);
  const now = app.clock.now();
  const payload = { rewardedUnlockId };
  const { id: approvalId } = await app.prisma.approval.create({
    data: {
      action: 'UNLOCK_REVOKE',
      payload,
      payloadHash: contentHash(payload),
      requiredPermission: 'access.unlock.revoke',
      targetUserId,
      requestedById: asker.id,
      requestReason: 'The ad network took the reward back',
      createdAt: now,
      expiresAt: addMs(now, DAY),
    },
  });
  await app.prisma.approval.update({
    where: { id: approvalId },
    data: { status: 'APPROVED', decidedById: decider.id, decidedAt: now },
  });
  await app.prisma.rewardedUnlock.update({
    where: { id: rewardedUnlockId },
    data: {
      status: 'REVERSED',
      reversedAt: now,
      reversedById: decider.id,
      reverseReason: 'FRAUD',
      approvalId,
    },
  });
}

const rollup = () => app.jobs.runCron('analytics.rollup');
const today = () => app.clock.now().toISOString().slice(0, 10);
const seriesRow = (seriesId: string, day = today()) =>
  app.prisma.seriesStatsDaily.findUnique({ where: { seriesId_date: { seriesId, date: new Date(day) } } });
const episodeRow = (episodeId: string, day = today()) =>
  app.prisma.episodeStatsDaily.findUnique({ where: { episodeId_date: { episodeId, date: new Date(day) } } });

describe('statistics per title and episode (analytics.rollup, S-7)', () => {
  it('count starts, completions, viewers and rewatches per day, without test accounts and staff previews', async () => {
    const series = await title();
    const [ann, bob, tester] = await Promise.all([
      app.make.user(),
      app.make.user(),
      app.make.user({ data: { isTestAccount: true } }),
    ]);
    const visitor = await guest();
    const a = { userId: ann.id };
    const b = { userId: bob.id };
    // Yesterday Ann watched episode 1 to the end; today she watches it again: a rewatch.
    await session(a, series, 1, { watchedMs: MINUTE_MS, completed: true, agoMs: DAY });
    await session(a, series, 1, { watchedMs: MINUTE_MS, completed: true });
    await session(a, series, 2, { watchedMs: 30_000 });
    await session(visitor, series, 1, { watchedMs: 3_000, valid: false });
    await session(b, series, 4, { watchedMs: MINUTE_MS, completed: true, source: 'PREMIUM' });
    await session(b, series, 2, { watchedMs: 50_000, suspicious: true });
    await session(b, series, 3, { watchedMs: MINUTE_MS, completed: true, source: 'STAFF_PREVIEW' });
    await session({ userId: tester.id }, series, 1, { watchedMs: MINUTE_MS, completed: true });

    const { failed } = await rollup();
    expect(failed).toEqual([]);

    expect(await seriesRow(series.id)).toMatchObject({
      // Ann 1 and 2, the visitor 1, Bob 4. Bob's suspicious session, his preview and the tester do not count.
      starts: 4,
      completes: 2,
      firstEpisodesStarts: 3,
      firstEpisodesCompletes: 1,
      distinctViewers: 3,
      rewatchViewers: 1,
      watchSeconds: BigInt(60 + 30 + 3 + 60),
      unlocks: 0,
    });
    expect(await seriesRow(series.id, shiftDay(today(), -1))).toMatchObject({
      starts: 1,
      completes: 1,
      distinctViewers: 1,
      rewatchViewers: 0,
    });

    const [first, second, third, fourth] = await Promise.all(series.episodeIds.map((id) => episodeRow(id)));
    expect(first).toMatchObject({
      seriesId: series.id,
      plays: 2,
      validViews: 1,
      suspiciousViews: 0,
      distinctViewers: 2,
      completes: 1,
      freeViews: 1,
      watchSeconds: 63n,
      reachedBuckets: Array(20).fill(1),
    });
    // Half of the episode: the buckets 0 % to 50 %.
    expect(second).toMatchObject({
      plays: 2,
      validViews: 1,
      suspiciousViews: 1,
      distinctViewers: 1,
      watchSeconds: 30n,
      reachedBuckets: [...Array(11).fill(1), ...Array(9).fill(0)],
    });
    expect(third).toBeNull();
    expect(fourth).toMatchObject({ validViews: 1, planViews: 1, freeViews: 0, completes: 1 });
  });

  it('count unlocks with coins and verified ads, without reversed, revoked, test rows and test accounts', async () => {
    const series = await title(3);
    const [ann, bob, carl, tester] = await Promise.all([
      app.make.user(),
      app.make.user(),
      app.make.user(),
      app.make.user({ data: { isTestAccount: true } }),
    ]);
    // Counted: Ann's coins for episode 1, and Bob's ad for the season, played from episode 2.
    await coinUnlock(ann.id, series, 1);
    await adUnlock(bob.id, series, 2, 'SEASON');
    // Not counted: Carl's coins were taken back for fraud, and so was his ad for episode 3.
    await revoke(await coinUnlock(carl.id, series, 1));
    await reverse(await adUnlock(carl.id, series, 3), carl.id);
    // Not counted: a test row, and a test account.
    await coinUnlock(ann.id, series, 3, true);
    await coinUnlock(tester.id, series, 3);
    await adUnlock(tester.id, series, 2);

    const { failed } = await rollup();
    expect(failed).toEqual([]);

    expect(await seriesRow(series.id)).toMatchObject({ starts: 0, unlocks: 2 });
    const [first, second, third] = await Promise.all(series.episodeIds.map((id) => episodeRow(id)));
    expect(first).toMatchObject({ plays: 0, coinUnlocks: 1, adUnlocks: 0, coinsSpent: PRICE });
    expect(second).toMatchObject({ plays: 0, coinUnlocks: 0, adUnlocks: 1, coinsSpent: 0 });
    expect(third).toBeNull();
    expect(await seriesRow(series.id, shiftDay(today(), -1))).toBeNull();
  });

  it('count the titles saved to "My list" per day, without test accounts and saves taken back', async () => {
    const series = await title(1);
    const [ann, bob, carl, tester] = await Promise.all([
      app.make.user(),
      app.make.user(),
      app.make.user(),
      app.make.user({ data: { isTestAccount: true } }),
    ]);
    const visitor = await guest();
    const save = (owner: Owner, agoMs = 0) =>
      app.prisma.favorite.create({
        data: { ...owner, seriesId: series.id, createdAt: addMs(app.clock.now(), -agoMs) },
      });
    await save({ userId: ann.id });
    await save(visitor);
    await save({ userId: tester.id });
    await save({ userId: bob.id }, DAY);
    const taken = await save({ userId: carl.id });

    await rollup();
    // A day with saves and nothing watched still has its row.
    expect(await seriesRow(series.id)).toMatchObject({ starts: 0, unlocks: 0, saves: 3 });
    expect(await seriesRow(series.id, shiftDay(today(), -1))).toMatchObject({ saves: 1 });

    // Carl takes the title off his list again.
    await app.prisma.favorite.delete({ where: { id: taken.id } });
    await rollup();
    expect(await seriesRow(series.id)).toMatchObject({ saves: 2 });
    const week = await app.get(AnalyticsService).seriesStats([series.id], 7);
    expect(week.get(series.id)).toMatchObject({ saves: 3 });
  });

  it('write the same rows on every run and remove what nothing produces any more', async () => {
    const series = await title(1);
    const viewer = await app.make.user();
    await session({ userId: viewer.id }, series, 1);
    const gone = await session(await guest(), series, 1, { agoMs: DAY });
    await rollup();
    const before = await app.prisma.seriesStatsDaily.findMany({
      where: { seriesId: series.id },
      orderBy: { date: 'asc' },
    });
    expect(before).toHaveLength(2);

    await rollup();
    const again = await app.prisma.seriesStatsDaily.findMany({
      where: { seriesId: series.id },
      orderBy: { date: 'asc' },
    });
    expect(again.map(({ id }) => id)).toEqual(before.map(({ id }) => id));

    // An erased guest takes his history with him; yesterday then has nothing to count.
    await app.prisma.watchHistory.delete({ where: { id: gone } });
    await rollup();
    expect(await seriesRow(series.id, shiftDay(today(), -1))).toBeNull();
    expect(await episodeRow(series.episodeIds[0]!, shiftDay(today(), -1))).toBeNull();
    expect(await seriesRow(series.id)).toMatchObject({ starts: 1 });
  });

  it('reach back 30 days the first time and over the last days after that', async () => {
    const series = await title(1);
    const viewer = { userId: (await app.make.user()).id };
    for (const days of [0, 5, BACKFILL_DAYS - 1, BACKFILL_DAYS + 3]) {
      await session(viewer, series, 1, { agoMs: days * DAY + MINUTE });
    }
    const store = app.get(SeriesStatsStore);
    const first = await app.asSystem(() => store.rollup());
    expect(first).toMatchObject({ from: shiftDay(today(), -(BACKFILL_DAYS - 1)), to: today() });
    expect(await app.prisma.seriesStatsDaily.count({ where: { seriesId: series.id } })).toBe(3);

    const next = await app.asSystem(() => store.rollup());
    expect(next.from).toBe(shiftDay(today(), -(RECOMPUTED_DAYS - 1)));

    // After a pause of the job it starts with the last day it wrote.
    app.clock.advance(6 * DAY);
    try {
      const late = await app.asSystem(() => store.rollup());
      expect(late.from).toBe(shiftDay(today(), -6));
    } finally {
      app.clock.advance(-6 * DAY);
    }
  });

  it('use the days of the time zone of the platform', async () => {
    const settings = app.get(SettingsService);
    const zone = (value: string) =>
      app.asSystem(() =>
        app.prisma.inTransaction((tx) =>
          settings.set(tx, 'platform.time_zone', value, {
            reasonCode: 'TEST',
            reasonText: 'Statistics test',
          }),
        ),
      );
    const series = await title(1);
    const viewer = { userId: (await app.make.user()).id };
    // 20:00 UTC is 02:00 of the next day in Bishkek (UTC+6).
    app.clock.set(`${today()}T21:00:00Z`);
    try {
      await session(viewer, series, 1, { agoMs: HOUR });
      await zone('Asia/Bishkek');
      await rollup();
      const tomorrow = shiftDay(today(), 1);
      expect(await seriesRow(series.id, tomorrow)).toMatchObject({ starts: 1 });
      expect(await seriesRow(series.id)).toBeNull();
    } finally {
      await zone('UTC');
      app.clock.set(`${today()}T12:00:00Z`);
    }
  });

  it('are summed per title over a window of days for discovery', async () => {
    const series = await title(1);
    const other = await title(1);
    const day = (ago: number) => new Date(shiftDay(today(), -ago));
    await app.prisma.seriesStatsDaily.createMany({
      data: [0, 1, 6, 7, 29, 30].map((ago) => ({
        seriesId: series.id,
        date: day(ago),
        starts: 10,
        completes: 4,
        firstEpisodesStarts: 8,
        firstEpisodesCompletes: 2,
        distinctViewers: 5,
        rewatchViewers: 1,
        watchSeconds: 100n,
        unlocks: ago,
        saves: 2,
        computedAt: addMs(app.clock.now(), -ago * HOUR),
      })),
    });
    const analytics = app.get(AnalyticsService);
    const week = await analytics.seriesStats([series.id, other.id], 7);
    expect([...week.keys()]).toEqual([series.id]);
    expect(week.get(series.id)).toEqual({
      starts: 30,
      completes: 12,
      firstEpisodesStarts: 24,
      firstEpisodesCompletes: 6,
      distinctViewers: 15,
      rewatchViewers: 3,
      watchSeconds: 300,
      unlocks: 7,
      saves: 6,
      computedAt: app.clock.now(),
    });
    const before = await analytics.seriesStats([series.id], 7, { endingDaysAgo: 1 });
    expect(before.get(series.id)).toMatchObject({ starts: 30, unlocks: 1 + 6 + 7 });
    const month = await analytics.seriesStats([series.id], 30);
    expect(month.get(series.id)).toMatchObject({ starts: 50 });
    expect(await analytics.seriesStats([], 30)).toEqual(new Map());
  });
});
