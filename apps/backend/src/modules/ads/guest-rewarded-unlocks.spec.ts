import './test-ad-network.fixture-spec';
import { routes, type AccessDecision, type AccessOffer } from '@platform/contracts';
import { TestApp, type TestClient } from '../../../test/harness';
import { SettingsService } from '../../kernel/settings/settings.service';
import { SECOND } from '../../kernel/util/time';
import { makeTitle } from '../access/titles.fixture-spec';
import { COUNTRY } from './ads.fixture-spec';
import { AdsModule } from './ads.module';
import { GUEST_ADS_SETTING } from './guest-rewarded-unlocks.service';
import { TEST_AD_MIN_SECONDS } from './test-ad-network';

const { auth, playback, wallet, users } = routes;

let app: TestApp;

beforeAll(async () => {
  app = await TestApp.start({ imports: [AdsModule] });
});
afterAll(() => app.close());

/** A browser without an account, in Kyrgyzstan. The same `installId` is the same device. */
async function guest(installId?: string): Promise<TestClient> {
  const client = app.client({ platform: 'WEB', countryCode: COUNTRY, ...(installId ? { installId } : {}) });
  client.guestToken = (await client.call(auth.createGuestSession, { body: {} })).token;
  return client;
}

const switchGuestAds = (value: boolean) =>
  app.asSystem(() =>
    app.prisma.inTransaction((tx) =>
      app
        .get(SettingsService)
        .set(tx, GUEST_ADS_SETTING, value, { reasonCode: 'TEST', reasonText: 'Guest ads test' }),
    ),
  );

const adOffer = (decision: AccessDecision) =>
  'offers' in decision
    ? (decision.offers.find((offer) => offer.type === 'REWARDED_AD') as
        Extract<AccessOffer, { type: 'REWARDED_AD' }> | undefined)
    : undefined;

const accessOf = async (client: TestClient, episodeId: string): Promise<AccessDecision> =>
  (await client.call(playback.getEpisodeAccess, { params: { episodeId } })).decision;

const report = (client: TestClient, adSessionId: string, event: 'SHOWN' | 'EARNED' | 'DISMISSED') =>
  client.call(wallet.reportAdSession, { params: { adSessionId }, body: { event } });

/** One TEST ad seen to its end. */
async function watch(client: TestClient, episodeId: string) {
  const session = await client.call(wallet.createAdSession, {
    body: { purpose: 'CONTENT_UNLOCK', episodeId },
  });
  await report(client, session.id, 'SHOWN');
  app.clock.advance((TEST_AD_MIN_SECONDS + 2) * SECOND);
  return { session, done: await report(client, session.id, 'EARNED') };
}

describe('rewarded ads of guests (D-035)', () => {
  describe('with the owner switch off, as BR-757 says', () => {
    beforeAll(() => switchGuestAds(false));

    it('offers the ad only as a reason to sign up, and refuses an ad session', async () => {
      const client = await guest();
      const { episodes } = await makeTitle(app, { episodes: 1, series: { freeEpisodeCount: 0 } });
      const decision = await accessOf(client, episodes[0]!.id);
      expect(decision).toMatchObject({ status: 'LOCKED', requiresAccount: true });
      expect(adOffer(decision)).toMatchObject({ quota: null });
      expect(
        await client.fail(wallet.createAdSession, {
          body: { purpose: 'CONTENT_UNLOCK', episodeId: episodes[0]!.id },
        }),
      ).toMatchObject({ status: 403, code: 'FEATURE_DISABLED' });
    });
  });

  describe('with the owner switch on', () => {
    beforeAll(() => switchGuestAds(true));
    afterAll(() => switchGuestAds(false));

    it('opens one episode after a TEST ad seen to its end, with test rows of the guest and no account counter', async () => {
      const client = await guest();
      const { episodes } = await makeTitle(app, { episodes: 2, series: { freeEpisodeCount: 0 } });
      const [first, second] = episodes;
      expect(adOffer(await accessOf(client, first!.id))).toMatchObject({
        quota: { dailyLimit: 10, remainingToday: 10 },
        blockedBy: null,
      });

      const { session, done } = await watch(client, first!.id);
      expect(session.placement).toMatchObject({ network: 'TEST_WEB', isTestUnit: true });
      expect(session.ssv.userId).toMatch(/^guest:/);
      expect(done).toMatchObject({
        status: 'CREDITED',
        unlock: { status: 'UNLOCKED', quota: { remainingToday: 9 } },
      });

      const row = await app.prisma.guestAdUnlock.findUniqueOrThrow({ where: { id: session.id } });
      expect(row).toMatchObject({ status: 'UNLOCKED', isTest: true, network: 'TEST_WEB', scope: 'EPISODE' });
      expect(row.deviceId).not.toBeNull();
      expect(await app.prisma.guestSession.findUnique({ where: { id: row.guestSessionId } })).toMatchObject({
        status: 'ACTIVE',
      });
      expect(await accessOf(client, first!.id)).toMatchObject({ status: 'ALLOW', source: 'AD_UNLOCK' });
      expect((await accessOf(client, second!.id)).status).toBe('LOCKED');
      // The proof counts once.
      expect((await report(client, session.id, 'EARNED')).unlock).toMatchObject({ status: 'UNLOCKED' });
      expect(
        await app.prisma.guestAdUnlock.count({
          where: { guestSessionId: row.guestSessionId, status: 'UNLOCKED' },
        }),
      ).toBe(1);
      expect(await app.prisma.rewardedUnlock.count({ where: { requestedEpisodeId: first!.id } })).toBe(0);
    });

    it('opens nothing for an ad reported earned before it could have ended', async () => {
      const client = await guest();
      const { episodes } = await makeTitle(app, { episodes: 1, series: { freeEpisodeCount: 0 } });
      const session = await client.call(wallet.createAdSession, {
        body: { purpose: 'CONTENT_UNLOCK', episodeId: episodes[0]!.id },
      });
      await report(client, session.id, 'SHOWN');
      app.clock.advance(3 * SECOND);
      expect((await report(client, session.id, 'EARNED')).unlock).toMatchObject({
        status: 'VERIFICATION_PENDING',
      });
      expect((await accessOf(client, episodes[0]!.id)).status).toBe('LOCKED');
    });

    it('counts the device: a new guest session on the same device starts from what the device used', async () => {
      const installId = crypto.randomUUID();
      const first = await guest(installId);
      const { episodes } = await makeTitle(app, { episodes: 2, series: { freeEpisodeCount: 0 } });
      await watch(first, episodes[0]!.id);
      const second = await guest(installId);
      expect(adOffer(await accessOf(second, episodes[1]!.id))).toMatchObject({
        quota: { remainingToday: 9 },
      });
      // Another guest session sees nothing of the first one's unlock.
      expect((await accessOf(second, episodes[0]!.id)).status).toBe('LOCKED');
    });

    it('refuses a guest on a device that the risk engine blocked for rewards (BR-541)', async () => {
      const client = app.client({ platform: 'WEB', countryCode: COUNTRY, installId: crypto.randomUUID() });
      const created = await client.call(auth.createGuestSession, { body: {} });
      client.guestToken = created.token;
      const guestSessionId = created.id;
      const { episodes } = await makeTitle(app, { episodes: 1, series: { freeEpisodeCount: 0 } });
      const { deviceId } = await app.prisma.guestSession.findUniqueOrThrow({ where: { id: guestSessionId } });
      await app.prisma.device.update({
        where: { id: deviceId! },
        data: { rewardsBlockedUntil: new Date(app.clock.now().getTime() + 86_400_000) },
      });
      expect(
        await client.fail(wallet.createAdSession, {
          body: { purpose: 'CONTENT_UNLOCK', episodeId: episodes[0]!.id },
        }),
      ).toMatchObject({ code: 'REWARDS_UNAVAILABLE' });
      expect(await app.prisma.guestAdUnlock.count({ where: { guestSessionId } })).toBe(0);
    });

    it('lets nobody else read or report the ad session of a guest', async () => {
      const owner = await guest();
      const other = await guest();
      const { episodes } = await makeTitle(app, { episodes: 1, series: { freeEpisodeCount: 0 } });
      const session = await owner.call(wallet.createAdSession, {
        body: { purpose: 'CONTENT_UNLOCK', episodeId: episodes[0]!.id },
      });
      expect(await other.fail(wallet.getAdSession, { params: { adSessionId: session.id } })).toMatchObject({
        code: 'NOT_FOUND',
      });
      expect(
        await other.fail(wallet.reportAdSession, {
          params: { adSessionId: session.id },
          body: { event: 'SHOWN' },
        }),
      ).toMatchObject({ code: 'NOT_FOUND' });
    });

    it('keeps the unlock when the guest signs up and merges (BR-752)', async () => {
      const client = await guest();
      const { episodes } = await makeTitle(app, { episodes: 1, series: { freeEpisodeCount: 0 } });
      await watch(client, episodes[0]!.id);
      // Signed up in the same browser: the same device and the guest token of it.
      const person = await app.make.signedIn({
        countryCode: COUNTRY,
        platform: 'WEB',
        installId: client.installId,
      });
      expect((await accessOf(person.client, episodes[0]!.id)).status).toBe('LOCKED');
      // A browser keeps the guest in a cookie.
      for (const [name, value] of client.cookies) person.client.cookies.set(name, value);
      const preview = await person.client.call(users.previewGuestMerge, {});
      expect(preview.offer).not.toBeNull();
      await person.client.call(users.mergeGuest, {
        body: { guestSessionId: preview.offer!.guestSessionId, accept: true },
      });
      expect(await accessOf(person.client, episodes[0]!.id)).toMatchObject({
        status: 'ALLOW',
        source: 'AD_UNLOCK',
      });
    });
  });
});
