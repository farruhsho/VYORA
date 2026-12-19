import { routes } from '@platform/contracts';
import { TestApp, type SignedIn } from '../../../test/harness';
import { makeTitle, type TestEpisode } from '../access/titles.fixture-spec';
import { fund, walletOf } from '../wallet/wallet.fixture-spec';
import { WalletModule } from '../wallet/wallet.module';
import { AdsModule } from './ads.module';
import { atOnceOnWallet, counterOf, enableAdmob, serviceChannel, viewer, withTestKeys } from './ads.fixture-spec';

const { wallet } = routes;
const PRICE = 10;
const ROUNDS = 6;

let app: TestApp;

beforeAll(async () => {
  app = await TestApp.start({ imports: [AdsModule, WalletModule], override: withTestKeys });
  await enableAdmob(app);
});
afterAll(() => app.close());

const lockedEpisodes = async (count: number): Promise<TestEpisode[]> =>
  (await makeTitle(app, { episodes: count, series: { freeEpisodeCount: 0, coinPriceDefault: PRICE } })).episodes;

const buy = (person: SignedIn, episode: TestEpisode) =>
  person.client.send(wallet.unlockEpisode, { params: { episodeId: episode.id }, body: { expectedPrice: PRICE } });

/** What one episode cost: coins debited for it, and whether a rewarded slot was used for it. */
async function costOf(person: SignedIn, episode: TestEpisode) {
  const coins = await app.prisma.episodeUnlock.findFirst({
    where: { userId: person.user.id, episodeId: episode.id, source: 'COINS' },
    select: { coinsSpent: true },
  });
  const slot = await app.prisma.rewardedUnlock.count({
    where: { userId: person.user.id, requestedEpisodeId: episode.id, status: 'UNLOCKED' },
  });
  return { coins: coins?.coinsSpent ?? 0, slots: slot };
}

describe('a rewarded unlock and a coin unlock of the same episode at the same moment', () => {
  it('lets one win, and the person loses neither coins nor a slot', async () => {
    const person = await viewer(app);
    await fund(app, person.user, { bucket: 'PURCHASED', amount: PRICE * ROUNDS });
    const episodes = await lockedEpisodes(ROUNDS);
    const ads = serviceChannel(app);

    for (const episode of episodes) {
      const session = await ads.start(person, episode.id);
      await ads.report(person, session.id, 'SHOWN');
      // Both wait for the wallet row of the person at the same moment, and only then run against each other.
      const [coins] = await atOnceOnWallet(person.user.id, 2, () =>
        Promise.all([buy(person, episode), ads.prove(session)]),
      );
      expect(coins.status).toBe(200);
      const cost = await costOf(person, episode);
      // Exactly one of the two paid for the episode.
      expect(cost).toEqual(cost.slots === 1 ? { coins: 0, slots: 1 } : { coins: PRICE, slots: 0 });
      const { decision } = await person.client.call(routes.playback.getEpisodeAccess, {
        params: { episodeId: episode.id },
      });
      expect(decision.status).toBe('ALLOW');
    }

    const costs = await Promise.all(episodes.map((episode) => costOf(person, episode)));
    const paidWithCoins = costs.filter(({ coins }) => coins > 0).length;
    const paidWithAds = costs.filter(({ slots }) => slots > 0).length;
    expect(paidWithCoins + paidWithAds).toBe(ROUNDS);
    expect(await walletOf(app, person.user)).toMatchObject({ purchasedBalance: PRICE * (ROUNDS - paidWithCoins) });
    const used = (await counterOf(app, person.user)).reduce((sum, { used: n }) => sum + n, 0);
    expect(used).toBe(paidWithAds);
    // An ad that lost to the coins ended without a slot, as already entitled.
    expect(
      await app.prisma.rewardedUnlock.count({
        where: { userId: person.user.id, status: 'REJECTED', failureCode: { not: 'ALREADY_ENTITLED' } },
      }),
    ).toBe(0);
  });

  it('opens with coins first, then refuses the ad without a slot', async () => {
    const person = await viewer(app);
    await fund(app, person.user, { bucket: 'PURCHASED', amount: PRICE });
    const [episode] = await lockedEpisodes(1);
    const ads = serviceChannel(app);
    const session = await ads.start(person, episode!.id);
    await ads.report(person, session.id, 'SHOWN');
    expect((await buy(person, episode!)).status).toBe(200);
    await ads.prove(session);
    expect((await ads.session(person, session.id)).unlock).toMatchObject({
      status: 'REJECTED',
      failureCode: 'ALREADY_ENTITLED',
    });
    expect(await counterOf(app, person.user)).toEqual([]);
  });

  it('opens with the ad first, then charges no coins', async () => {
    const person = await viewer(app);
    await fund(app, person.user, { bucket: 'PURCHASED', amount: PRICE });
    const [episode] = await lockedEpisodes(1);
    const ads = serviceChannel(app);
    const session = await ads.start(person, episode!.id);
    await ads.prove(session);
    const answer = await buy(person, episode!);
    expect(answer.body).toMatchObject({ status: 'ALREADY_ENTITLED', debited: 0 });
    expect(await walletOf(app, person.user)).toMatchObject({ purchasedBalance: PRICE });
  });

  it('opens with an ad for a person without a wallet and creates none', async () => {
    const person = await viewer(app);
    const [episode] = await lockedEpisodes(1);
    const ads = serviceChannel(app);
    const session = await ads.start(person, episode!.id);
    await ads.prove(session);
    expect(await costOf(person, episode!)).toEqual({ coins: 0, slots: 1 });
    expect(await app.prisma.coinWallet.count({ where: { userId: person.user.id } })).toBe(0);
  });
});
