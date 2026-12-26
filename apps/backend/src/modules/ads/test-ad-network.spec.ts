import './test-ad-network.fixture-spec';
import { routes, type AccessDecision, type AccessOffer } from '@platform/contracts';
import type { ConfigService } from '@nestjs/config';
import { TestApp, type SignedIn } from '../../../test/harness';
import { AppConfig } from '../../config/app-config.service';
import type { Env } from '../../config/env';
import { SECOND } from '../../kernel/util/time';
import { GrantsRepository } from '../access/grants.repository';
import { makeTitle } from '../access/titles.fixture-spec';
import { AdProvidersService } from './ad-providers.service';
import { COUNTRY, counterOf, unlocksOf } from './ads.fixture-spec';
import { AdsModule } from './ads.module';
import { RewardedUnlocksService } from './rewarded-unlocks.service';
import { TEST_AD_MIN_SECONDS, TEST_AD_UNIT, TestAdNetwork } from './test-ad-network';

const { playback, wallet } = routes;

let app: TestApp;

beforeAll(async () => {
  app = await TestApp.start({ imports: [AdsModule] });
});
afterAll(() => app.close());

/** An ordinary web viewer in Kyrgyzstan: not a test account. */
const webViewer = (): Promise<SignedIn> => app.make.signedIn({ countryCode: COUNTRY, platform: 'WEB' });

const adOffer = (decision: AccessDecision) =>
  'offers' in decision
    ? (decision.offers.find((offer) => offer.type === 'REWARDED_AD') as Extract<AccessOffer, { type: 'REWARDED_AD' }> | undefined)
    : undefined;

const accessOf = async (person: SignedIn, episodeId: string): Promise<AccessDecision> =>
  (await person.client.call(playback.getEpisodeAccess, { params: { episodeId } })).decision;

const report = (person: SignedIn, adSessionId: string, event: 'SHOWN' | 'EARNED' | 'DISMISSED') =>
  person.client.call(wallet.reportAdSession, { params: { adSessionId }, body: { event } });

/** A configuration as production would have it, with the switch set anyway. */
const productionConfig = (): AppConfig => {
  const values: Partial<Env> = { NODE_ENV: 'production', ADS_TEST_NETWORK: true, ADS_SSV_ENABLED: true };
  return new AppConfig({ get: (key: keyof Env) => values[key] } as unknown as ConfigService<Env, true>);
};

describe('the TEST ad network of a development stand', () => {
  it('is enabled at the start: a SANDBOX provider for the web with one test unit', async () => {
    expect(
      await app.prisma.adProvider.findUnique({ where: { platform_network: { platform: 'WEB', network: 'TEST_WEB' } } }),
    ).toMatchObject({ status: 'SANDBOX', verificationMethod: 'SIGNED_CALLBACK', contentUnlockApproved: true });
    expect(await app.prisma.adPlacement.findMany({ where: { network: 'TEST_WEB' } })).toMatchObject([
      { platform: 'WEB', format: 'REWARDED', adUnitId: TEST_AD_UNIT, isTestUnit: true, enabled: true },
    ]);
  });

  it('opens one episode for an ordinary viewer after a TEST ad seen to its end, all rows marked as tests', async () => {
    const person = await webViewer();
    const { episodes } = await makeTitle(app, { episodes: 2, series: { freeEpisodeCount: 0 } });
    const episode = episodes[0]!;
    expect(adOffer(await accessOf(person, episode.id))).toMatchObject({
      quota: { dailyLimit: 10, remainingToday: 10 },
      blockedBy: null,
    });

    const session = await person.client.call(wallet.createAdSession, {
      body: { purpose: 'CONTENT_UNLOCK', episodeId: episode.id },
    });
    expect(session.placement).toMatchObject({ network: 'TEST_WEB', adUnitId: TEST_AD_UNIT, isTestUnit: true });
    await report(person, session.id, 'SHOWN');
    app.clock.advance((TEST_AD_MIN_SECONDS + 2) * SECOND);
    const done = await report(person, session.id, 'EARNED');

    expect(done).toMatchObject({ status: 'CREDITED', unlock: { status: 'UNLOCKED', quota: { remainingToday: 9 } } });
    expect(await unlocksOf(app, person.user)).toMatchObject([
      { status: 'UNLOCKED', network: 'TEST_WEB', isTest: true, verificationState: 'VERIFIED', providerEventId: `test_${session.id}` },
    ]);
    expect(await app.prisma.adSession.findUnique({ where: { id: session.id } })).toMatchObject({ isTest: true });
    expect(await counterOf(app, person.user)).toMatchObject([{ used: 1, dailyLimit: 10 }]);
    expect(await accessOf(person, episode.id)).toMatchObject({ status: 'ALLOW', source: 'AD_UNLOCK' });
    expect((await accessOf(person, episodes[1]!.id)).status).toBe('LOCKED');
    // A repeated report proves nothing twice.
    expect((await report(person, session.id, 'EARNED')).unlock).toMatchObject({ status: 'UNLOCKED' });
    expect(await counterOf(app, person.user)).toMatchObject([{ used: 1 }]);
  });

  it('proves nothing for a TEST ad reported earned before it could have ended', async () => {
    const person = await webViewer();
    const { episodes } = await makeTitle(app, { episodes: 1, series: { freeEpisodeCount: 0 } });
    const session = await person.client.call(wallet.createAdSession, {
      body: { purpose: 'CONTENT_UNLOCK', episodeId: episodes[0]!.id },
    });
    await report(person, session.id, 'SHOWN');
    app.clock.advance(3 * SECOND);
    expect((await report(person, session.id, 'EARNED')).unlock).toMatchObject({ status: 'VERIFICATION_PENDING' });
    expect(await counterOf(app, person.user)).toEqual([]);
    expect((await accessOf(person, episodes[0]!.id)).status).toBe('LOCKED');
  });

  describe('in production', () => {
    it('is off whatever the environment says', () => {
      expect(productionConfig().adsTestNetworkEnabled).toBe(false);
    });

    it('is never offered, even with its provider and unit enabled', async () => {
      const providers = new AdProvidersService(app.prisma, productionConfig(), app.clock);
      expect(await providers.forUnlock('WEB', { isTest: true })).toEqual({ reason: 'AWAITING_CONFIGURATION' });
      expect(providers.isConfigured({ network: 'TEST_WEB', config: {} })).toBe(false);
    });

    it('lets no test unlock open anything for a real person (BR-801), the TEST ad included', () => {
      type Sql = { sql: string };
      const filter = (config: AppConfig) =>
        (new GrantsRepository(app.prisma, config) as unknown as { isRealAd(isTest: boolean): Sql }).isRealAd(false).sql;
      expect(filter(productionConfig())).toBe('AND NOT r.is_test');
      // On the stand only the TEST network is let through.
      expect(filter(app.get(AppConfig))).toContain("r.network = 'TEST_WEB'");
    });

    it('refuses to prove a TEST ad', () => {
      const config = productionConfig();
      const network = new TestAdNetwork(
        app.prisma,
        config,
        app.clock,
        new AdProvidersService(app.prisma, config, app.clock),
        app.get(RewardedUnlocksService),
      );
      const shownAt = new Date(app.clock.now().getTime() - 60 * SECOND);
      const proof = () =>
        network.proofOf({
          id: '00000000-0000-4000-8000-000000000000',
          userId: '00000000-0000-4000-8000-000000000001',
          network: 'TEST_WEB',
          adUnitId: TEST_AD_UNIT,
          isTest: true,
          providerTransactionId: null,
          rewardedUnlock: { status: 'VERIFICATION_PENDING', adShownAt: shownAt, clientCompletedAt: app.clock.now() },
        });
      expect(proof).toThrow(expect.objectContaining({ code: 'INTEGRATION_AWAITING_CONFIGURATION' }));
    });
  });
});
