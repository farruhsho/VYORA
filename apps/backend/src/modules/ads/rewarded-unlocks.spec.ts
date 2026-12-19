import './forty-connections.fixture-spec';
import { routes, type AccessDecision, type AccessOffer, type AdSessionCreated } from '@platform/contracts';
import { randomUUID } from 'node:crypto';
import { TestApp, type SignedIn } from '../../../test/harness';
import { SettingsService } from '../../kernel/settings/settings.service';
import { DAY, HOUR, MINUTE, SECOND, addMs, dateInZone, iso } from '../../kernel/util/time';
import { actorOf, makeTitle, type TestTitle } from '../access/titles.fixture-spec';
import { DevicesService } from '../auth/devices.service';
import { AdmobVerifier } from './admob';
import { AdsModule } from './ads.module';
import { AdsService } from './ads.service';
import {
  COUNTRY,
  atOnce,
  callbackOf,
  counterOf,
  deliver,
  enableAdmob,
  httpChannel,
  serviceChannel,
  signedQuery,
  unlocksOf,
  viewer,
  withTestKeys,
  type Channel,
  type Forgery,
} from './ads.fixture-spec';
import type { NewRewardPolicy } from './ads.types';
import { RewardPoliciesService } from './reward-policies.service';
import { RewardedUnlocksService } from './rewarded-unlocks.service';

const { playback, wallet, auth, users } = routes;

let app: TestApp;

beforeAll(async () => {
  app = await TestApp.start({ imports: [AdsModule], override: withTestKeys });
  await enableAdmob(app, 'ANDROID');
  await enableAdmob(app, 'IOS');
});
afterAll(() => app.close());

/** Every episode is locked; one verified ad opens one episode for 72 hours (the default rules). */
const title = (episodes: number, series = {}): Promise<TestTitle> =>
  makeTitle(app, { episodes, series: { freeEpisodeCount: 0, ...series } });

const accessOf = async (person: SignedIn, episodeId: string): Promise<AccessDecision> =>
  (await person.client.call(playback.getEpisodeAccess, { params: { episodeId } })).decision;

const adOffer = (decision: AccessDecision) =>
  'offers' in decision
    ? (decision.offers.find((offer) => offer.type === 'REWARDED_AD') as
        Extract<AccessOffer, { type: 'REWARDED_AD' }> | undefined)
    : undefined;

/** Start, show and prove one ad; the answer of the session afterwards. */
async function unlock(channel: Channel, person: SignedIn, episodeId: string) {
  const session = await channel.start(person, episodeId);
  await channel.report(person, session.id, 'SHOWN');
  await channel.prove(session);
  return channel.session(person, session.id);
}

/** A new session of the same person: moving the clock ends the access token of the old one. */
const signInAgain = (person: SignedIn): Promise<SignedIn> =>
  app.make.signIn(person.user, { countryCode: COUNTRY, platform: person.client.platform });

/** Proofs that arrived at once are processed by several workers at the same time, as in production. */
const processAtOnce = async (workers = 6) => {
  const runs = await Promise.all(Array.from({ length: workers }, () => app.jobs.drain(['webhooks.process'])));
  expect(runs.flatMap(({ failed }) => failed)).toEqual([]);
};

/** The owner moves the zone whose midnight starts a reward day (null: the platform zone, UTC here). */
const setZone = (zone: string | null) =>
  app.asSystem(() =>
    app.prisma.inTransaction((tx) =>
      app.get(SettingsService).set(tx, 'rewards.unlock.reset_time_zone', zone, {
        reasonCode: 'TEST',
        reasonText: 'Reward days of a test',
      }),
    ),
  );

/** A rule of rewarded unlocks for one country, published as the owner publishes it (A20). */
async function publish(rule: Pick<NewRewardPolicy, 'countryCode' | 'dailyLimit'> & Partial<NewRewardPolicy>) {
  const owner = await app.make.staff('owner');
  await app.asSystem(() =>
    app.prisma.inTransaction((tx) =>
      app.get(RewardPoliciesService).publish(
        tx,
        {
          platform: null,
          isEnabled: true,
          weeklyLimit: null,
          titleDailyLimit: null,
          cooldownSeconds: 0,
          minAccountAgeHours: 0,
          requireVerifiedEmail: false,
          maxRiskScore: 69,
          allowedScopes: ['EPISODE', 'FILM'],
          durationMode: 'PERIOD',
          durationHours: 72,
          fixedEndAt: null,
          createdById: owner.user.id,
          ...rule,
        },
        { reasonCode: 'TEST', reasonText: 'A rule for a test of the limits' },
      ),
    ),
  );
}

async function unlockAll(channel: Channel, person: SignedIn, episodeIds: readonly string[]) {
  const done = [];
  for (const episodeId of episodeIds) done.push(await unlock(channel, person, episodeId));
  return done;
}

describe.each([['service'], ['http']] as const)('rewarded unlocks through the %s', (name) => {
  const channel = (): Channel => (name === 'service' ? serviceChannel(app) : httpChannel(app));

  it('[B6-01] opens the episode for 72 hours after the first verified ad, 14 remaining (TV-35)', async () => {
    const person = await viewer(app);
    const { id: seriesId, episodes } = await title(2);
    const episode = episodes[0]!;
    expect(adOffer(await accessOf(person, episode.id))).toMatchObject({
      scope: 'EPISODE',
      duration: { mode: 'PERIOD', hours: 72 },
      quota: { dailyLimit: 15, usedToday: 0, remainingToday: 15 },
      blockedBy: null,
    });

    const now = app.clock.now();
    const done = await unlock(channel(), person, episode.id);
    expect(done.unlock).toMatchObject({
      status: 'UNLOCKED',
      scope: 'EPISODE',
      episodeId: episode.id,
      failureCode: null,
      quota: { usedToday: 1, remainingToday: 14 },
      accessUntil: iso(addMs(now, 72 * HOUR)),
    });
    expect(done.status).toBe('CREDITED');
    const [row] = await unlocksOf(app, person.user);
    expect(row).toMatchObject({ counterBefore: 0, counterAfter: 1, verificationState: 'VERIFIED' });
    expect(await accessOf(person, episode.id)).toEqual({
      status: 'ALLOW',
      source: 'AD_UNLOCK',
      until: iso(addMs(now, 72 * HOUR)),
    });
    expect(
      await person.client.call(playback.createPlaybackToken, { params: { episodeId: episode.id }, body: {} }),
    ).toMatchObject({ episodeId: episode.id, accessSource: 'AD_UNLOCK' });
    // The other episode stays locked: one ad, one episode.
    expect((await accessOf(person, episodes[1]!.id)).status).toBe('LOCKED');
    expect(await counterOf(app, person.user)).toMatchObject([{ used: 1, dailyLimit: 15 }]);
    const events = await app.prisma.analyticsEvent.findMany({
      where: {
        userId: person.user.id,
        eventName: { in: ['reward_verified', 'reward_credited', 'episode_unlocked'] },
      },
      orderBy: { eventName: 'asc' },
    });
    expect(events.map(({ eventName, properties }) => [eventName, properties])).toEqual([
      [
        'episode_unlocked',
        {
          seriesId,
          episodeId: episode.id,
          source: 'REWARDED_AD',
          scope: 'EPISODE',
          coinsSpent: 0,
          auto: false,
        },
      ],
      [
        'reward_credited',
        expect.objectContaining({ adSessionId: done.id, purpose: 'CONTENT_UNLOCK', coins: 0 }),
      ],
      ['reward_verified', expect.objectContaining({ adSessionId: done.id, provider: 'ADMOB' })],
    ]);
  });

  it('[B6-02] gives the fifteenth unlock and leaves none for the day (TV-36)', async () => {
    const person = await viewer(app);
    const { episodes } = await title(15);
    const done = await unlockAll(
      channel(),
      person,
      episodes.map(({ id }) => id),
    );
    expect(done.map(({ unlock: u }) => u?.status)).toEqual(Array(15).fill('UNLOCKED'));
    expect(done[14]!.unlock!.quota).toMatchObject({ usedToday: 15, remainingToday: 0 });
    const last = (await unlocksOf(app, person.user)).find(
      (row) => row.requestedEpisodeId === episodes[14]!.id,
    );
    expect(last).toMatchObject({ counterBefore: 14, counterAfter: 15, status: 'UNLOCKED' });
    expect(await counterOf(app, person.user)).toMatchObject([{ used: 15 }]);
  });

  it('[B6-03] refuses the sixteenth at the start, and a proof that still arrives opens nothing (TV-36)', async () => {
    const person = await viewer(app);
    const { episodes } = await title(17);
    await unlockAll(
      channel(),
      person,
      episodes.slice(0, 14).map(({ id }) => id),
    );
    // Two ads started at 14: the second replaces the first, whose proof may still arrive (BR-507).
    const first = await channel().start(person, episodes[14]!.id);
    const second = await channel().start(person, episodes[15]!.id);
    await channel().prove(second);
    const refused = await channel().refusal(person, episodes[16]!.id);
    expect(refused).toMatchObject({
      status: 429,
      code: 'REWARD_LIMIT_REACHED',
      details: { period: 'DAY', limit: 15, used: 15 },
    });
    expect(adOffer(await accessOf(person, episodes[16]!.id))).toMatchObject({ blockedBy: 'LIMIT_DAILY' });

    await channel().prove(first);
    expect((await channel().session(person, first.id)).unlock).toMatchObject({
      status: 'REJECTED',
      failureCode: 'LIMIT_REACHED',
    });
    expect((await accessOf(person, episodes[14]!.id)).status).toBe('LOCKED');
    expect(await counterOf(app, person.user)).toMatchObject([{ used: 15 }]);
    expect(
      await app.prisma.rewardedUnlock.count({ where: { userId: person.user.id, status: 'UNLOCKED' } }),
    ).toBe(15);
  });

  it('[B6-04] starts a new day at the reset with 15 again', async () => {
    const person = await viewer(app);
    const { episodes } = await title(16);
    await unlockAll(
      channel(),
      person,
      episodes.slice(0, 15).map(({ id }) => id),
    );
    const refused = await channel().refusal(person, episodes[15]!.id);
    const resetsAt = new Date((refused.details as { resetsAt: string }).resetsAt);

    app.clock.set(addMs(resetsAt, -SECOND));
    const later = await signInAgain(person);
    expect((await channel().refusal(later, episodes[15]!.id)).code).toBe('REWARD_LIMIT_REACHED');
    app.clock.set(resetsAt);
    const done = await unlock(channel(), later, episodes[15]!.id);
    expect(done.unlock).toMatchObject({ status: 'UNLOCKED', quota: { usedToday: 1, remainingToday: 14 } });
    expect((await counterOf(app, person.user)).map(({ used }) => used)).toEqual([15, 1]);
  });

  it('[B6-05] resets at midnight of Asia/Bishkek, 18:00 UTC (TV-37)', async () => {
    await setZone('Asia/Bishkek');
    try {
      const now = app.clock.now().getTime();
      let boundary = Math.floor(now / DAY) * DAY + 18 * HOUR;
      while (boundary - 7 * HOUR < now) boundary += DAY;
      app.clock.set(new Date(boundary - 6 * HOUR));
      const person = await viewer(app);
      const { episodes } = await title(16);
      await unlockAll(
        channel(),
        person,
        episodes.slice(0, 15).map(({ id }) => id),
      );

      app.clock.set(new Date(boundary - SECOND));
      const evening = await signInAgain(person);
      expect(await channel().refusal(evening, episodes[15]!.id)).toMatchObject({
        status: 429,
        details: { resetsAt: iso(new Date(boundary)) },
      });
      app.clock.set(new Date(boundary));
      const session = await channel().start(evening, episodes[15]!.id);
      expect(session.unlock!.quota).toMatchObject({ usedToday: 0, remainingToday: 15 });
    } finally {
      await setZone(null);
    }
  });

  it('[B6-06] unlocks exactly 15 of 40 proofs completed on 40 connections at the same moment (TV-39)', async () => {
    const person = await viewer(app);
    const { episodes } = await title(40);
    // Each start replaces the one before; a proof signed in time still completes it (BR-507).
    const sessions: AdSessionCreated[] = [];
    for (const episode of episodes) sessions.push(await serviceChannel(app).start(person, episode.id));
    if (name === 'http') {
      const answers = await Promise.all(
        sessions.map((session) => deliver(app, signedQuery(callbackOf(app, session)))),
      );
      expect(answers.map(({ status }) => status)).toEqual(Array(40).fill(200));
      await atOnce(person.user.id, 40, () => processAtOnce(40));
    } else {
      await atOnce(person.user.id, 40, () =>
        Promise.all(sessions.map((session) => channel().prove(session))),
      );
    }

    const rows = await unlocksOf(app, person.user);
    const unlocked = rows.filter(({ status }) => status === 'UNLOCKED');
    expect(unlocked).toHaveLength(15);
    expect(unlocked.map(({ counterAfter }) => counterAfter).sort((a, b) => a! - b!)).toEqual(
      Array.from({ length: 15 }, (_, index) => index + 1),
    );
    expect(
      rows.filter(({ status, failureCode }) => status === 'REJECTED' && failureCode === 'LIMIT_REACHED'),
    ).toHaveLength(25);
    expect(await counterOf(app, person.user)).toMatchObject([{ used: 15 }]);
  });

  it('[B6-07] counts one slot for the same provider event sent 40 times (TV-40)', async () => {
    const person = await viewer(app);
    const { episodes } = await title(1);
    const session = await channel().start(person, episodes[0]!.id);
    const callback = callbackOf(app, session);
    if (name === 'http') {
      const query = signedQuery(callback);
      const answers = await Promise.all(Array.from({ length: 40 }, () => deliver(app, query)));
      expect(answers.map(({ status }) => status)).toEqual(Array(40).fill(200));
      expect(
        await app.prisma.webhookEvent.count({
          where: { source: 'ADMOB_SSV', providerEventId: callback.transactionId! },
        }),
      ).toBe(1);
      await processAtOnce();
    } else {
      const proof = {
        network: 'ADMOB' as const,
        providerEventId: callback.transactionId!,
        adSessionId: session.id,
        userId: person.user.id,
        adUnit: callback.adUnit!,
        occurredAt: callback.timestamp,
        isTest: true,
      };
      const outcomes = await atOnce(person.user.id, 40, () =>
        Promise.all(
          Array.from({ length: 40 }, () =>
            app.asSystem(() => app.get(RewardedUnlocksService).complete(proof)),
          ),
        ),
      );
      expect(outcomes.filter(({ outcome }) => outcome === 'UNLOCKED')).toHaveLength(1);
      expect(outcomes.filter(({ outcome }) => outcome === 'ALREADY_DONE')).toHaveLength(39);
    }
    expect((await channel().session(person, session.id)).unlock!.status).toBe('UNLOCKED');
    expect(await counterOf(app, person.user)).toMatchObject([{ used: 1 }]);
  });

  it('[B6-09] keeps the slot and the lock after a failed ad', async () => {
    const person = await viewer(app);
    const { episodes } = await title(1);
    const episodeId = episodes[0]!.id;
    const dismissed = await channel().start(person, episodeId);
    await channel().report(person, dismissed.id, 'SHOWN');
    expect((await channel().report(person, dismissed.id, 'DISMISSED')).unlock).toMatchObject({
      status: 'FAILED',
      failureCode: 'AD_DISMISSED',
      quota: { usedToday: 0, remainingToday: 15 },
    });
    const empty = await channel().start(person, episodeId);
    expect((await channel().report(person, empty.id, 'NO_FILL')).unlock).toMatchObject({
      status: 'FAILED',
      failureCode: 'AD_NOT_AVAILABLE',
    });
    expect((await accessOf(person, episodeId)).status).toBe('LOCKED');
    expect(await counterOf(app, person.user)).toEqual([]);
    // The person may try again at once.
    expect((await unlock(channel(), person, episodeId)).unlock!.status).toBe('UNLOCKED');
  });

  it('[B6-10] never unlocks a shown ad whose reward was not proven, and ends it after an hour (TV-43)', async () => {
    const person = await viewer(app);
    const { episodes } = await title(1);
    const episodeId = episodes[0]!.id;
    const session = await channel().start(person, episodeId);
    await channel().report(person, session.id, 'SHOWN');
    expect((await channel().report(person, session.id, 'EARNED')).unlock!.status).toBe(
      'VERIFICATION_PENDING',
    );
    expect((await accessOf(person, episodeId)).status).toBe('LOCKED');
    expect(adOffer(await accessOf(person, episodeId))).toMatchObject({ blockedBy: 'ATTEMPT_IN_PROGRESS' });

    app.clock.advance(60 * MINUTE + SECOND);
    expect((await app.jobs.runCron('ads.expire-attempts')).failed).toEqual([]);
    const later = await signInAgain(person);
    const ended = await channel().session(later, session.id);
    expect(ended).toMatchObject({
      status: 'EXPIRED',
      unlock: { status: 'EXPIRED', failureCode: 'VERIFICATION_TIMEOUT', unlockedAt: null },
    });
    expect((await accessOf(later, episodeId)).status).toBe('LOCKED');
    expect(await counterOf(app, person.user)).toEqual([]);
  });

  it('[B6-11] counts the account on every device, platform and address (TV-38)', async () => {
    const phone = await viewer(app);
    const { episodes } = await title(16);
    const tablet = await app.make.signIn(phone.user, { countryCode: COUNTRY, platform: 'ANDROID' });
    const iphone = await app.make.signIn(phone.user, { countryCode: COUNTRY, platform: 'IOS' });
    await unlockAll(
      channel(),
      phone,
      episodes.slice(0, 8).map(({ id }) => id),
    );
    await unlockAll(
      channel(),
      tablet,
      episodes.slice(8, 15).map(({ id }) => id),
    );
    for (const device of [phone, tablet, iphone]) {
      expect(await channel().refusal(device, episodes[15]!.id)).toMatchObject({
        status: 429,
        code: 'REWARD_LIMIT_REACHED',
        details: { used: 15, limit: 15 },
      });
    }
    // A reinstall: a new install id and a new session of the same account.
    const reinstalled = await app.make.signIn(phone.user, { countryCode: COUNTRY, platform: 'ANDROID' });
    expect((await channel().refusal(reinstalled, episodes[15]!.id)).code).toBe('REWARD_LIMIT_REACHED');
    expect(await counterOf(app, phone.user)).toMatchObject([{ used: 15 }]);
  });

  it('[B6-12] keeps the count after a logout and a new login', async () => {
    const person = await viewer(app);
    const { episodes } = await title(16);
    await unlockAll(
      channel(),
      person,
      episodes.slice(0, 15).map(({ id }) => id),
    );
    await person.client.call(auth.logout);
    const again = await app.make.signIn(person.user, { countryCode: COUNTRY, platform: 'ANDROID' });
    expect((await channel().refusal(again, episodes[15]!.id)).code).toBe('REWARD_LIMIT_REACHED');
    const eligibility = await again.client.call(wallet.getAdEligibility, {
      query: { purpose: 'CONTENT_UNLOCK', episodeId: episodes[15]!.id },
    });
    expect(eligibility).toMatchObject({
      isEligible: false,
      reason: 'LIMIT_DAILY',
      quota: { usedToday: 15, remainingToday: 0 },
    });
  });

  it('[B6-14] locks the episode again 72 hours and one second later, and offers the ad again (TV-42)', async () => {
    const person = await viewer(app);
    const { episodes } = await title(1);
    const episodeId = episodes[0]!.id;
    await unlock(channel(), person, episodeId);
    app.clock.advance(72 * HOUR - SECOND);
    const later = await signInAgain(person);
    expect((await accessOf(later, episodeId)).status).toBe('ALLOW');
    app.clock.advance(2 * SECOND);
    const decision = await accessOf(later, episodeId);
    expect(decision.status).toBe('LOCKED');
    expect(adOffer(decision)).toMatchObject({ blockedBy: null });
    expect((await unlock(channel(), later, episodeId)).unlock!.status).toBe('UNLOCKED');
  });

  it('[B6-15] refuses a new ad while the unlock is valid and leaves the counter (TV-41)', async () => {
    const person = await viewer(app);
    const { episodes } = await title(1);
    const episodeId = episodes[0]!.id;
    const done = await unlock(channel(), person, episodeId);
    app.clock.advance(10 * HOUR);
    const later = await signInAgain(person);
    expect(await accessOf(later, episodeId)).toEqual({
      status: 'ALLOW',
      source: 'AD_UNLOCK',
      until: done.unlock!.accessUntil,
    });
    expect(await channel().refusal(later, episodeId)).toMatchObject({
      status: 409,
      code: 'ALREADY_ENTITLED',
      details: { until: done.unlock!.accessUntil },
    });
    expect(await counterOf(app, person.user)).toMatchObject([{ used: 1 }]);
  });

  it('opens a film whole for 72 hours with one slot (TV-45)', async () => {
    const person = await viewer(app);
    const { id, episodes } = await title(1, { contentType: 'FILM', adUnlockScope: 'FILM' });
    const now = app.clock.now();
    const done = await unlock(channel(), person, episodes[0]!.id);
    expect(done.unlock).toMatchObject({
      status: 'UNLOCKED',
      scope: 'FILM',
      accessUntil: iso(addMs(now, 72 * HOUR)),
    });
    expect(await unlocksOf(app, person.user)).toMatchObject([
      { scope: 'FILM', seriesId: id, episodeId: null },
    ]);
    expect(await accessOf(person, episodes[0]!.id)).toMatchObject({ status: 'ALLOW', source: 'AD_UNLOCK' });
    expect(await counterOf(app, person.user)).toMatchObject([{ used: 1 }]);
  });

  it('shares the 15 with coin ads: 10 unlocks and 5 coin slots refuse the next (TV-46)', async () => {
    const person = await viewer(app);
    const { episodes } = await title(11);
    await unlockAll(
      channel(),
      person,
      episodes.slice(0, 10).map(({ id }) => id),
    );
    // Coin ads are off in this release; their slots are taken the way the rewards module will take them.
    for (let slot = 0; slot < 5; slot++) {
      await app.prisma.$transaction(
        (tx) =>
          tx.$queryRaw`SELECT * FROM app_take_reward_slot(${person.user.id}::uuid, ${app.clock.now()}::timestamptz, 'UTC', 15)`,
      );
    }
    expect(await channel().refusal(person, episodes[10]!.id)).toMatchObject({
      status: 429,
      code: 'REWARD_LIMIT_REACHED',
      details: { used: 15 },
    });
  });

  it('unlocks for a proof signed before the end that arrives late, never for one signed after (TV-60)', async () => {
    const person = await viewer(app);
    const { episodes } = await title(2);
    const inTime = await channel().start(person, episodes[0]!.id);
    await channel().report(person, inTime.id, 'SHOWN');
    app.clock.advance(58 * MINUTE);
    const signedAt = app.clock.now();
    app.clock.advance(2 * MINUTE + SECOND);
    await app.jobs.runCron('ads.expire-attempts');
    const at1200 = await signInAgain(person);
    expect((await channel().session(at1200, inTime.id)).unlock!.status).toBe('EXPIRED');
    app.clock.advance(20 * MINUTE);
    await channel().prove(inTime, { timestamp: signedAt });
    const at1220 = await signInAgain(person);
    expect((await channel().session(at1220, inTime.id)).unlock!.status).toBe('UNLOCKED');

    const tooLate = await channel().start(at1220, episodes[1]!.id);
    await channel().report(at1220, tooLate.id, 'SHOWN');
    app.clock.advance(61 * MINUTE);
    const lateSignature = app.clock.now();
    app.clock.advance(19 * MINUTE);
    await channel().prove(tooLate, { timestamp: lateSignature });
    expect((await channel().session(await signInAgain(person), tooLate.id)).unlock).toMatchObject({
      status: 'EXPIRED',
      failureCode: 'VERIFICATION_TIMEOUT',
    });
    expect(await unlocksOf(app, person.user)).toMatchObject([
      { status: 'UNLOCKED' },
      { status: 'EXPIRED', failureCode: 'LATE_CALLBACK' },
    ]);
    expect(
      (await app.securityEvents({ userId: person.user.id, type: 'WEBHOOK_REJECTED' })).map(
        ({ signals }) => (signals as { reason: string }).reason,
      ),
    ).toEqual(['LATE_CALLBACK']);
  });

  it('answers a repeated start with the same attempt and refuses the key for another episode', async () => {
    const person = await viewer(app);
    const { episodes } = await title(2);
    const key = randomUUID();
    const first = await channel().start(person, episodes[0]!.id, key);
    expect((await channel().start(person, episodes[0]!.id, key)).id).toBe(first.id);
    const conflict = await channel()
      .start(person, episodes[1]!.id, key)
      .catch((error: { code?: string; message: string }) => error.code ?? error.message);
    expect(conflict).toContain('IDEMPOTENCY_CONFLICT');
    // A retry that arrives while the first request still runs waits for it and answers with the same attempt.
    const retried = randomUUID();
    const [one, two] = await atOnce(person.user.id, 2, () =>
      Promise.all([1, 2].map(() => channel().start(person, episodes[1]!.id, retried))),
    );
    expect(two.id).toBe(one.id);
    expect(
      await app.prisma.rewardedUnlock.count({ where: { userId: person.user.id, idempotencyKey: retried } }),
    ).toBe(1);
    expect(first).toMatchObject({
      purpose: 'CONTENT_UNLOCK',
      status: 'OPEN',
      placement: { network: 'ADMOB', isTestUnit: true },
      ssv: { userId: person.user.id, customData: first.id },
    });
  });

  it('answers a proof for an unknown ad session, opens nothing and logs it (TV-10)', async () => {
    const person = await viewer(app);
    const { episodes } = await title(1);
    const session = await channel().start(person, episodes[0]!.id);
    const callback = { ...callbackOf(app, session), customData: randomUUID() };
    await channel().prove(session, callback);
    const rejected = (await app.securityEvents({ type: 'WEBHOOK_REJECTED' })).filter(
      ({ signals }) => (signals as { providerEventId?: string }).providerEventId === callback.transactionId,
    );
    expect(rejected.map(({ signals }) => (signals as { reason: string }).reason)).toEqual([
      'UNKNOWN_SESSION',
    ]);
    if (name === 'http') {
      expect(
        await app.prisma.webhookEventState.findFirst({
          where: { webhookEvent: { source: 'ADMOB_SSV', providerEventId: callback.transactionId! } },
        }),
      ).toMatchObject({ status: 'PROCESSED' });
    }
    expect((await channel().session(person, session.id)).unlock!.status).toBe('AD_REQUESTED');
    expect(await counterOf(app, person.user)).toEqual([]);
  });

  it('keeps 0 remaining when the reset zone moves and back, on another device and address, until the window ends (TV-38)', async () => {
    // 20:00 UTC: in Asia/Bishkek the next day has already begun.
    const now = app.clock.now().getTime();
    let evening = Math.floor(now / DAY) * DAY + 20 * HOUR;
    if (evening < now) evening += DAY;
    const windowEnd = new Date(Math.floor(evening / DAY) * DAY + DAY);
    app.clock.set(new Date(evening));
    const person = await viewer(app);
    const { episodes } = await title(16);
    await unlockAll(
      channel(),
      person,
      episodes.slice(0, 15).map(({ id }) => id),
    );
    const elsewhere = await app.make.signIn(person.user, { countryCode: COUNTRY, platform: 'IOS' });
    const refused = {
      status: 429,
      code: 'REWARD_LIMIT_REACHED',
      details: { used: 15, resetsAt: iso(windowEnd) },
    };
    try {
      await setZone('Asia/Bishkek');
      expect(await channel().refusal(elsewhere, episodes[15]!.id)).toMatchObject(refused);
      await setZone('UTC');
      expect(await channel().refusal(elsewhere, episodes[15]!.id)).toMatchObject(refused);
      await setZone('Asia/Bishkek');
      app.clock.set(windowEnd);
      const done = await unlock(channel(), await signInAgain(person), episodes[15]!.id);
      expect(done.unlock).toMatchObject({ status: 'UNLOCKED', quota: { usedToday: 1, remainingToday: 14 } });
      expect((await counterOf(app, person.user)).map(({ used }) => used)).toEqual([15, 1]);
    } finally {
      await setZone(null);
    }
  });

  it('holds the limit of the reward country against a country with more, and moves the country after 30 days (TV-55)', async () => {
    await publish({ countryCode: 'KZ', dailyLimit: 25 });
    const person = await viewer(app);
    const { episodes } = await title(32);
    await unlockAll(
      channel(),
      person,
      episodes.slice(0, 15).map(({ id }) => id),
    );
    const travelling = await app.make.signIn(person.user, { countryCode: 'KZ', platform: 'ANDROID' });
    expect(await channel().refusal(travelling, episodes[15]!.id)).toMatchObject({
      status: 429,
      code: 'REWARD_LIMIT_REACHED',
      details: { limit: 15, used: 15 },
    });

    // The first attempt set Kyrgyzstan; a second before 30 days have passed changes nothing.
    app.clock.advance(30 * DAY - SECOND);
    const early = await app.make.signIn(person.user, { countryCode: 'KZ', platform: 'ANDROID' });
    expect((await channel().start(early, episodes[15]!.id)).unlock!.quota.dailyLimit).toBe(15);
    app.clock.advance(SECOND);
    const home = await signInAgain(person);
    await unlockAll(
      channel(),
      home,
      episodes.slice(16, 31).map(({ id }) => id),
    );
    // Now the request from Kazakhstan moves the country, and the 15 of the day stay counted.
    const moved = await app.make.signIn(person.user, { countryCode: 'KZ', platform: 'ANDROID' });
    const done = await unlock(channel(), moved, episodes[31]!.id);
    expect(done.unlock).toMatchObject({
      status: 'UNLOCKED',
      quota: { dailyLimit: 25, usedToday: 16, remainingToday: 9 },
    });
    expect((await counterOf(app, person.user)).map(({ used }) => used)).toEqual([15, 16]);
  });

  it('lets one of two devices that start at once take the last slot of the week (TV-59)', async () => {
    await publish({ countryCode: 'UZ', dailyLimit: 15, weeklyLimit: 20 });
    // A Monday and the Tuesday after it, in the reset zone UTC.
    let monday = Math.floor(app.clock.now().getTime() / DAY) * DAY + 10 * HOUR;
    while (new Date(monday).getUTCDay() !== 1 || monday < app.clock.now().getTime()) monday += DAY;
    app.clock.set(new Date(monday));
    const phone = await app.make.signedIn({
      countryCode: 'UZ',
      platform: 'ANDROID',
      data: { isTestAccount: true },
    });
    const { episodes } = await title(21);
    await unlockAll(
      channel(),
      phone,
      episodes.slice(0, 15).map(({ id }) => id),
    );
    app.clock.set(new Date(monday + DAY));
    const tuesday = await app.make.signIn(phone.user, { countryCode: 'UZ', platform: 'ANDROID' });
    await unlockAll(
      channel(),
      tuesday,
      episodes.slice(15, 19).map(({ id }) => id),
    );
    const iphone = await app.make.signIn(phone.user, { countryCode: 'UZ', platform: 'IOS' });
    const sessions = await Promise.all([
      channel().start(tuesday, episodes[19]!.id),
      channel().start(iphone, episodes[20]!.id),
    ]);
    await Promise.all(sessions.map((session) => channel().prove(session)));
    const ids = sessions.map(({ id }) => id);
    const rows = (await unlocksOf(app, phone.user)).filter(({ adSessionId }) => ids.includes(adSessionId!));
    expect(rows.map(({ status, failureCode }) => `${status}/${failureCode ?? ''}`).sort()).toEqual([
      'REJECTED/WEEKLY_LIMIT_REACHED',
      'UNLOCKED/',
    ]);
    expect((await counterOf(app, phone.user)).map(({ used }) => used)).toEqual([15, 5]);
  });

  it('counts a shown ad against the limit of its title, so nobody watches one for nothing (BR-217)', async () => {
    await publish({ countryCode: 'TJ', dailyLimit: 15, titleDailyLimit: 1 });
    const person = await app.make.signedIn({
      countryCode: 'TJ',
      platform: 'ANDROID',
      data: { isTestAccount: true },
    });
    const series = await title(2);
    const other = await title(1);
    const first = await channel().start(person, series.episodes[0]!.id);
    await channel().report(person, first.id, 'SHOWN');
    const limited = (used: number) => ({
      status: 429,
      code: 'REWARD_LIMIT_REACHED',
      details: { period: 'TITLE', limit: 1, used },
    });
    expect(await channel().refusal(person, series.episodes[1]!.id)).toMatchObject(limited(0));
    expect(adOffer(await accessOf(person, series.episodes[1]!.id))).toMatchObject({
      blockedBy: 'LIMIT_TITLE',
    });
    // Another title is not concerned.
    expect(adOffer(await accessOf(person, other.episodes[0]!.id))).toMatchObject({ blockedBy: null });

    await channel().prove(first);
    expect((await channel().session(person, first.id)).unlock!.status).toBe('UNLOCKED');
    expect(await channel().refusal(person, series.episodes[1]!.id)).toMatchObject(limited(1));
  });
});

describe('[B6-08] a callback with a wrong signature', () => {
  const forgeries: Forgery[] = ['WRONG_KEY', 'CHANGED_PARAMETER', 'NO_SIGNATURE'];

  it.each(forgeries)('stores nothing and records one security event over HTTP: %s', async (forgery) => {
    const person = await viewer(app);
    const { episodes } = await title(1);
    const session = await httpChannel(app).start(person, episodes[0]!.id);
    const stored = await app.prisma.webhookEvent.count({ where: { source: 'ADMOB_SSV' } });
    const before = (await app.securityEvents({ type: 'WEBHOOK_REJECTED' })).length;

    const { status, body } = await deliver(app, signedQuery(callbackOf(app, session), forgery));
    expect([status, (body as { error: { code: string } }).error.code]).toEqual([
      400,
      'WEBHOOK_SIGNATURE_INVALID',
    ]);
    expect(await app.prisma.webhookEvent.count({ where: { source: 'ADMOB_SSV' } })).toBe(stored);
    expect((await app.securityEvents({ type: 'WEBHOOK_REJECTED' })).length).toBe(before + 1);
    expect((await httpChannel(app).session(person, session.id)).unlock!.status).toBe('AD_REQUESTED');
  });

  it.each(forgeries)('is refused by the verifier of the service: %s', async (forgery) => {
    const query = signedQuery(
      { customData: randomUUID(), userId: randomUUID(), timestamp: app.clock.now() },
      forgery,
    );
    await expect(app.get(AdmobVerifier).verify(query)).rejects.toMatchObject({
      code: 'WEBHOOK_SIGNATURE_INVALID',
    });
  });

  it('accepts the genuine one, which proves the key and the message are the real format', async () => {
    const query = signedQuery({ customData: randomUUID(), userId: randomUUID(), timestamp: app.clock.now() });
    expect(await app.get(AdmobVerifier).verify(query)).toMatchObject({ isTest: true });
  });
});

describe.each([['service'], ['http']] as const)('the web, through the %s', (name) => {
  it('has no rewarded-ad offer with only Yandex, which proves nothing to the server (TV-44)', async () => {
    const channel = name === 'service' ? serviceChannel(app) : httpChannel(app);
    await app.prisma.adProvider.update({
      where: { platform_network: { platform: 'WEB', network: 'YANDEX_WEB' } },
      data: { status: 'ACTIVE' },
    });
    const browser = await app.make.signedIn({ countryCode: COUNTRY, platform: 'WEB' });
    const { episodes } = await title(1);
    const decision = await accessOf(browser, episodes[0]!.id);
    expect(decision.status).toBe('LOCKED');
    expect(adOffer(decision)).toBeUndefined();
    expect(await channel.eligibility(browser, episodes[0]!.id)).toMatchObject({
      isEligible: false,
      reason: 'NOT_OFFERED',
    });
    expect(await channel.refusal(browser, episodes[0]!.id)).toMatchObject({
      status: 403,
      code: 'AD_NOT_ELIGIBLE',
    });
  });
});

describe('what the module refuses before an ad', () => {
  it('refuses coin ads: they are off in this release', async () => {
    const person = await viewer(app);
    expect(await person.client.fail(wallet.createAdSession, { body: { purpose: 'COINS' } })).toMatchObject({
      status: 403,
      code: 'FEATURE_DISABLED',
    });
    expect(await person.client.call(wallet.getAdEligibility, { query: { purpose: 'COINS' } })).toMatchObject({
      isEligible: false,
      reason: 'NOT_OFFERED',
      rewardCoins: 0,
    });
  });

  it('asks for the consent form where the network needs one, and starts with either answer (BR-1404, W2-6)', async () => {
    const person = await app.make.signedIn({
      countryCode: 'DE',
      platform: 'ANDROID',
      data: { isTestAccount: true },
    });
    const { episodes } = await title(3);
    // The consent is a step before the ad, not a block: the real blocks stay visible beside it.
    expect(adOffer(await accessOf(person, episodes[0]!.id))).toMatchObject({
      blockedBy: null,
      consentRequired: true,
    });
    expect(await person.client.call(wallet.getAdConfig)).toMatchObject({
      status: 'ACTIVE',
      nonPersonalizedOnly: true,
      placements: [{ key: 'episode_unlock', format: 'REWARDED', network: 'ADMOB' }],
    });
    // Eligibility answers "may start": the consent is not a block there either. The client learns about the form from
    // the offer's `consentRequired` (AdEligibility has no such field yet).
    expect(await httpChannel(app).eligibility(person, episodes[0]!.id)).toMatchObject({
      isEligible: true,
      reason: null,
    });
    // Without the answer of the form the attempt is refused before any ad.
    expect((await httpChannel(app).refusal(person, episodes[0]!.id)).code).toBe('AD_NOT_ELIGIBLE');
    expect(await unlocksOf(app, person.user)).toEqual([]);

    const start = (episodeId: string, adConsent: 'PERSONALIZED' | 'NON_PERSONALIZED') =>
      person.client.call(wallet.createAdSession, {
        body: { purpose: 'CONTENT_UNLOCK', episodeId, adConsent },
      });
    // NON_PERSONALIZED still starts the attempt and the answer is kept (NFR-PRIV-02). Which ad the network serves is the
    // app's request to the network; the server does not check it.
    const first = await start(episodes[0]!.id, 'NON_PERSONALIZED');
    expect(first.unlock).toMatchObject({ status: 'AD_REQUESTED', episodeId: episodes[0]!.id });
    const consents = () =>
      app.prisma.consentRecord.findMany({
        where: { userId: person.user.id, purpose: 'PERSONALIZED_ADS' },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      });
    expect(await consents()).toMatchObject([
      { granted: false, source: 'CMP', countryCode: 'DE', platform: 'ANDROID' },
    ]);
    expect((await person.client.call(users.getConsents)).personalizedAds).toBe('NO_CONSENT');

    await start(episodes[1]!.id, 'PERSONALIZED');
    expect((await consents()).map(({ granted }) => granted)).toEqual([false, true]);
    expect((await person.client.call(users.getConsents)).personalizedAds).toBe('ALLOWED');
  });

  it('keeps the answer of the consent form also when a limit refuses the attempt (NFR-PRIV-02)', async () => {
    await publish({ countryCode: 'DE', platform: 'IOS', dailyLimit: 1 });
    const person = await app.make.signedIn({ countryCode: 'DE', platform: 'IOS', data: { isTestAccount: true } });
    const { episodes } = await title(2);
    const start = (episodeId: string, adConsent: 'PERSONALIZED' | 'NON_PERSONALIZED') =>
      person.client.call(wallet.createAdSession, { body: { purpose: 'CONTENT_UNLOCK', episodeId, adConsent } });
    const session = await start(episodes[0]!.id, 'PERSONALIZED');
    await httpChannel(app).report(person, session.id, 'SHOWN');
    await httpChannel(app).prove(session);
    expect((await httpChannel(app).session(person, session.id)).unlock).toMatchObject({ status: 'UNLOCKED' });

    expect(
      await person.client.fail(wallet.createAdSession, {
        body: { purpose: 'CONTENT_UNLOCK', episodeId: episodes[1]!.id, adConsent: 'NON_PERSONALIZED' },
      }),
    ).toMatchObject({ status: 429, code: 'REWARD_LIMIT_REACHED' });
    const answers = await app.prisma.consentRecord.findMany({
      where: { userId: person.user.id, purpose: 'PERSONALIZED_ADS' },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    expect(answers.map(({ granted }) => granted)).toEqual([true, false]);
  });

  it('offers no consent step where none is needed', async () => {
    const person = await viewer(app);
    const { episodes } = await title(1);
    expect(adOffer(await accessOf(person, episodes[0]!.id))).toMatchObject({
      blockedBy: null,
      consentRequired: false,
    });
  });

  it('refuses an app attempt without its device and flags it (BR-540)', async () => {
    const person = await viewer(app);
    const { episodes } = await title(1);
    // A changed client: the apps always send their install id, so their sessions are bound to a device.
    const actor = actorOf(person.user, { sessionId: person.sessionId, deviceId: null });
    const refusal = await app
      .as(
        actor,
        () =>
          app.get(AdsService).createSession(actor, { purpose: 'CONTENT_UNLOCK', episodeId: episodes[0]!.id }),
        {
          platform: 'ANDROID',
          countryCode: COUNTRY,
          idempotency: { key: randomUUID(), requestHash: 'a'.repeat(64) },
        },
      )
      .catch((error: unknown) => error);
    expect(refusal).toMatchObject({ code: 'REWARDS_UNAVAILABLE' });
    expect(await unlocksOf(app, person.user)).toEqual([]);
    expect(await app.prisma.riskFlag.findMany({ where: { userId: person.user.id } })).toMatchObject([
      {
        kind: 'AD_FRAUD',
        status: 'OPEN',
        deviceId: null,
        signals: { rule: 'ads.no_device', platform: 'ANDROID' },
      },
    ]);
  });

  it('counts the account of the attempt among the accounts on its device, also when its link is old (BR-541)', async () => {
    const person = await viewer(app);
    const { episodes } = await title(1);
    // A long-lived session does not refresh the link: this one was last seen 40 days ago, out of the 30-day window.
    await app.prisma.deviceAccountLink.updateMany({
      where: { deviceId: person.deviceId!, userId: person.user.id },
      data: { lastSeenAt: addMs(app.clock.now(), -40 * DAY) },
    });
    for (let i = 0; i < 3; i++) {
      const other = await app.make.user();
      await app.asSystem(() =>
        app.prisma.inTransaction((tx) => app.get(DevicesService).link(tx, person.deviceId!, other.id)),
      );
    }
    const session = await serviceChannel(app).start(person, episodes[0]!.id);
    // Four accounts, more than three: the points of BR-541 (+30) are in the score of the attempt.
    expect(await app.prisma.adSession.findUnique({ where: { id: session.id } })).toMatchObject({ riskScore: 30 });
  });

  it('shows the session of a person only to that person', async () => {
    const person = await viewer(app);
    const other = await viewer(app);
    const { episodes } = await title(1);
    const session = await httpChannel(app).start(person, episodes[0]!.id);
    expect((await other.client.fail(wallet.getAdSession, { params: { adSessionId: session.id } })).code).toBe(
      'NOT_FOUND',
    );
    expect(
      (
        await other.client.fail(wallet.reportAdSession, {
          params: { adSessionId: session.id },
          body: { event: 'EARNED' },
        })
      ).code,
    ).toBe('NOT_FOUND');
  });

  it('rejects a proof that names another person, and flags the owner of the session, whose client sent it', async () => {
    const person = await viewer(app);
    const named = await viewer(app);
    const { episodes } = await title(1);
    const session = await httpChannel(app).start(person, episodes[0]!.id);
    await httpChannel(app).prove(session, { userId: named.user.id });
    expect((await httpChannel(app).session(person, session.id)).unlock!.status).toBe('AD_REQUESTED');
    // Only the client of the owner received the session id that the proof carries; the user id beside it is free text of
    // that client, so the person it names did nothing (BR-546).
    expect(await app.prisma.riskFlag.findMany({ where: { userId: named.user.id } })).toEqual([]);
    expect(await app.prisma.riskFlag.findMany({ where: { userId: person.user.id } })).toMatchObject([
      {
        kind: 'AD_FRAUD',
        status: 'OPEN',
        signals: { rule: 'ads.other_user', adSessionId: session.id, namedUserId: named.user.id },
      },
    ]);
    expect(
      (await app.securityEvents({ userId: person.user.id, type: 'WEBHOOK_REJECTED' })).map(
        ({ signals }) => (signals as { reason: string }).reason,
      ),
    ).toEqual(['OTHER_USER']);
  });
});

describe('a day without ads (BR-513, B-16)', () => {
  const setDays = (days: { date: string; countryCode: string | null }[]) =>
    app.asSystem(() =>
      app.prisma.inTransaction((tx) =>
        app.get(SettingsService).set(
          tx,
          'ads.days_without_ads',
          days.map((day) => ({ ...day, reason: 'Day of mourning' })),
          { reasonCode: 'TEST', reasonText: 'Days without ads of a test' },
        ),
      ),
    );
  const off = { status: 'OFF', placements: [], interstitial: null };

  it('shows no ad of any kind, also where the rule of rewarded unlocks is off', async () => {
    const person = await app.make.signedIn({
      countryCode: 'AZ',
      platform: 'ANDROID',
      data: { isTestAccount: true },
    });
    const { episodes } = await title(1);
    // The rule off hides the offer of rewarded unlocks, not the ad units of the app.
    await publish({ countryCode: 'AZ', platform: 'ANDROID', dailyLimit: 15, isEnabled: false });
    expect(adOffer(await accessOf(person, episodes[0]!.id))).toBeUndefined();
    expect(await person.client.call(wallet.getAdConfig)).toMatchObject({
      status: 'ACTIVE',
      placements: [expect.objectContaining({ key: 'episode_unlock', network: 'ADMOB' })],
    });

    await setDays([{ date: dateInZone(app.clock.now(), 'Asia/Baku'), countryCode: 'AZ' }]);
    try {
      expect(await person.client.call(wallet.getAdConfig)).toMatchObject(off);
    } finally {
      await setDays([]);
    }
  });

  it('follows the calendar day of the country, not the reset zone', async () => {
    // 19:00 UTC: the next day has begun in Bishkek (UTC+6), not in the reset zone UTC.
    let evening = Math.floor(app.clock.now().getTime() / DAY) * DAY + 19 * HOUR;
    if (evening < app.clock.now().getTime()) evening += DAY;
    app.clock.set(new Date(evening));
    const tomorrow = dateInZone(app.clock.now(), 'Asia/Bishkek');
    expect(tomorrow).not.toBe(dateInZone(app.clock.now(), 'UTC'));
    const person = await viewer(app);
    const { episodes } = await title(1);
    await setDays([{ date: tomorrow, countryCode: COUNTRY }]);
    try {
      expect(await person.client.call(wallet.getAdConfig)).toMatchObject(off);
      expect(adOffer(await accessOf(person, episodes[0]!.id))).toBeUndefined();
      expect(await httpChannel(app).refusal(person, episodes[0]!.id)).toMatchObject({
        status: 403,
        code: 'AD_NOT_ELIGIBLE',
      });
      // 18:00 UTC: the day has ended in Bishkek, while the reset zone is still on that date.
      app.clock.set(new Date(evening + DAY - HOUR));
      expect(dateInZone(app.clock.now(), 'UTC')).toBe(tomorrow);
      const later = await signInAgain(person);
      expect(await later.client.call(wallet.getAdConfig)).toMatchObject({ status: 'ACTIVE' });
      expect(adOffer(await accessOf(later, episodes[0]!.id))).toMatchObject({ blockedBy: null });
    } finally {
      await setDays([]);
    }
  });
});
