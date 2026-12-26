import { routes, type AnalyticsViewerFunnel } from '@platform/contracts';
import type { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { TestApp, type TestClient } from '../../../test/harness';
import type { SignedIn } from '../../../test/harness/factories';
import { DAY, HOUR, addMs } from '../../kernel/util/time';

/**
 * The way from the first visit to a payment, against people whose story is written down one by one. Eight of them came
 * in the period and must be counted; everybody else in this file must not.
 */
const api = routes.analytics;
const { auth, marketing, users } = routes;
const TODAY = '2031-03-15';
const PERIOD = { from: '2031-03-10', to: TODAY };
const on = (day: number, hour = 10): Date => new Date(Date.UTC(2031, 2, day, hour));

let app: TestApp;
let owner: SignedIn;
interface Title {
  id: string;
  episodes: string[];
  page: string;
}
let first: Title;
let second: Title;

beforeAll(async () => {
  app = await TestApp.start();
  app.clock.set(on(1));
  // Two titles of the catalog with the short ids that `catalog` gives them.
  first = await title('Первый', '01a291e5-71ac-7536-8b36-b4ad08b78f1f', '4bf3rz');
  second = await title('Второй', '01a291e8-a27e-7861-93af-76eff2b5fa26', 'sbbyh6');

  // 1. From a clip: watched to the end, met the closed episode, opened it by an ad as a guest.
  const one = await guest(on(10));
  await touch({ guestSessionId: one }, on(10), { page: first.page, source: 'tiktok', campaign: 'clip-1' });
  await watch({ guestSessionId: one }, first, 1, { completed: true });
  await event({ guestSessionId: one }, 'locked_episode_view', first, 2);
  await guestAd(one, first, 2);

  // 2. From the same clip, late in the evening of UTC: started and left.
  const two = await guest(on(10, 20));
  await touch({ guestSessionId: two }, on(10, 20), {
    page: first.page,
    source: 'tiktok',
    campaign: 'clip-1',
  });
  await watch({ guestSessionId: two }, first, 1);

  // 3. From another clip, an account a day later without keeping the guest data, coins, and a payment.
  const three = await guest(on(10));
  await touch({ guestSessionId: three }, on(10), { page: first.page, source: 'tiktok', campaign: 'clip-2' });
  await watch({ guestSessionId: three }, first, 1, { completed: true });
  const buyer = await user(on(11));
  await event({ userId: buyer, guestSessionId: three }, 'signup_completed', null, null, on(11));
  await event({ userId: buyer }, 'locked_episode_view', first, 2, on(11));
  await coins(buyer, first, 2);
  await order(buyer);
  await payment(buyer, 'COIN_PACK');

  // 4. Typed the address, kept the guest data in a new account, made an order and did not pay it.
  const four = await user(on(12));
  const kept = await guest(on(11), { mergedIntoUserId: four, mergedAt: on(12), status: 'MERGED' });
  await touch({ guestSessionId: kept }, on(11), { page: '/ru' });
  await watch({ userId: four }, second, 1);
  await event({ userId: four }, 'series_view', first, null, on(12));
  await order(four);

  // 5. An account of the phone app, nothing known about the way here. The test ad, the test order, the sandbox payment
  //    and the renewal are no steps.
  const five = await user(on(12));
  await watch({ userId: five }, second, 1, { completed: true });
  await event({ userId: five }, 'locked_episode_view', second, 2);
  await event({ userId: five }, 'locked_episode_view', first, 2, on(12), true);
  await order(five, true);
  await payment(five, 'COIN_PACK', true);
  await payment(five, 'SUBSCRIPTION_RENEWAL');

  // 6. Opened a page and left.
  await guest(on(12));

  // 7. From a search. A clip two hours later does not change where the person came from; a machine-like view is no start.
  const seven = await guest(on(12));
  await touch({ guestSessionId: seven }, on(12), { page: '/ru/discover', referrer: 'google.com' });
  await touch({ guestSessionId: seven }, on(12, 12), { page: second.page, source: 'tiktok' });
  await watch({ guestSessionId: seven }, first, 1, { suspicionReason: 'IMPOSSIBLE_SPEED', completed: true });

  // 8. Came unnoticed, and three days later through a link: the link did not bring this person.
  const eight = await guest(on(11));
  await touch({ guestSessionId: eight }, on(14), { page: '/ru', source: 'instagram' });

  // ---- nobody below may be counted ----
  app.clock.set(on(11));
  const staff = await app.make.staff('content_manager');
  await touch({ userId: staff.user.id }, on(11), { page: first.page, source: 'tiktok' });
  await watch({ userId: staff.user.id }, first, 1, { completed: true });
  await payment(staff.user.id, 'COIN_PACK');
  // The browser of that colleague before the sign-in, and the phone of a tester.
  await guest(on(11), { deviceId: await device(staff.user.id) });
  const tester = await user(on(11), true);
  await guest(on(11), { deviceId: await device(tester) });
  await touch({ userId: tester }, on(11), { page: first.page, source: 'tiktok', isTest: true });
  await watch({ userId: tester }, first, 1, { completed: true });
  await order(tester, true);
  // A crawler that runs scripts.
  await touch({ guestSessionId: await guest(on(12)) }, on(12), { page: first.page, isBot: true });
  // Known since long ago: an account in a new browser, and a guest of last week who comes back through a clip.
  const known = await user(on(2));
  await guest(on(12), { mergedIntoUserId: known, mergedAt: on(12), status: 'MERGED' });
  const old = await guest(on(3));
  await touch({ guestSessionId: old }, on(12), { page: first.page, source: 'tiktok' });
  await watch({ guestSessionId: old }, first, 1);

  // Without consent: two visits and a preview robot.
  await touch({}, on(11), { page: first.page, source: 'tiktok' });
  await touch({}, on(12), { page: '/ru' });
  await touch({}, on(12), { page: first.page, source: 'tiktok', isBot: true });
  app.clock.set(on(15, 12));
  owner = await app.make.staff('owner');
});
afterAll(() => app.close());

const report = (query: object = {}): Promise<AnalyticsViewerFunnel> =>
  owner.client.call(api.getViewerFunnel, { query: { ...PERIOD, ...query } });
/** visitors, started, finished, closed, opened, by ad, by coins, account, order, paid */
const line = (row: AnalyticsViewerFunnel['total']) => [
  row.visitors,
  row.startedFirst,
  row.finishedFirst,
  row.reachedLocked,
  row.opened,
  row.openedByAd,
  row.openedByCoins,
  row.signedUp,
  row.startedPayment,
  row.paid,
];
const lines = ({ rows }: AnalyticsViewerFunnel) => rows.map((row) => [row.key, ...line(row)]);
const TOTAL = [8, 5, 3, 3, 2, 1, 1, 3, 2, 1];

describe('the funnel of new people', () => {
  it('counts every person once, on the day of the first visit', async () => {
    const answer = await report();
    expect(line(answer.total)).toEqual(TOTAL);
    expect(lines(answer)).toEqual([
      ['2031-03-12', 3, 1, 1, 1, 0, 0, 0, 1, 0, 0],
      ['2031-03-11', 2, 1, 0, 0, 0, 0, 0, 1, 1, 0],
      ['2031-03-10', 3, 3, 2, 2, 2, 1, 1, 1, 1, 1],
    ]);
    expect(answer.unlinkedVisits).toBe(2);
    expect(answer.meta).toMatchObject({ ...PERIOD, includesTest: false, money: 'SHOWN' });
  });

  it('uses the days of the reader', async () => {
    // 20:00 UTC on the 10th is already the 11th in Bishkek.
    const answer = await report({ timeZone: 'Asia/Bishkek' });
    expect(answer.rows.map(({ key, visitors }) => [key, visitors])).toEqual([
      ['2031-03-12', 3],
      ['2031-03-11', 3],
      ['2031-03-10', 2],
    ]);
  });

  it('names the first source, and says when it is not known', async () => {
    const answer = await report({ groupBy: 'SOURCE' });
    expect(line(answer.total)).toEqual(TOTAL);
    expect(lines(answer)).toEqual([
      ['tiktok', 3, 3, 2, 2, 2, 1, 1, 1, 1, 1],
      ['unknown', 3, 1, 1, 1, 0, 0, 0, 1, 0, 0],
      ['direct', 1, 1, 0, 0, 0, 0, 0, 1, 1, 0],
      ['google.com', 1, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    ]);
    expect(lines(await report({ groupBy: 'CAMPAIGN' })).map((row) => row.slice(0, 2))).toEqual([
      [null, 5],
      ['clip-1', 2],
      ['clip-2', 1],
    ]);
  });

  it('counts the steps of each title apart', async () => {
    const answer = await report({ groupBy: 'SERIES' });
    expect(line(answer.total)).toEqual(TOTAL);
    expect(answer.rows.map((row) => [row.label, ...line(row)])).toEqual([
      // Three from the clips, the one who looked at the page, and the one with the machine-like view.
      ['Первый', 5, 3, 2, 2, 2, 1, 1, 2, 2, 1],
      // The two who watched it, and the one whose second visit was a clip about it.
      ['Второй', 3, 2, 1, 1, 0, 0, 0, 2, 1, 0],
      [null, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    ]);
    expect(answer.rows.map(({ key }) => key)).toEqual([first.id, second.id, null]);
  });

  it('answers for one title and one source by day', async () => {
    const answer = await report({ seriesId: first.id, source: 'TikTok' });
    expect(lines(answer)).toEqual([['2031-03-10', 3, 3, 2, 2, 2, 1, 1, 1, 1, 1]]);
    expect(answer.unlinkedVisits).toBe(1);
    expect((await report({ seriesId: second.id })).total).toMatchObject({ visitors: 3, startedFirst: 2 });
  });

  it('is empty where nobody came', async () => {
    const answer = await report({ from: '2031-03-14', to: TODAY });
    expect(line(answer.total)).toEqual(Array(10).fill(0));
    expect(answer.rows).toEqual([]);
  });

  it('shows testers and test rows only on request, and staff never', async () => {
    const { total, meta } = await report({ includeTest: true });
    // The tester, who is one person with the phone before the sign-in; the test order and the test payment of the fifth
    // person.
    expect(meta.includesTest).toBe(true);
    expect(total).toMatchObject({ visitors: 9, startedFirst: 6, signedUp: 4, startedPayment: 4, paid: 2 });
  });

  it('refuses days whose guests are deleted already', async () => {
    const refused = await owner.client.fail(api.getViewerFunnel, {
      query: { from: '2030-11-01', to: '2031-01-15' },
    });
    expect(refused).toMatchObject({ status: 422, code: 'VALIDATION_FAILED' });
  });

  it('needs the right to read viewer analytics, and hides who paid without the right to finance', async () => {
    // Only the owner has it at first; the matrix lets the owner give it to a role.
    const [role, permission] = await Promise.all([
      app.prisma.role.findFirstOrThrow({ where: { key: 'marketing_manager' } }),
      app.prisma.permission.findFirstOrThrow({ where: { key: { startsWith: 'analytics.platform.read' } } }),
    ]);
    await app.prisma.rolePermission.create({ data: { roleId: role.id, permissionId: permission.id } });
    const marketing = await app.make.staff('marketing_manager');
    const answer = await marketing.client.call(api.getViewerFunnel, { query: PERIOD });
    expect(answer.total).toMatchObject({ visitors: 8, signedUp: 3, startedPayment: null, paid: null });
    expect(answer.rows[0]).toMatchObject({ startedPayment: null, paid: null });
    expect(answer.meta.money).toBe('NOT_PERMITTED');
    const support = await app.make.staff('support_agent');
    expect((await support.client.fail(api.getViewerFunnel, { query: PERIOD })).status).toBe(403);
    const viewer = await app.make.signedIn();
    expect((await viewer.client.fail(api.getViewerFunnel, { query: PERIOD })).status).toBe(403);
  });
});

/** Everything here goes through the API like a browser, each story on a day of its own. */
describe('a person in the browser', () => {
  const CLIP = { utmSource: 'TikTok', utmMedium: 'clip', utmCampaign: 'clip-9' };
  const PHONE = 'Mozilla/5.0 (Linux; Android 15; Pixel 7) Chrome/140.0 Mobile Safari/537.36';
  let day = 0;
  beforeEach(() => app.clock.set(new Date(Date.UTC(2031, 3, ++day, 10))));

  async function visit(countryCode: string, userAgent = PHONE) {
    const client = app.client({ countryCode });
    const session = await client.call(auth.createGuestSession, { body: {} });
    client.guestToken = session.token;
    const landing = { landingPath: first.page, ...CLIP, visitId: randomUUID() };
    const land = () =>
      client.call(marketing.recordLanding, { body: landing, headers: { 'User-Agent': userAgent } });
    await land();
    app.clock.advance(HOUR / 60);
    return { client, id: session.id, land };
  }
  const PASSWORD = 'a long enough passphrase 7';
  async function register(client: TestClient): Promise<string> {
    const email = `${randomUUID()}@example.test`;
    const { requiredDocuments } = await client.call(auth.config);
    await client.call(auth.register, {
      body: {
        email,
        password: PASSWORD,
        birthMonth: '1990-05',
        acceptedDocuments: requiredDocuments,
        marketingEmailOptIn: false,
      },
    });
    return email;
  }
  async function today(): Promise<{ visitors: number; signedUp: number; unlinked: number; from: unknown[] }> {
    const date = app.clock.now().toISOString().slice(0, 10);
    const reader = await app.make.staff('owner');
    const { total, rows, unlinkedVisits } = await reader.client.call(api.getViewerFunnel, {
      query: { from: date, to: date, groupBy: 'SOURCE' },
    });
    const { visitors, signedUp } = total;
    return { visitors, signedUp, unlinked: unlinkedVisits, from: rows.map(({ key }) => key) };
  }

  it('is nobody new when an account signs in from another browser, with nothing to keep', async () => {
    const email = await register((await visit('KG')).client);
    expect(await today()).toEqual({ visitors: 1, signedUp: 1, unlinked: 0, from: ['tiktok'] });
    app.clock.advance(20 * DAY);
    const { client } = await visit('KG');
    expect(await today()).toMatchObject({ visitors: 1 });
    await client.call(auth.login, { body: { email, password: PASSWORD } });
    expect(await today()).toEqual({ visitors: 0, signedUp: 0, unlinked: 0, from: [] });
    // Signed out again, with a new guest session in the same browser.
    const { deviceId } = await app.prisma.guestSession.findFirstOrThrow({ orderBy: { createdAt: 'desc' } });
    await guest(app.clock.now(), { deviceId });
    expect(await today()).toMatchObject({ visitors: 0 });
  });

  it('is one person without a consent to statistics too, before and after the sign-up', async () => {
    const { client, id } = await visit('DE');
    // The visit is not one more person: it is the link of somebody whose source stays unknown.
    expect(await today()).toEqual({ visitors: 1, signedUp: 0, unlinked: 1, from: ['unknown'] });
    await watch({ guestSessionId: id }, first, 1, { startedAt: app.clock.now() });
    await register(client);
    expect(await today()).toEqual({ visitors: 1, signedUp: 1, unlinked: 1, from: ['unknown'] });
    const date = app.clock.now().toISOString().slice(0, 10);
    const reader = await app.make.staff('owner');
    const { total } = await reader.client.call(api.getViewerFunnel, { query: { from: date, to: date } });
    expect(total).toMatchObject({ visitors: 1, startedFirst: 1, signedUp: 1 });
  });

  it('is counted by the link once statistics are allowed, and the visit is no longer without consent', async () => {
    const { client, land } = await visit('DE');
    await client.call(users.recordConsents, {
      body: { source: 'SETTINGS', consents: [{ purpose: 'ANALYTICS', granted: true }] },
    });
    await land();
    expect(await today()).toEqual({ visitors: 1, signedUp: 0, unlinked: 0, from: ['tiktok'] });
  });

  it('is no robot, and nobody of the team', async () => {
    await visit('DE', 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html) Chrome/120');
    await visit('KG', 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html) Chrome/120');
    expect(await today()).toEqual({ visitors: 0, signedUp: 0, unlinked: 0, from: [] });
    await visit('KG', 'Mozilla/5.0 (Linux; Android 13; CUBOT P80) Chrome/120 Mobile Safari/537.36');
    expect(await today()).toEqual({ visitors: 1, signedUp: 0, unlinked: 0, from: ['tiktok'] });
    const colleague = await app.make.staff('content_manager');
    colleague.client.countryCode = 'DE';
    await colleague.client.call(marketing.recordLanding, { body: { landingPath: '/ru', ...CLIP } });
    expect(await today()).toMatchObject({ visitors: 1, unlinked: 0 });
  });

  it('opened a closed episode also with a plan', async () => {
    const date = app.clock.now().toISOString().slice(0, 10);
    const [buyer, tester] = [await user(app.clock.now()), await user(app.clock.now(), true)];
    for (const userId of [buyer, tester])
      for (const episode of [2, 3])
        await watch({ userId }, second, episode, { accessSource: 'PREMIUM', startedAt: app.clock.now() });
    // A machine-like view opens nothing.
    const fast = { accessSource: 'PREMIUM', suspicionReason: 'IMPOSSIBLE_SPEED' } as const;
    await watch({ userId: await user(app.clock.now()) }, second, 2, fast);
    const reader = await app.make.staff('owner');
    const report = async (query: object) =>
      (await reader.client.call(api.getViewerFunnel, { query: { from: date, to: date, ...query } })).total;
    const byPlan = { reachedLocked: 1, opened: 1, openedByPlan: 1, openedByAd: 0, openedByCoins: 0 };
    expect(await report({})).toMatchObject({ visitors: 2, startedFirst: 0, ...byPlan });
    expect(await report({ seriesId: second.id })).toMatchObject(byPlan);
    expect(await report({ includeTest: true })).toMatchObject({ opened: 2, openedByPlan: 2 });
  });
});

// ---- the records behind the stories --------------------------------------------------------------

type Owner = { userId?: string; guestSessionId?: string };

async function title(name: string, id: string, code: string): Promise<Title> {
  await app.prisma.series.create({
    data: {
      id,
      slug: `vf-${randomUUID().slice(0, 8)}`,
      contentType: 'SERIES',
      originalLanguageCode: 'ru',
      translations: { create: { languageCode: 'ru', title: name } },
    },
  });
  const episodes: string[] = [];
  for (let n = 1; n <= 3; n++) {
    const episode = await app.prisma.episode.create({
      data: {
        seriesId: id,
        episodeNumber: n,
        sequenceIndex: n,
        originalLanguageCode: 'ru',
        durationMs: 60_000,
      },
    });
    episodes.push(episode.id);
  }
  // As a browser reports it: the letters of the title are percent signs there.
  return { id, episodes, page: `/ru/series/${encodeURIComponent(name.toLowerCase())}-${code}/ep/1` };
}

async function guest(
  createdAt: Date,
  change: Partial<Prisma.GuestSessionUncheckedCreateInput> = {},
): Promise<string> {
  const { id } = await app.prisma.guestSession.create({
    data: {
      tokenHash: randomUUID().replaceAll('-', '').padEnd(64, '0'),
      platform: 'WEB',
      createdAt,
      expiresAt: addMs(createdAt, 90 * DAY),
      ...change,
    },
  });
  return id;
}

async function user(createdAt: Date, isTestAccount = false): Promise<string> {
  app.clock.set(createdAt);
  return (await app.make.user({ data: { isTestAccount } })).id;
}

/** A browser in which this account was signed in. The link stays when the session is over and deleted. */
async function device(userId: string): Promise<string> {
  const { id } = await app.prisma.device.create({
    data: { installIdHash: randomUUID().replaceAll('-', '').repeat(2), platform: 'WEB' },
  });
  await app.prisma.deviceAccountLink.create({ data: { deviceId: id, userId } });
  return id;
}

async function touch(
  who: Owner,
  occurredAt: Date,
  visit: {
    page: string;
    source?: string;
    campaign?: string;
    referrer?: string;
    isBot?: boolean;
    isTest?: boolean;
  },
): Promise<void> {
  const linked = who.userId ?? who.guestSessionId;
  await app.prisma.attributionTouch.create({
    data: {
      ...who,
      occurredAt,
      channel: 'OTHER',
      visitorKey: linked ? linked.replaceAll('-', '').repeat(2) : null,
      landingPath: visit.page,
      utmSource: visit.source,
      utmMedium: visit.source && 'clip',
      utmCampaign: visit.campaign,
      referrerHost: visit.referrer,
      isBot: visit.isBot,
      isTest: visit.isTest,
    },
  });
}

async function watch(
  who: Owner,
  { id, episodes }: Title,
  episode: number,
  change: Partial<Prisma.WatchHistoryUncheckedCreateInput> = {},
): Promise<void> {
  await app.prisma.watchHistory.create({
    data: {
      ...who,
      seriesId: id,
      episodeId: episodes[episode - 1]!,
      accessSource: 'FREE',
      startedAt: on(12, 11),
      ...change,
    },
  });
}

async function event(
  who: Owner,
  eventName: string,
  about: Title | null,
  episode: number | null,
  occurredAt = on(12, 11),
  isTest = false,
): Promise<void> {
  await app.prisma.analyticsEvent.create({
    data: {
      ...who,
      occurredAt,
      eventName,
      actorType: who.userId ? 'USER' : 'GUEST',
      seriesId: about?.id,
      episodeId: about && episode ? about.episodes[episode - 1] : null,
      isTest,
    },
  });
}

async function guestAd(guestSessionId: string, { id, episodes }: Title, episode: number): Promise<void> {
  const key = randomUUID();
  const { id: policyId } = await app.prisma.rewardedUnlockPolicy.findFirstOrThrow({
    where: { retiredAt: null },
  });
  await app.prisma.guestAdUnlock.create({
    data: {
      guestSessionId,
      deviceId: randomUUID(),
      platform: 'WEB',
      network: 'ADMOB',
      placementId: randomUUID(),
      adUnitId: key,
      scope: 'EPISODE',
      seriesId: id,
      episodeId: episodes[episode - 1]!,
      requestedEpisodeId: episodes[episode - 1]!,
      status: 'UNLOCKED',
      policyId,
      dailyLimit: 15,
      idempotencyKey: key,
      unlockedAt: on(12),
      rewardDay: on(12, 0),
      expiresAt: on(12, 13),
      isTest: false,
    },
  });
}

/** An unlock for coins as `wallet` books it: the operation, then the unlock. */
async function coins(userId: string, { id, episodes }: Title, episode: number): Promise<void> {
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
          episodeId: episodes[episode - 1]!,
          seriesId: id,
          source: 'COINS',
          coinsSpent: 40,
          priceSnapshot: 40,
          operationId: operation.id,
        },
      });
    }),
  );
}

async function order(userId: string, isTest = false): Promise<void> {
  const product = await app.prisma.product.findFirstOrThrow();
  const key = randomUUID();
  await app.prisma.checkoutSession.create({
    data: {
      userId,
      productId: product.id,
      purpose: 'COIN_PACK',
      provider: 'GATEWAY',
      providerKey: 'bank',
      merchantReference: key,
      platform: 'WEB',
      amountMinor: 9900,
      currency: 'KGS',
      idempotencyKey: key,
      requestHash: key.replaceAll('-', '').repeat(2),
      createdAt: on(12),
      expiresAt: addMs(on(12), HOUR),
      isTest,
    },
  });
}

async function payment(
  userId: string,
  kind: 'COIN_PACK' | 'SUBSCRIPTION_RENEWAL',
  isTest = false,
): Promise<void> {
  const when = on(12);
  await app.prisma.payment.create({
    data: {
      userId,
      provider: 'GATEWAY',
      providerKey: 'bank',
      kind,
      providerTransactionId: randomUUID(),
      status: 'COMPLETED',
      environment: isTest ? 'SANDBOX' : 'PRODUCTION',
      isTest,
      settlementStatus: isTest ? 'NOT_EXPECTED' : 'PENDING',
      authorizedAt: when,
      capturedAt: when,
      verifiedAt: when,
      grossMinor: 9900,
      netMinor: 9900,
      currency: 'KGS',
      purchasedAt: when,
    },
  });
}
