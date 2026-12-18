import './small-pool.fixture-spec';
import { routes } from '@platform/contracts';
import { TestApp } from '../../../test/harness';
import { HOUR } from '../../kernel/util/time';
import { makeTitle } from '../access/titles.fixture-spec';
import { AdsModule } from './ads.module';
import { COUNTRY, atOnce, enableAdmob, viewer, withTestKeys } from './ads.fixture-spec';
import { RewardPoliciesService } from './reward-policies.service';

const { wallet } = routes;
const STARTS = 8;

let app: TestApp;

beforeAll(async () => {
  app = await TestApp.start({ imports: [AdsModule], override: withTestKeys });
  await enableAdmob(app);
  // A rule with a minimum age of the account: the offer then reads the account, which it once did outside the lock.
  const owner = await app.make.staff('owner');
  await app.asSystem(() =>
    app.prisma.inTransaction((tx) =>
      app.get(RewardPoliciesService).publish(
        tx,
        {
          countryCode: COUNTRY,
          platform: null,
          isEnabled: true,
          dailyLimit: 15,
          weeklyLimit: null,
          titleDailyLimit: null,
          cooldownSeconds: 0,
          minAccountAgeHours: 1,
          requireVerifiedEmail: false,
          maxRiskScore: 69,
          allowedScopes: ['EPISODE', 'FILM'],
          durationMode: 'PERIOD',
          durationHours: 72,
          fixedEndAt: null,
          createdById: owner.user.id,
        },
        { reasonCode: 'TEST', reasonText: 'Accounts of at least one hour for a test of the pool' },
      ),
    ),
  );
});
afterAll(() => app.close());

describe('attempts of one account that queue for its counter', () => {
  it('never take the whole pool: more of them than connections all start, and others are served', async () => {
    const person = await viewer(app);
    const bystander = await viewer(app);
    app.clock.advance(2 * HOUR);
    const [tapper, other] = [
      await app.make.signIn(person.user, { countryCode: COUNTRY, platform: 'ANDROID' }),
      await app.make.signIn(bystander.user, { countryCode: COUNTRY, platform: 'ANDROID' }),
    ];
    const { episodes } = await makeTitle(app, { episodes: STARTS, series: { freeEpisodeCount: 0 } });

    // Four transactions wait for the counter of the person and hold every connection of the pool; then it is let go.
    const [starts, config] = await atOnce(person.user.id, 4, () =>
      Promise.all([
        Promise.all(
          episodes.map((episode) =>
            tapper.client.send(wallet.createAdSession, { body: { purpose: 'CONTENT_UNLOCK', episodeId: episode.id } }),
          ),
        ),
        other.client.send(wallet.getAdConfig),
      ]),
    );
    expect(starts.map(({ status }) => status)).toEqual(Array(STARTS).fill(201));
    expect(config.status).toBe(200);
    // Each tap replaced the one before: one attempt is starting, the others ended.
    const attempts = await app.prisma.rewardedUnlock.findMany({ where: { userId: person.user.id } });
    expect(attempts.map(({ status, failureCode }) => `${status}/${failureCode ?? ''}`).sort()).toEqual([
      'AD_REQUESTED/',
      ...Array(STARTS - 1).fill('FAILED/SUPERSEDED'),
    ]);
  });
});
