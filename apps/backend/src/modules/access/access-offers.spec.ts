import { routes, type AccessDecision, type AccessOffer } from '@platform/contracts';
import { Injectable, Module, type OnModuleInit } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { TestApp, type SignedIn } from '../../../test/harness';
import { SettingsService } from '../../kernel/settings/settings.service';
import type { EpisodeAccessFacts } from '../catalog/catalog.types';
import { accessStateOf } from './access-rules';
import { AccessModule } from './access.module';
import { AccessService } from './access.service';
import {
  AdOfferPolicy,
  CoinOfferPolicy,
  PlanOfferPolicy,
  type OfferOf,
  type OfferPolicy,
} from './access.types';
import { buyUnlock, decide, inTx, viewerOf } from './grants.fixture-spec';
import { actorOf, countOperations, givePlan, makeTitle, type TitleOptions } from './titles.fixture-spec';
import { UnlocksService } from './unlocks.service';

const { playback, auth } = routes;
const calls = { COINS: 0, REWARDED_AD: 0, PREMIUM: 0 };

const offering = <T extends AccessOffer['type']>(
  type: T,
  of: (facts: EpisodeAccessFacts) => OfferOf<T>,
): OfferPolicy<T> => ({
  offers: (_viewer, episodes) => {
    calls[type]++;
    return Promise.resolve(new Map(episodes.map((facts) => [facts.episodeId, of(facts)])));
  },
});

/**
 * Stands in for wallet, ads and billing. Their real offers are part of every test app and may register first; the resolver
 * asks the first offer of each method, so `answerFor` puts these stand-ins in their place.
 */
@Injectable()
class Offers implements OnModuleInit {
  constructor(
    private readonly coins: CoinOfferPolicy,
    private readonly ads: AdOfferPolicy,
    private readonly plans: PlanOfferPolicy,
  ) {}

  onModuleInit(): void {
    this.coins.register(
      'test',
      offering('COINS', ({ price }) => ({ type: 'COINS', price, approximateMoney: null })),
    );
    this.ads.register(
      'test',
      offering('REWARDED_AD', () => ({
        type: 'REWARDED_AD',
        scope: 'EPISODE',
        duration: { mode: 'PERIOD', hours: 48 },
        quota: null,
        blockedBy: null,
        consentRequired: false,
        retryAt: null,
      })),
    );
    this.plans.register(
      'test',
      offering('PREMIUM', ({ accessTier }) => ({
        type: 'PREMIUM',
        fromTier: accessTier === 'PREMIUM_ONLY' ? 'PREMIUM' : 'STANDARD',
      })),
    );
  }
}

@Module({ imports: [AccessModule], providers: [Offers] })
class OffersModule {}

/** The first registered offer of a method answers like the stand-in registered as `test`. */
function answerFor<T extends AccessOffer['type']>(registry: {
  values(): OfferPolicy<T>[];
  get(key: string): OfferPolicy<T> | undefined;
}) {
  const [first] = registry.values();
  const standIn = registry.get('test')!;
  if (first && first !== standIn)
    jest.spyOn(first, 'offers').mockImplementation((...args) => standIn.offers(...args));
}

let app: TestApp;
let staff: SignedIn;

beforeAll(async () => {
  app = await TestApp.start({ imports: [AccessModule, OffersModule] });
  answerFor(app.get(CoinOfferPolicy));
  answerFor(app.get(AdOfferPolicy));
  answerFor(app.get(PlanOfferPolicy));
  staff = await app.make.staff('owner');
});
afterAll(() => app.close());

const person = async () => actorOf(await app.make.user());
/** Two episodes that nobody gets for free. */
const closed = (over: TitleOptions = {}) =>
  makeTitle(app, { episodes: 2, ...over, series: { freeEpisodeCount: 0, ...over.series } });
const typesOf = (decision: AccessDecision) =>
  'offers' in decision ? decision.offers.map(({ type }) => type) : null;

it('TV-02: a locked episode below the free count costs the price of the platform', async () => {
  const { episodes } = await makeTitle(app, {
    episodes: 5,
    overrides: { 5: { accessOverride: 'LOCKED' } },
  });
  const price = await app.get(SettingsService).get('access.episode_price_default_coins');
  const decision = await decide(app, await person(), episodes[4]!);
  expect(decision).toMatchObject({
    status: 'LOCKED',
    offers: [{ type: 'COINS', price }, { type: 'REWARDED_AD' }, { type: 'PREMIUM', fromTier: 'STANDARD' }],
  });
  expect(accessStateOf(decision)).toEqual({
    label: 'LOCKED',
    canWatch: false,
    price,
    opensAt: null,
    until: null,
  });
});

it('TV-47: the standard plan opens standard titles, and a premium title names its plan', async () => {
  const user = await app.make.user();
  await givePlan(app, user, 'STANDARD');
  const [standard, premium] = [await closed(), await closed({ series: { accessTier: 'PREMIUM_ONLY' } })];
  expect(await decide(app, actorOf(user), standard.episodes[0]!)).toMatchObject({
    status: 'ALLOW',
    source: 'PREMIUM',
  });
  expect(await decide(app, actorOf(user), premium.episodes[0]!)).toMatchObject({
    status: 'LOCKED_PREMIUM',
    offers: [{ type: 'PREMIUM', fromTier: 'PREMIUM' }],
  });
});

it('lists only methods that are switched on for the title', async () => {
  const actor = await person();
  const noCoins = await closed({ series: { coinUnlockEnabled: false, premiumEligible: false } });
  expect(typesOf(await decide(app, actor, noCoins.episodes[0]!))).toEqual(['REWARDED_AD']);
  const noAds = await closed({ series: { adUnlockEnabled: false, coinPriceDefault: 80 } });
  expect(await decide(app, actor, noAds.episodes[0]!)).toMatchObject({
    offers: [{ type: 'COINS', price: 80 }, { type: 'PREMIUM' }],
  });
});

it('never sells an unlock again that was taken back (BR-253)', async () => {
  const { episodes } = await closed();
  const user = await app.make.user();
  const { unlockId } = (await buyUnlock(app, user, episodes[0]!))!;
  await app.prisma.episodeUnlock.update({
    where: { id: unlockId },
    data: { revokedAt: app.clock.now(), revokedById: staff.user.id, revokeReason: 'FRAUD' },
  });
  expect(typesOf(await decide(app, actorOf(user), episodes[0]!))).toEqual(['PREMIUM']);
  const again = await inTx(app, (tx) =>
    app.get(UnlocksService).create(tx, {
      userId: user.id,
      episodeId: episodes[0]!.id,
      seriesId: episodes[0]!.seriesId,
      source: 'ADMIN',
      isTest: false,
      coinsSpent: 0,
      priceSnapshot: null,
      operationId: null,
      promoRedemptionId: null,
      grantedById: staff.user.id,
    }),
  );
  expect(again).toBeNull();
});

it('shows the locked sheet to a guest as information (BR-203)', async () => {
  const { id, episodes } = await closed();
  const client = app.client();
  client.guestToken = (await client.call(auth.createGuestSession, { body: {} })).token;
  const episodeId = episodes[0]!.id;
  expect(await client.call(playback.getEpisodeAccess, { params: { episodeId } })).toMatchObject({
    episodeId,
    seriesId: id,
    number: 1,
    decision: { status: 'LOCKED', requiresAccount: true, offers: [{ type: 'COINS' }, {}, {}] },
    spendableCoins: null,
    isWalletFrozen: false,
  });
});

it('answers for a feed page of 20 with one statement, and asks each method once', async () => {
  const { episodes } = await makeTitle(app, { episodes: 20, series: { freeEpisodeCount: 2 } });
  const user = await app.make.user();
  await buyUnlock(app, user, episodes[6]!);
  const viewer = await viewerOf(app, actorOf(user));
  const ids = episodes.map(({ id }) => id);
  const access = app.get(AccessService);
  // Facts of the catalogue are cached for 30 seconds. The first page fills the cache, the second shows the real cost.
  await access.resolveMany(viewer, ids);
  const before = { ...calls };
  const { result: decisions, operations } = await countOperations(app, () => access.resolveMany(viewer, ids));
  expect(operations).toEqual(['queryRaw']);
  expect(calls).toEqual({
    COINS: before.COINS + 1,
    REWARDED_AD: before.REWARDED_AD + 1,
    PREMIUM: before.PREMIUM + 1,
  });
  expect(ids.map((id) => decisions.get(id)?.status)).toEqual(
    ids.map((_, index) => (index < 2 || index === 6 ? 'ALLOW' : 'LOCKED')),
  );
});

it('leaves unknown episodes out, and refuses more than a hundred', async () => {
  const { episodes } = await closed();
  const viewer = await viewerOf(app, await person());
  const access = app.get(AccessService);
  const id = episodes[0]!.id;
  expect([...(await access.resolveMany(viewer, [id, randomUUID(), id])).keys()]).toEqual([id]);
  await expect(
    access.resolveMany(
      viewer,
      Array.from({ length: 101 }, () => randomUUID()),
    ),
  ).rejects.toThrow('100');
});
