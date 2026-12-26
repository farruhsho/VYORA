import { routes, type MetricMeasured } from '@platform/contracts';
import type { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { TestApp } from '../../../test/harness';
import type { SignedIn } from '../../../test/harness/factories';
import { MINUTE, addMs } from '../../kernel/util/time';
import { DAILY_METRICS } from './daily-figures';
import { DailyMetricsRollup, TOTAL_DIMENSIONS_KEY } from './rollup.job';

/**
 * Reports against a fixture of 60 people over 10 days (2031-03-05 to 2031-03-14) plus 5 test accounts that must never
 * be counted. Every expected number is computed below from the same rules that built the fixture.
 */
const api = routes.analytics;
const PEOPLE = 60;
const DAYS = 10;
const FIRST = '2031-03-05';
const TODAY = '2031-03-15';
const day = (index: number): string =>
  new Date(Date.parse(`${FIRST}T00:00:00Z`) + index * 86_400_000).toISOString().slice(0, 10);
const at = (index: number, hour = 10): string => `${day(index)}T${String(hour).padStart(2, '0')}:00:00.000Z`;

// ---- rules of the fixture ------------------------------------------------------------------------
const firstDay = (i: number): number => i % DAYS;
const sessionDays = (i: number): number[] => {
  const f = firstDay(i);
  const days = [f];
  if (i % 2 === 0 && f + 1 < DAYS) days.push(f + 1);
  if (i % 3 === 0 && f + 7 < DAYS) days.push(f + 7);
  return days;
};
const signedUp = (i: number): boolean => i % 4 === 0;
const suspicious = (i: number): boolean => i % 15 === 14;
const completed = (i: number): boolean => i % 5 === 0;
const sawLocked = (i: number): boolean => i < 10;
const tapped = (i: number): boolean => i < 6;
const AD_UNLOCKERS = [0, 1, 2];
const COIN_UNLOCKER = 3;
const GUESTS = 4;
const WATCHED_MS = 40_000;
const EPISODE_MS = 60_000;

let app: TestApp;
let owner: SignedIn;
const people: string[] = [];
let series: { id: string; episodeIds: string[] };
let otherSeriesId: string;

beforeAll(async () => {
  app = await TestApp.start();
  app.clock.set(`${FIRST}T09:00:00Z`);
  series = await title();
  otherSeriesId = (await title()).id;
  for (let i = 0; i < PEOPLE; i++) people.push((await app.make.user()).id);
  const testers: string[] = [];
  for (let i = 0; i < 5; i++) testers.push((await app.make.user({ data: { isTestAccount: true } })).id);

  const events: Prisma.AnalyticsEventCreateManyInput[] = [];
  const event = (
    userId: string,
    index: number,
    eventName: string,
    change: Partial<Prisma.AnalyticsEventCreateManyInput> = {},
  ) =>
    events.push({
      occurredAt: at(index),
      eventName,
      actorType: 'USER',
      userId,
      platform: 'ANDROID',
      countryCode: 'KG',
      ...change,
    });
  people.forEach((userId, i) => {
    for (const d of sessionDays(i)) event(userId, d, 'session_start');
    if (signedUp(i)) event(userId, firstDay(i), 'signup_completed');
    if (sawLocked(i))
      event(userId, firstDay(i), 'locked_episode_view', {
        seriesId: series.id,
        episodeId: series.episodeIds[1],
      });
    if (tapped(i))
      event(userId, firstDay(i), 'unlock_offer_tap', {
        seriesId: series.id,
        episodeId: series.episodeIds[1],
      });
  });
  // Test data: test accounts every day, and a row marked as test of a real person. None of it may count.
  for (const userId of testers) for (let d = 0; d < DAYS; d++) event(userId, d, 'session_start');
  event(people[1]!, 5, 'session_start', { isTest: true });
  await app.prisma.analyticsEvent.createMany({ data: events });

  const sessions: Prisma.WatchHistoryCreateManyInput[] = [];
  const watch = (
    owner: { userId: string } | { guestSessionId: string },
    index: number,
    change: Partial<Prisma.WatchHistoryCreateManyInput> = {},
  ) =>
    sessions.push({
      ...owner,
      episodeId: series.episodeIds[0]!,
      seriesId: series.id,
      accessSource: 'FREE',
      startedAt: at(index, 11),
      watchedMs: WATCHED_MS,
      endPositionMs: WATCHED_MS,
      platform: 'ANDROID',
      countryCode: 'KG',
      audioLanguageCode: 'ru',
      ...change,
    });
  people.forEach((userId, i) =>
    watch({ userId }, firstDay(i), {
      completed: completed(i),
      validViewAt: suspicious(i) ? null : at(firstDay(i), 12),
      suspicionReason: suspicious(i) ? 'IMPOSSIBLE_SPEED' : null,
    }),
  );
  for (let g = 0; g < GUESTS; g++) watch({ guestSessionId: await guest() }, 9, { validViewAt: at(9, 12) });
  for (const userId of testers) watch({ userId }, 3, { validViewAt: at(3, 12), completed: true });
  await app.prisma.watchHistory.createMany({ data: sessions });

  for (const i of AD_UNLOCKERS) {
    app.clock.set(at(firstDay(i), 13));
    await adUnlock(people[i]!, 2);
  }
  app.clock.set(at(firstDay(COIN_UNLOCKER), 13));
  await coinUnlock(people[COIN_UNLOCKER]!, 2);
  app.clock.set(`${TODAY}T12:00:00Z`);
  owner = await app.make.staff('owner');
});
afterAll(() => app.close());

const PERIOD = { from: day(0), to: day(DAYS - 1) };
const metric = (list: MetricMeasured[], key: string) => list.find((m) => m.key === key);

// ---- expected numbers ----------------------------------------------------------------------------
const indexes = [...Array(PEOPLE).keys()];
const dauOf = (d: number) => indexes.filter((i) => sessionDays(i).includes(d)).length;
const watchers = indexes.filter((i) => !suspicious(i)).length + GUESTS;
const completes = indexes.filter((i) => completed(i) && !suspicious(i)).length;
const retention = (n: number) => {
  const eligible = indexes.filter((i) => firstDay(i) + n < DAYS);
  return eligible.filter((i) => sessionDays(i).includes(firstDay(i) + n)).length / eligible.length;
};

describe('dashboard (A01)', () => {
  it('counts people and watching from the records, without test data', async () => {
    const { meta, measured } = await owner.client.call(api.getOverview, { query: PERIOD });
    expect(meta).toMatchObject({ from: PERIOD.from, to: PERIOD.to, includesTest: false, money: 'SHOWN' });
    const average = [...Array(DAYS).keys()].reduce((s, d) => s + dauOf(d), 0) / DAYS;
    expect(metric(measured, 'dau')?.value).toBeCloseTo(average, 2);
    expect(metric(measured, 'dau')).toMatchObject({ status: 'OK', previousValue: null, source: 'EVENTS' });
    expect(metric(measured, 'new_accounts')?.value).toBe(indexes.filter(signedUp).length);
    expect(metric(measured, 'episode_starts')?.value).toBe(watchers);
    expect(metric(measured, 'valid_views')?.value).toBe(watchers);
    expect(metric(measured, 'suspicious_views')?.value).toBe(indexes.filter(suspicious).length);
    expect(metric(measured, 'watch_seconds')?.value).toBe((watchers * WATCHED_MS) / 1000);
    expect(metric(measured, 'completion_rate')?.value).toBeCloseTo(completes / watchers, 6);
    expect(metric(measured, 'guest_viewers')?.value).toBe(GUESTS);
    expect(metric(measured, 'rewarded_unlocks')?.value).toBe(AD_UNLOCKERS.length);
    expect(metric(measured, 'coin_unlocks')?.value).toBe(1);
    expect(metric(measured, 'retention_d1')?.value).toBeCloseTo(retention(1), 6);
    expect(metric(measured, 'retention_d7')?.value).toBeCloseTo(retention(7), 6);
    const week = new Set(indexes.filter((i) => sessionDays(i).some((d) => d >= DAYS - 7)));
    expect(metric(measured, 'wau')?.value).toBe(week.size);
    expect(metric(measured, 'mau')?.value).toBe(PEOPLE);
  });

  it('shows test data only to whoever may see it, and says so', async () => {
    const withTest = await owner.client.call(api.getOverview, { query: { ...PERIOD, includeTest: true } });
    expect(withTest.meta.includesTest).toBe(true);
    const plain = await owner.client.call(api.getOverview, { query: PERIOD });
    expect(metric(withTest.measured, 'dau')!.value!).toBeGreaterThan(metric(plain.measured, 'dau')!.value!);
    const manager = await app.make.staff('content_manager');
    const error = await manager.client.fail(api.listSeriesPerformance, {
      query: { ...PERIOD, includeTest: true },
    });
    expect(error).toMatchObject({ status: 403, code: 'FORBIDDEN' });
  });

  it('draws days without data as no data, and today as partial', async () => {
    const { measured } = await owner.client.call(api.getTimeseries, {
      query: { from: '2031-03-03', to: TODAY, metrics: ['dau', 'episode_starts'] },
    });
    const dau = measured.find((line) => line.key === 'dau')!;
    expect(dau.points).toHaveLength(13);
    expect(dau.points.slice(0, 2).map((p) => p.value)).toEqual([null, null]);
    expect(dau.points.slice(2, 12).map((p) => p.value)).toEqual([...Array(DAYS).keys()].map(dauOf));
    expect(dau.points.at(-1)).toEqual({ date: TODAY, value: null, isPartial: true });
    expect(dau.status).toBe('PARTIAL');
    const error = await owner.client.fail(api.getTimeseries, {
      query: { ...PERIOD, metrics: ['net_revenue'] },
    });
    expect(error.code).toBe('VALIDATION_FAILED');
  });

  it('builds first-session cohorts', async () => {
    const { cohorts } = await owner.client.call(api.getRetention, {
      query: { ...PERIOD, granularity: 'DAY' },
    });
    expect(cohorts).toHaveLength(DAYS);
    expect(cohorts.reduce((sum, c) => sum + c.size, 0)).toBe(PEOPLE);
    // The cohort of the last day has no day 1 yet: today is not over.
    expect(cohorts.at(-1)!.days.find((d) => d.day === 1)!.ratio).toBeNull();
  });

  it('counts active people and retention in UTC days, whatever the time zone of the reader', async () => {
    // UTC+14: every session of the fixture (10:00 UTC) falls on the next calendar day there.
    const query = { ...PERIOD, timeZone: 'Pacific/Kiritimati' };
    const { measured } = await owner.client.call(api.getTimeseries, {
      query: { ...query, metrics: ['dau'] },
    });
    expect(measured[0]!.points.map((p) => p.value)).toEqual([...Array(DAYS).keys()].map(dauOf));
    const overview = await owner.client.call(api.getOverview, { query });
    const utc = await owner.client.call(api.getOverview, { query: PERIOD });
    for (const key of ['dau', 'wau', 'mau', 'retention_d1', 'retention_d7'])
      expect(metric(overview.measured, key)?.value).toBe(metric(utc.measured, key)?.value);
    const zoned = await owner.client.call(api.getRetention, { query: { ...query, granularity: 'DAY' } });
    const plain = await owner.client.call(api.getRetention, { query: { ...PERIOD, granularity: 'DAY' } });
    expect(zoned.cohorts).toEqual(plain.cohorts);
  });

  it('follows people from a locked episode to an unlock', async () => {
    const { steps } = await owner.client.call(api.getFunnel, {
      params: { funnelKey: 'UNLOCK' },
      query: PERIOD,
    });
    expect(steps.map((s) => s.actors)).toEqual([10, 6, AD_UNLOCKERS.length + 1]);
    expect(steps[2]!.parts).toEqual([
      { key: 'REWARDED_AD', actors: AD_UNLOCKERS.length },
      { key: 'COINS', actors: 1 },
    ]);
    expect(steps[2]!.ratio).toBeCloseTo(0.4, 6);
  });

  it('lists the open problems of the areas of the caller', async () => {
    await app.prisma.deadLetterJob.create({
      data: { queue: 'test.queue', bossJobId: randomUUID(), payload: {}, attempts: 3 },
    });
    const { items } = await owner.client.call(api.listAlerts);
    expect(items.find((a) => a.kind === 'DEAD_LETTERS')).toMatchObject({
      count: 1,
      path: '/admin/system/health',
    });
    const manager = await app.make.staff('content_manager');
    const seen = await manager.client.call(api.listAlerts);
    expect(seen.items.map((a) => a.kind)).not.toContain('DEAD_LETTERS');
  });
});

describe('content (A05, A30)', () => {
  it('reports views by access method, unlocks and conversion of a title', async () => {
    const manager = await app.make.staff('content_manager');
    const page = await manager.client.call(api.listSeriesPerformance, {
      query: { ...PERIOD, seriesId: series.id },
    });
    expect(page.items).toHaveLength(1);
    const row = page.items[0]!;
    expect(row).toMatchObject({
      seriesId: series.id,
      starts: watchers,
      validViews: watchers,
      suspiciousViews: indexes.filter(suspicious).length,
      viewers: watchers,
      unlocks: AD_UNLOCKERS.length + 1,
      rewardedUnlocks: AD_UNLOCKERS.length,
      coinUnlocks: 1,
      revenue: null,
    });
    const access = row.viewsByAccess;
    expect(access.free + access.rewardedAd + access.coins + access.plan + access.granted).toBe(
      row.validViews,
    );
    expect(row.unlockConversion).toBeCloseTo(4 / 10, 6);
  });

  it('breaks a title down by day and episode, and finds the drop-off of an episode', async () => {
    const report = await owner.client.call(api.getSeriesReport, {
      params: { seriesId: series.id },
      query: PERIOD,
    });
    expect(report.daily.reduce((sum, d) => sum + d.starts, 0)).toBe(watchers);
    expect(report.episodes.find((e) => e.episode.id === series.episodeIds[0])!.validViews).toBe(watchers);
    expect(report.platforms).toEqual([{ platform: 'ANDROID', validViews: watchers }]);
    const episode = await owner.client.call(api.getEpisodeReport, {
      params: { episodeId: series.episodeIds[0]! },
      query: PERIOD,
    });
    expect(episode.dropOff).toHaveLength(20);
    expect(episode.dropOff[0]!.ratio).toBe(1);
    // Everyone reached 40 of 60 seconds; only completed sessions went on past 65 %.
    expect(episode.dropOffPercent).toBe(70);
  });

  it('hides the titles of other people from a creator', async () => {
    const creator = await app.make.staff('creator');
    const error = await creator.client.fail(api.getSeriesReport, {
      params: { seriesId: otherSeriesId },
      query: PERIOD,
    });
    expect(error.status).toBe(404);
    const page = await creator.client.call(api.listSeriesPerformance, { query: PERIOD });
    expect(page.items).toEqual([]);
  });

  it('leaves unlocks out instead of mixing them with filtered views', async () => {
    const byCountry = await owner.client.call(api.listSeriesPerformance, {
      query: { ...PERIOD, seriesId: series.id, countryCode: ['KG'] },
    });
    // Coin unlocks know no country; the rewarded unlocks of the fixture were made without one.
    expect(byCountry.items[0]).toMatchObject({
      validViews: watchers,
      rewardedUnlocks: 0,
      coinUnlocks: null,
      unlocks: null,
      unlockConversion: null,
    });
    const byLanguage = await owner.client.call(api.getSeriesReport, {
      params: { seriesId: series.id },
      query: { ...PERIOD, languageCode: ['ru'] },
    });
    expect(byLanguage.series).toMatchObject({ rewardedUnlocks: null, coinUnlocks: null, unlocks: null });
    expect(byLanguage.daily.every((row) => row.unlocks === null)).toBe(true);
  });

  it('counts a view opened by a rewarded ad only when a real unlock is behind it', async () => {
    const [unlocker, other] = [people[AD_UNLOCKERS[0]!]!, people[20]!];
    const episodeId = series.episodeIds[1]!;
    const adView = (userId: string) => ({
      userId,
      episodeId,
      seriesId: series.id,
      accessSource: 'AD_UNLOCK' as const,
      startedAt: at(DAYS - 1, 15),
      watchedMs: WATCHED_MS,
      validViewAt: at(DAYS - 1, 16),
      platform: 'ANDROID' as const,
      countryCode: 'KG',
    });
    const before = await owner.client.call(api.getEpisodeReport, { params: { episodeId }, query: PERIOD });
    // The first has a real rewarded unlock of this episode. The second has none: on a stand that is the test ad.
    await app.prisma.watchHistory.createMany({ data: [adView(unlocker), adView(other)] });
    const after = await owner.client.call(api.getEpisodeReport, { params: { episodeId }, query: PERIOD });
    expect(after.validViews).toBe(before.validViews + 1);
    expect(after.viewsByAccess.rewardedAd).toBe(before.viewsByAccess.rewardedAd + 1);
    expect(after.viewers).toBe(before.viewers + 1);
    const withTest = await owner.client.call(api.getEpisodeReport, {
      params: { episodeId },
      query: { ...PERIOD, includeTest: true },
    });
    expect(withTest.viewsByAccess.rewardedAd).toBe(before.viewsByAccess.rewardedAd + 2);
    await app.prisma.watchHistory.deleteMany({ where: { episodeId, accessSource: 'AD_UNLOCK' } });
  });
});

describe('money reports', () => {
  it('reports rewarded unlocks from the server rows, and money only to the owner', async () => {
    const finance = await app.make.staff('finance');
    const report = await finance.client.call(api.getRewardedUnlockReport, { query: PERIOD });
    expect(report).toMatchObject({
      requests: AD_UNLOCKERS.length,
      verified: AD_UNLOCKERS.length,
      unlocked: AD_UNLOCKERS.length,
      users: AD_UNLOCKERS.length,
      revenue: null,
    });
    expect(report.meta.money).toBe('NOT_PERMITTED');
    expect(report.titles.map((t) => t.seriesId)).toEqual([series.id]);
    const own = await owner.client.call(api.getRewardedUnlockReport, { query: PERIOD });
    expect(own.revenue?.status).toMatch(/NO_DATA|AWAITING_CONFIGURATION/);
    expect(own.revenue?.confirmedMicrosUsd).toBeNull();
  });

  it('answers the ad and plan reports with measured counts and no invented money', async () => {
    const ads = await owner.client.call(api.getAdsReport, { query: PERIOD });
    expect(ads.earnings?.networks).toEqual([]);
    expect(ads.earnings?.status).toMatch(/NO_DATA|AWAITING_CONFIGURATION/);
    const plans = await owner.client.call(api.getSubscriptionsReport, { query: PERIOD });
    expect(plans).toMatchObject({ started: 0, ended: 0, churnRatio: null, monthlyRecurringRevenue: null });
  });

  it('shows what the ad networks earned only to the owner with a fresh password, and records each look', async () => {
    await app.prisma.adRevenueDaily.create({
      data: {
        date: new Date(`${day(2)}T00:00:00Z`),
        network: 'ADMOB',
        platform: 'ANDROID',
        adUnitId: 'bi-banner',
        countryCode: 'KG',
        format: 'BANNER',
        impressions: 1000,
        estimatedEarningsMicros: 2_500_000n,
        confirmedEarningsMicros: 2_400_000n,
        confirmedAt: new Date(`${day(5)}T00:00:00Z`),
        currency: 'USD',
      },
    });
    const looks = () =>
      app.prisma.auditLog.count({ where: { action: 'finance.report.view', actorUserId: owner.user.id } });
    const before = await looks();
    const own = await owner.client.call(api.getAdsReport, { query: PERIOD });
    expect(own.meta.money).toBe('SHOWN');
    expect(own.earnings?.networks).toEqual([
      { network: 'ADMOB', platform: 'ANDROID', confirmedMicrosUsd: 2_400_000, estimate: null },
    ]);
    expect(await looks()).toBe(before + 1);
    const look = await app.prisma.auditLog.findFirstOrThrow({
      where: { action: 'finance.report.view', actorUserId: owner.user.id },
      orderBy: { occurredAt: 'desc' },
    });
    expect(look.after).toMatchObject({ report: 'analytics.ads', from: PERIOD.from, to: PERIOD.to });

    // The finance manager reads the counters of the ads, not the money.
    const finance = await app.make.staff('finance');
    const theirs = await finance.client.call(api.getAdsReport, { query: PERIOD });
    expect(theirs.meta.money).toBe('NOT_PERMITTED');
    expect(theirs.earnings).toBeNull();
    expect(theirs.measured).toEqual(own.measured);

    // The owner whose last confirmation of the password is too old is asked for it first; nothing is recorded.
    const stale = await app.make.signIn(owner.user, {}, true);
    await app.prisma.session.update({
      where: { id: stale.sessionId },
      data: { authenticatedAt: addMs(app.clock.now(), -24 * 60 * MINUTE) },
    });
    const later = await stale.client.call(api.getAdsReport, { query: PERIOD });
    expect(later.meta.money).toBe('REAUTH_REQUIRED');
    expect(later.earnings).toBeNull();
    const rewarded = await stale.client.call(api.getRewardedUnlockReport, { query: PERIOD });
    expect(rewarded.revenue).toBeNull();
    expect(await looks()).toBe(before + 1);
  });
});

describe('permissions', () => {
  it('refuses viewers and staff without the permission, and records the refusal', async () => {
    const viewer = await app.make.signedIn();
    expect((await viewer.client.fail(api.getOverview, { query: PERIOD })).status).toBe(403);
    const manager = await app.make.staff('content_manager');
    expect(await manager.client.fail(api.getRetention, { query: PERIOD })).toMatchObject({
      code: 'FORBIDDEN',
    });
    expect(await manager.client.fail(api.getAdsReport, { query: PERIOD })).toMatchObject({
      code: 'FORBIDDEN',
    });
    const refusals = await app.securityEvents({ userId: manager.user.id, type: 'PERMISSION_DENIED' });
    expect(refusals.length).toBeGreaterThanOrEqual(2);
  });
});

describe('analytics.rollup', () => {
  it('writes the daily totals of days with data only, without test rows', async () => {
    await app.asSystem(() => app.get(DailyMetricsRollup).run());
    const rows = await app.prisma.analyticsDailyMetric.findMany({
      where: { metric: 'dau', dimensionsKey: TOTAL_DIMENSIONS_KEY, isTest: false },
      orderBy: { date: 'asc' },
    });
    expect(rows.map((r) => r.date.toISOString().slice(0, 10))).toEqual([...Array(DAYS).keys()].map(day));
    expect(rows.map((r) => Number(r.value))).toEqual([...Array(DAYS).keys()].map(dauOf));
    const metrics = await app.prisma.analyticsDailyMetric.groupBy({
      by: ['metric'],
      where: { date: new Date(day(0)) },
    });
    expect(metrics.map((m) => m.metric).sort()).toEqual([...DAILY_METRICS].sort());
    // A second run writes the same rows again instead of adding to them.
    await app.asSystem(() => app.get(DailyMetricsRollup).run());
    expect(await app.prisma.analyticsDailyMetric.count({ where: { metric: 'dau' } })).toBe(DAYS);
  });
});

// ---- fixture helpers -----------------------------------------------------------------------------

async function title(): Promise<{ id: string; episodeIds: string[] }> {
  const { id } = await app.prisma.series.create({
    data: { slug: `bi-${randomUUID().slice(0, 8)}`, contentType: 'SERIES', originalLanguageCode: 'ru' },
  });
  const episodeIds: string[] = [];
  for (let n = 1; n <= 3; n++) {
    const episode = await app.prisma.episode.create({
      data: {
        seriesId: id,
        episodeNumber: n,
        sequenceIndex: n,
        originalLanguageCode: 'ru',
        durationMs: EPISODE_MS,
      },
    });
    episodeIds.push(episode.id);
  }
  return { id, episodeIds };
}

async function guest(): Promise<string> {
  const { id } = await app.prisma.guestSession.create({
    data: {
      tokenHash: randomUUID().replaceAll('-', '').padEnd(64, '0'),
      platform: 'ANDROID',
      expiresAt: addMs(app.clock.now(), 30 * 86_400_000),
    },
  });
  return id;
}

/** A rewarded unlock through every step the database allows; only the network callback is replaced. */
async function adUnlock(userId: string, episode: number): Promise<void> {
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
      scope: 'EPISODE',
      seriesId: series.id,
      episodeId,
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
    data: { status: 'AD_REQUESTED', adSessionId, adRequestedAt: now, adShownAt: now },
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
}

/** An unlock for coins as `wallet` books it: the operation, then the unlock. */
async function coinUnlock(userId: string, episode: number): Promise<void> {
  await app.asSystem(() =>
    app.prisma.inTransaction(async (tx) => {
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
          netAmount: -40,
          actorType: 'USER',
          actorId: userId,
        },
      });
      await tx.episodeUnlock.create({
        data: {
          userId,
          episodeId: series.episodeIds[episode - 1]!,
          seriesId: series.id,
          source: 'COINS',
          coinsSpent: 40,
          priceSnapshot: 40,
          operationId: operation.id,
          createdAt: app.clock.now(),
        },
      });
    }),
  );
}
