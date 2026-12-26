import { randomUUID } from 'node:crypto';
import { TestApp, type SignedIn } from '../../../test/harness';
import { CryptoService } from '../../kernel/crypto/crypto.service';
import { DAY, HOUR, addMs } from '../../kernel/util/time';
import { DevicesService } from '../auth/devices.service';
import { makeTitle } from '../access/titles.fixture-spec';
import { AdsModule } from './ads.module';
import { COUNTRY, enableAdmob, httpChannel, withTestKeys } from './ads.fixture-spec';
import { RewardPoliciesService } from './reward-policies.service';

let app: TestApp;

beforeAll(async () => {
  app = await TestApp.start({ imports: [AdsModule], override: withTestKeys });
  await enableAdmob(app);
});
afterAll(() => app.close());

/** A new account on the phone with this install id. */
const onDevice = (installId: string): Promise<SignedIn> =>
  app.make.signedIn({ countryCode: COUNTRY, platform: 'ANDROID', installId, data: { isTestAccount: true } });

const lockedEpisodes = async (count: number) =>
  (await makeTitle(app, { episodes: count, series: { freeEpisodeCount: 0 } })).episodes.map(({ id }) => id);

async function unlock(person: SignedIn, episodeId: string) {
  const ads = httpChannel(app);
  const session = await ads.start(person, episodeId);
  await ads.report(person, session.id, 'SHOWN');
  await ads.prove(session);
  return (await ads.session(person, session.id)).unlock!.status;
}

const deviceOf = async (person: SignedIn) =>
  (await app.prisma.adSession.findFirstOrThrow({ where: { userId: person.user.id } })).deviceId!;

const refused = { status: 403, code: 'REWARDS_UNAVAILABLE' };

/** Accounts that were paid a reward on the device. */
const earnersOn = async (deviceId: string) =>
  new Set(
    (await app.prisma.adSession.findMany({ where: { deviceId, status: 'CREDITED' }, select: { userId: true } })).map(
      ({ userId }) => userId,
    ),
  ).size;

/** An ad whose app reported an error: no longer in flight, but the network still proves it in time (BR-507). */
async function failedAd(person: SignedIn, episodeId: string) {
  const ads = httpChannel(app);
  const session = await ads.start(person, episodeId);
  await ads.report(person, session.id, 'ERROR');
  return session;
}

const attemptOf = (adSessionId: string) => app.prisma.rewardedUnlock.findFirstOrThrow({ where: { adSessionId } });

describe('one device with several accounts', () => {
  it('lets at most 3 accounts earn rewards on one device in 30 days, and flags the fourth (BR-542)', async () => {
    const installId = randomUUID();
    const episodes = await lockedEpisodes(4);
    const earners = [];
    for (const episode of episodes.slice(0, 3)) {
      const person = await onDevice(installId);
      expect(await unlock(person, episode)).toBe('UNLOCKED');
      earners.push(person);
    }
    // An earner keeps earning; a fourth account does not, and sees only the general answer (BR-545).
    expect(await unlock(earners[0]!, episodes[3]!)).toBe('UNLOCKED');
    const fourth = await onDevice(installId);
    expect(await httpChannel(app).refusal(fourth, episodes[3]!)).toMatchObject(refused);
    const deviceId = await deviceOf(earners[0]!);
    expect(await app.prisma.riskFlag.findMany({ where: { deviceId } })).toMatchObject([
      { kind: 'MULTI_ACCOUNT', status: 'OPEN', userId: null, signals: { rule: 'ads.accounts_per_device', others: 3 } },
    ]);
    // The same account on its own phone earns as usual.
    const ownPhone = await app.make.signIn(fourth.user, { countryCode: COUNTRY, platform: 'ANDROID' });
    expect(await unlock(ownPhone, episodes[3]!)).toBe('UNLOCKED');

    // 30 days after the last reward of the others, the device is open to a new account again.
    app.clock.advance(30 * 24 * 3_600_000 + 1_000);
    const later = await app.make.signIn(fourth.user, { countryCode: COUNTRY, platform: 'ANDROID', installId });
    expect(await unlock(later, (await lockedEpisodes(1))[0]!)).toBe('UNLOCKED');
  });

  it('stops a device at twice the highest daily limit across its accounts, also when the owner set less (BR-511)', async () => {
    // The owner asks for 5 ads per device; the floor of BR-511 keeps 2 x 10 = 20 (D-036).
    await app.prisma.adPolicyRule.create({
      data: { format: 'REWARDED', countryCode: COUNTRY, ruleType: 'DEVICE_DAILY', value: 5 },
    });
    const installId = randomUUID();
    const episodes = await lockedEpisodes(21);
    const [first, second, third] = [await onDevice(installId), await onDevice(installId), await onDevice(installId)];
    for (const episode of episodes.slice(0, 10)) expect(await unlock(first!, episode)).toBe('UNLOCKED');
    for (const episode of episodes.slice(10, 20)) expect(await unlock(second!, episode)).toBe('UNLOCKED');
    expect(await httpChannel(app).refusal(third!, episodes[20]!)).toMatchObject(refused);
    expect(await app.prisma.riskFlag.findMany({ where: { deviceId: await deviceOf(first!) } })).toMatchObject([
      { kind: 'AD_FRAUD', status: 'OPEN', signals: { rule: 'ads.device_daily_cap', credited: 20, inFlight: 0, cap: 20 } },
    ]);
    expect(await app.prisma.rewardedUnlock.count({ where: { userId: third!.user.id } })).toBe(0);
  });

  it('counts the ads of other accounts in flight, also one only requested, when a fourth starts (BR-542)', async () => {
    const installId = randomUUID();
    const episodes = await lockedEpisodes(5);
    const ads = httpChannel(app);
    const people = [];
    for (let index = 0; index < 5; index++) people.push(await onDevice(installId));
    const sessions = [];
    for (const [index, person] of people.slice(0, 3).entries()) {
      const session = await ads.start(person, episodes[index]!);
      // The third app never reports its ad as shown.
      if (index < 2) await ads.report(person, session.id, 'SHOWN');
      sessions.push(session);
    }
    // No proof has arrived yet: the fourth and the fifth account are refused all the same.
    for (const [index, person] of people.slice(3).entries()) {
      expect(await ads.refusal(person, episodes[3 + index]!)).toMatchObject(refused);
    }
    for (const session of sessions) await ads.prove(session);
    const unlocks = await Promise.all(sessions.map((session) => attemptOf(session.id)));
    expect(unlocks.map(({ status }) => status)).toEqual(['UNLOCKED', 'UNLOCKED', 'UNLOCKED']);
    const deviceId = unlocks[0]!.deviceId!;
    expect(await earnersOn(deviceId)).toBe(3);
    expect(await app.prisma.riskFlag.findMany({ where: { deviceId } })).toMatchObject([
      { kind: 'MULTI_ACCOUNT', signals: { rule: 'ads.accounts_per_device', stage: 'START', others: 3 } },
    ]);
  });

  it('refuses a fourth account when its proof arrives, if the start did not see it (BR-542, BR-507)', async () => {
    const installId = randomUUID();
    const episodes = await lockedEpisodes(4);
    const late = await onDevice(installId);
    const failed = await failedAd(late, episodes[0]!);
    for (const episode of episodes.slice(1)) expect(await unlock(await onDevice(installId), episode)).toBe('UNLOCKED');

    await httpChannel(app).prove(failed);
    // Refused for a risk, which the person sees only as a general answer (BR-545).
    expect((await httpChannel(app).session(late, failed.id)).unlock).toMatchObject({ status: 'REJECTED', failureCode: null });
    const attempt = await attemptOf(failed.id);
    expect(attempt).toMatchObject({ status: 'REJECTED', failureCode: 'RISK_REJECTED', counterId: null });
    expect(await earnersOn(attempt.deviceId!)).toBe(3);
    expect(await app.prisma.riskFlag.findMany({ where: { deviceId: attempt.deviceId! } })).toMatchObject([
      { kind: 'MULTI_ACCOUNT', signals: { rule: 'ads.accounts_per_device', stage: 'COMPLETION', others: 3 } },
    ]);
  });
});

describe('the cap of a device when the proof arrives', () => {
  it('refuses an ad that the start did not see once the device reached its cap (BR-511, BR-507)', async () => {
    // At 10:00 UTC, far from the start of the next reward day.
    let morning = Math.floor(app.clock.now().getTime() / DAY) * DAY + 10 * HOUR;
    if (morning < app.clock.now().getTime()) morning += DAY;
    app.clock.set(new Date(morning));
    // Two unlocks a day make the floor of the cap 2 x 2 = 4, and the owner asks for no more.
    const owner = await app.make.staff('owner');
    await app.asSystem(() =>
      app.prisma.inTransaction((tx) =>
        app.get(RewardPoliciesService).publish(
          tx,
          {
            countryCode: null,
            platform: null,
            isEnabled: true,
            dailyLimit: 2,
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
          },
          { reasonCode: 'TEST', reasonText: 'Two unlocks a day for a test of the device cap' },
        ),
      ),
    );
    const rule = { format: 'REWARDED' as const, countryCode: COUNTRY, ruleType: 'DEVICE_DAILY' as const };
    await app.prisma.adPolicyRule.upsert({
      where: { format_countryCode_ruleType: rule },
      create: { ...rule, value: 4 },
      update: { value: 4 },
    });
    const installId = randomUUID();
    const episodes = await lockedEpisodes(5);
    const late = await onDevice(installId);
    const failed = await failedAd(late, episodes[0]!);
    const [first, second] = [await onDevice(installId), await onDevice(installId)];
    for (const episode of episodes.slice(1, 3)) expect(await unlock(first!, episode)).toBe('UNLOCKED');
    for (const episode of episodes.slice(3, 5)) expect(await unlock(second!, episode)).toBe('UNLOCKED');

    await httpChannel(app).prove(failed);
    const attempt = await attemptOf(failed.id);
    expect(attempt).toMatchObject({ status: 'REJECTED', failureCode: 'RISK_REJECTED' });
    expect(await app.prisma.adSession.count({ where: { deviceId: attempt.deviceId!, status: 'CREDITED' } })).toBe(4);
    expect(await app.prisma.riskFlag.findMany({ where: { deviceId: attempt.deviceId! } })).toMatchObject([
      { kind: 'AD_FRAUD', signals: { rule: 'ads.device_daily_cap', stage: 'COMPLETION', credited: 4, inFlight: 0, cap: 4 } },
    ]);
  });
  it('counts every account used on the device in 30 days as a risk signal, not only those that watched ads (BR-541)', async () => {
    const installId = randomUUID();
    const [episode] = await lockedEpisodes(1);
    const people: SignedIn[] = [];
    for (let i = 0; i < 4; i++) people.push(await onDevice(installId));
    const devices = app.get(DevicesService);
    const device = await app.asSystem(() =>
      devices.touch(app.get(CryptoService).sha256Hex(installId), { platform: 'ANDROID', appVersion: null }),
    );
    await app.asSystem(() =>
      app.prisma.inTransaction(async (tx) => {
        for (const person of people) await devices.link(tx, device.id, person.user.id);
      }),
    );
    const since = addMs(app.clock.now(), -30 * DAY);
    expect(await devices.accountsOnDevice(app.prisma, device.id, since)).toBe(4);
    expect(await devices.accountsOnDevice(app.prisma, device.id, since, people[0]!.user.id)).toBe(3);

    // None of the other three watched an ad; four accounts on the device still add their points, below the highest score.
    const session = await httpChannel(app).start(people[3]!, episode!);
    expect(await app.prisma.adSession.findUniqueOrThrow({ where: { id: session.id } })).toMatchObject({
      deviceId: device.id,
      riskScore: 30,
    });
    // A link last seen before `since` does not count.
    expect(await devices.accountsOnDevice(app.prisma, device.id, addMs(app.clock.now(), 1))).toBe(0);
  });
});
