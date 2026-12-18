import { routes, type AccessDecision } from '@platform/contracts';
import { randomUUID } from 'node:crypto';
import { TestApp, type SignedIn } from '../../../test/harness';
import { AppError } from '../../common/errors/app-error';
import type { GuestActor } from '../../kernel/context/actor';
import { DAY, MINUTE, addMs, iso } from '../../kernel/util/time';
import { AccessModule } from './access.module';
import { AccessService } from './access.service';
import { EntitlementsService } from './entitlements.service';
import {
  buyUnlock,
  decide,
  giveAdUnlock,
  giveStaffGrant,
  giveUnlock,
  inTx,
  openWindow,
  viewerOf,
} from './grants.fixture-spec';
import {
  actorOf,
  benefits,
  givePlan,
  makeEpisode,
  makeGuest,
  makeTitle,
  type TestEpisode,
  type TestTitle,
  type TitleOptions,
} from './titles.fixture-spec';

const { playback, auth } = routes;
let app: TestApp;
let staff: SignedIn;

beforeAll(async () => {
  app = await TestApp.start({ imports: [AccessModule] });
  staff = await app.make.staff('owner');
});
afterAll(() => app.close());

const person = async (options?: Parameters<TestApp['make']['user']>[0]) =>
  actorOf(await app.make.user(options));
/** Two episodes that nobody gets for free. */
const closed = (over: TitleOptions = {}) =>
  makeTitle(app, { episodes: 2, ...over, series: { freeEpisodeCount: 0, ...over.series } });
const soon = () => addMs(app.clock.now(), 2 * DAY);

const FREE = { status: 'ALLOW', source: 'FREE', until: null };
/**
 * The coin offer of the wallet, at the default price: every title of these tests can be opened with coins. Ads and plans
 * offer nothing here, because no ad network is configured and no plan is on sale.
 */
const COINS = { type: 'COINS', price: 40, approximateMoney: null };
const LOCKED = { status: 'LOCKED', requiresAccount: false, offers: [COINS] };
const denied = (reason: string) => ({ status: 'DENY', reason });
const allowed = (source: string) => ({ status: 'ALLOW', source, until: null });
const allowedUntil = (source: string) => ({ status: 'ALLOW', source, until: expect.any(String) as string });

describe('the decision table (ARCHITECTURE section 8)', () => {
  interface Row {
    step: string;
    run: () => Promise<AccessDecision[]>;
    is: unknown[];
  }
  const rows: Row[] = [
    {
      step: '1. NOT_PUBLISHED: taken offline, deleted, or in a series that is offline',
      run: async () => {
        const title = await makeTitle(app, { episodes: 2, overrides: { 1: { status: 'UNPUBLISHED' } } });
        const offline = await makeTitle(app, { episodes: 1, series: { status: 'UNPUBLISHED' } });
        await app.prisma.episode.update({
          where: { id: title.episodes[1]!.id },
          data: { deletedAt: app.clock.now() },
        });
        const actor = await person();
        return Promise.all(
          [...title.episodes, ...offline.episodes].map((episode) => decide(app, actor, episode)),
        );
      },
      is: [denied('NOT_PUBLISHED'), denied('NOT_PUBLISHED'), denied('NOT_PUBLISHED')],
    },
    {
      step: '2. GEO_BLOCKED: a country outside of the list, and an unknown country',
      run: async () => {
        const { episodes } = await makeTitle(app, {
          episodes: 1,
          series: { geoMode: 'ALLOW_LIST', geoCountryCodes: ['KG'] },
        });
        const actor = await person();
        return [
          await decide(app, actor, episodes[0]!, 'KG'),
          await decide(app, actor, episodes[0]!, 'DE'),
          await decide(app, actor, episodes[0]!),
        ];
      },
      is: [FREE, denied('GEO_BLOCKED'), denied('GEO_BLOCKED')],
    },
    {
      step: '3. RATING_RESTRICTED: above the age',
      run: async () => {
        const { episodes } = await makeTitle(app, { episodes: 1, series: { rating: 'AGE_18' } });
        return [
          await decide(app, await person({ ageYears: 16 }), episodes[0]!),
          await decide(app, await makeGuest(app), episodes[0]!),
          await decide(app, await person(), episodes[0]!),
        ];
      },
      is: [denied('RATING_RESTRICTED'), denied('RATING_RESTRICTED'), FREE],
    },
    {
      step: '4. ACCOUNT_RESTRICTED: a suspended account, also for a free episode',
      run: async () => {
        const { episodes } = await makeTitle(app, { episodes: 1 });
        return [await decide(app, { ...(await person()), status: 'SUSPENDED' }, episodes[0]!)];
      },
      is: [denied('ACCOUNT_RESTRICTED')],
    },
    {
      step: '5. FREE: the trailer of a premium series, for a guest, a person and a subscriber',
      run: async () => {
        const title = await closed({ series: { accessTier: 'PREMIUM_ONLY' } });
        // As the catalogue makes it: a trailer belongs to no season.
        const trailer = await makeEpisode(app, title, {
          kind: 'TRAILER',
          episodeNumber: 90,
          sequenceIndex: null,
          seasonId: null,
        });
        const subscriber = await app.make.user();
        await givePlan(app, subscriber, 'PREMIUM');
        return [
          await decide(app, await makeGuest(app), trailer),
          await decide(app, await person(), trailer),
          await decide(app, actorOf(subscriber), trailer),
        ];
      },
      is: [FREE, FREE, FREE],
    },
    {
      step: '6. Early release: a staff grant, an early window or a plan with early access',
      run: async () => {
        const title = await closed({ overrides: { 1: { earlyAccessUntil: soon() } } });
        const windowed = await closed({ overrides: { 1: { earlyAccessUntil: soon() } } });
        const [granted, subscriber] = [await app.make.user(), await app.make.user()];
        await giveStaffGrant(app, granted, title.id, staff.user);
        await givePlan(app, subscriber, 'PREMIUM');
        await openWindow(app, { seriesId: windowed.id }, { includesEarlyAccess: true });
        return [
          await decide(app, actorOf(granted), title.episodes[0]!),
          await decide(app, await person(), windowed.episodes[0]!),
          await decide(app, actorOf(subscriber), title.episodes[0]!),
        ];
      },
      is: [allowed('ADMIN_GRANT'), allowedUntil('PROMO'), allowedUntil('PREMIUM')],
    },
    {
      step: '7. EARLY_RELEASE: for everybody else, also inside of the free count and with a lower plan',
      run: async () => {
        const title = await closed({
          series: { freeEpisodeCount: 5 },
          overrides: { 1: { earlyAccessUntil: soon() } },
        });
        const subscriber = await app.make.user();
        await givePlan(app, subscriber, 'STANDARD');
        await openWindow(app, { seriesId: title.id });
        return [
          await decide(app, actorOf(subscriber), title.episodes[0]!),
          await decide(app, await makeGuest(app), title.episodes[0]!),
        ];
      },
      is: [false, true].map((requiresAccount) => ({
        status: 'LOCKED_PREMIUM',
        requiresAccount,
        reason: 'EARLY_RELEASE',
        opensAt: expect.any(String) as string,
        offers: [],
      })),
    },
    {
      step: '8. FREE: inside of the free count, or made free',
      run: async () => {
        const title = await closed({
          series: { freeEpisodeCount: 1 },
          overrides: { 2: { accessOverride: 'FREE' } },
        });
        const guest = await makeGuest(app);
        return Promise.all(title.episodes.map((episode) => decide(app, guest, episode)));
      },
      is: [FREE, FREE],
    },
    {
      step: '9. GRANTED_UNLOCK: a guest who watched it while it was free',
      run: async () => {
        const title = await closed();
        const guest = await makeGuest(app);
        await app.prisma.guestGrant.create({
          data: {
            guestSessionId: guest.guestSessionId,
            episodeId: title.episodes[0]!.id,
            source: 'POLICY_GRANDFATHER',
          },
        });
        return [await decide(app, guest, title.episodes[0]!)];
      },
      is: [allowed('GRANTED_UNLOCK')],
    },
    {
      step: '10. Without an account: sign up first, also during a free window',
      run: async () => {
        const title = await closed({ overrides: { 2: { accessOverride: 'PREMIUM_ONLY' } } });
        await openWindow(app, { seriesId: title.id });
        return [
          await decide(app, await makeGuest(app), title.episodes[0]!),
          await decide(app, { kind: 'anonymous' }, title.episodes[1]!),
        ];
      },
      is: [
        { ...LOCKED, requiresAccount: true },
        {
          status: 'LOCKED_PREMIUM',
          requiresAccount: true,
          reason: 'PREMIUM_ONLY',
          opensAt: null,
          offers: [],
        },
      ],
    },
    {
      step: '11. ADMIN_GRANT: before everything else, until it ends',
      run: async () => {
        const title = await closed();
        const [user, late] = [await app.make.user(), await app.make.user()];
        await giveStaffGrant(app, user, title.id, staff.user);
        await givePlan(app, user, 'PREMIUM');
        const now = app.clock.now();
        const grant = await giveStaffGrant(app, late, title.id, staff.user, addMs(now, MINUTE));
        app.clock.set(grant.expiresAt!);
        return [
          await decide(app, actorOf(user), title.episodes[0]!),
          await decide(app, actorOf(late), title.episodes[0]!),
        ];
      },
      is: [allowed('ADMIN_GRANT'), LOCKED],
    },
    {
      step: '12. PROMO: a free window, only in its countries',
      run: async () => {
        const { episodes } = await closed();
        await openWindow(app, { episodeId: episodes[0]!.id }, { countryCodes: ['KG'] });
        const actor = await person();
        return [
          await decide(app, actor, episodes[0]!, 'KG'),
          await decide(app, actor, episodes[0]!, 'KZ'),
          await decide(app, actor, episodes[1]!, 'KG'),
        ];
      },
      is: [allowedUntil('PROMO'), LOCKED, LOCKED],
    },
    {
      step: '13. PREMIUM: a plan, but not for a title outside of the plans',
      run: async () => {
        const [title, outside] = [await closed(), await closed({ series: { premiumEligible: false } })];
        const user = await app.make.user();
        await givePlan(app, user, 'STANDARD');
        return [
          await decide(app, actorOf(user), title.episodes[0]!),
          await decide(app, actorOf(user), outside.episodes[0]!),
        ];
      },
      is: [allowedUntil('PREMIUM'), LOCKED],
    },
    {
      step: '14. COIN_UNLOCK or GRANTED_UNLOCK: bought or given',
      run: async () => {
        const { episodes } = await closed();
        const user = await app.make.user();
        await buyUnlock(app, user, episodes[0]!);
        await giveUnlock(app, user, episodes[1]!, staff.user);
        return Promise.all(episodes.map((episode) => decide(app, actorOf(user), episode)));
      },
      is: [allowed('COIN_UNLOCK'), allowed('GRANTED_UNLOCK')],
    },
    {
      step: '15. AD_UNLOCK: this episode, or the whole season',
      run: async () => {
        const { episodes, seasonId } = await closed();
        const [one, season] = [await app.make.user(), await app.make.user()];
        await giveAdUnlock(app, one, episodes[0]!);
        await giveAdUnlock(app, season, episodes[0]!, { scope: 'SEASON', seasonId });
        return [
          await decide(app, actorOf(one), episodes[0]!),
          await decide(app, actorOf(one), episodes[1]!),
          await decide(app, actorOf(season), episodes[1]!),
        ];
      },
      is: [allowedUntil('AD_UNLOCK'), LOCKED, allowedUntil('AD_UNLOCK')],
    },
    {
      step: '16. PREMIUM_ONLY: also with the standard plan',
      run: async () => {
        const { episodes } = await closed({ series: { accessTier: 'PREMIUM_ONLY' } });
        const user = await app.make.user();
        await givePlan(app, user, 'STANDARD');
        return [
          await decide(app, await person(), episodes[0]!),
          await decide(app, actorOf(user), episodes[0]!),
        ];
      },
      is: [1, 2].map(() => ({
        status: 'LOCKED_PREMIUM',
        requiresAccount: false,
        reason: 'PREMIUM_ONLY',
        opensAt: null,
        offers: [],
      })),
    },
    {
      step: '17. LOCKED: the offers of the modules that can keep them',
      run: async () => [await decide(app, await person(), (await closed()).episodes[0]!)],
      is: [LOCKED],
    },
  ];
  it.each(rows)('$step', async ({ run, is }) => {
    expect(await run()).toEqual(is);
  });

  it('ends a temporary grant at its moment, and not when a job runs', async () => {
    const { id, episodes } = await closed();
    const actor = await person();
    const until = await openWindow(app, { seriesId: id }, { endsAt: addMs(app.clock.now(), MINUTE) });
    expect(await decide(app, actor, episodes[0]!)).toEqual({ ...allowed('PROMO'), until: iso(until) });
    app.clock.advance(MINUTE);
    expect(await decide(app, actor, episodes[0]!)).toEqual(LOCKED);
  });

  it('opens nothing for a real person with test value (BR-801)', async () => {
    const { episodes } = await closed();
    const tester = await app.make.user({ data: { isTestAccount: true } });
    await giveUnlock(app, tester, episodes[0]!, staff.user, true);
    expect(await decide(app, actorOf(tester), episodes[0]!)).toEqual(allowed('GRANTED_UNLOCK'));
    const real = { ...(await viewerOf(app, actorOf(tester))), isTest: false };
    expect((await app.get(AccessService).resolve(real, episodes[0]!.id)).decision).toEqual(LOCKED);
  });

  it('says NOT_FOUND for an episode that was never public, like for one that does not exist', async () => {
    const { episodes } = await makeTitle(app, { episodes: 1, isPublished: false });
    const client = app.client();
    client.guestToken = (await client.call(auth.createGuestSession, { body: {} })).token;
    for (const episodeId of [episodes[0]!.id, randomUUID()]) {
      const error = await client.fail(playback.getEpisodeAccess, { params: { episodeId } });
      expect(error).toMatchObject({ status: 404, code: 'NOT_FOUND' });
    }
  });

  it('decides inside of a transaction with what the transaction has written', async () => {
    const { episodes } = await closed();
    const user = await app.make.user();
    const viewer = await viewerOf(app, actorOf(user));
    await inTx(app, async (tx) => {
      const before = await app.get(AccessService).resolve(viewer, episodes[0]!.id, { tx });
      expect(before.decision).toEqual(LOCKED);
      await buyUnlock(app, user, episodes[0]!, tx);
      const after = await app.get(AccessService).resolve(viewer, episodes[0]!.id, { tx });
      expect(after.decision).toEqual(allowed('COIN_UNLOCK'));
    });
  });

  it('decides about an episode that belongs to no season', async () => {
    const title = await closed();
    const loose = await makeEpisode(app, title, { episodeNumber: 3, sequenceIndex: 3, seasonId: null });
    const user = await app.make.user();
    expect(await decide(app, actorOf(user), loose)).toEqual(LOCKED);
    await buyUnlock(app, user, loose);
    expect(await decide(app, actorOf(user), loose)).toEqual(allowed('COIN_UNLOCK'));
  });

  it('gives the picture of the plan also on a free episode, once the plan has begun (BR-223)', async () => {
    const title = await makeTitle(app, { episodes: 2, series: { freeEpisodeCount: 1 } });
    const [free, locked] = title.episodes as [TestEpisode, TestEpisode];
    const user = await app.make.user();
    const resolve = async (episode: TestEpisode) => {
      const viewer = await viewerOf(app, actorOf(user));
      return app.asSystem(() => app.get(AccessService).resolve(viewer, episode.id));
    };
    const freeHeight = (await app.get(EntitlementsService).freePlan()).maxQualityHeight;
    expect((await resolve(free)).maxHeight).toBe(freeHeight);
    // Promo days stacked after a present of the team: they wait for their turn.
    const startsAt = addMs(app.clock.now(), 7 * DAY);
    await app.asPerson(staff, () =>
      app.prisma.inTransaction(async (tx) => {
        const plan = await tx.subscriptionPlan.findFirstOrThrow({ where: { tier: 'PREMIUM' } });
        await app.get(EntitlementsService).grantComp(tx, {
          userId: user.id,
          planId: plan.id,
          benefits: benefits('PREMIUM'),
          startsAt,
          accessUntil: addMs(startsAt, 30 * DAY),
          grantedBy: actorOf(staff.user),
          reason: { reasonCode: 'OTHER', reasonText: 'Next month is on us' },
          approvalId: null,
          isTest: false,
        });
      }),
    );
    expect(await resolve(free)).toMatchObject({ decision: FREE, maxHeight: freeHeight });
    expect((await resolve(locked)).decision).toEqual(LOCKED);
    expect((await app.get(EntitlementsService).effective(user.id, app.clock.now())).benefits).toMatchObject({
      tier: 'FREE',
      maxStreams: 1,
    });
    app.clock.set(startsAt);
    expect(await resolve(free)).toMatchObject({ decision: FREE, maxHeight: 1080 });
    expect((await resolve(locked)).decision).toEqual(allowedUntil('PREMIUM'));
    expect((await app.get(EntitlementsService).effective(user.id, startsAt)).benefits).toMatchObject({
      tier: 'PREMIUM',
      maxStreams: 4,
    });
  });

  it('turns a refusal into the error of the rule', () => {
    const access = app.get(AccessService);
    const locked = access.toError({ status: 'LOCKED', requiresAccount: true, offers: [] });
    expect(locked).toBeInstanceOf(AppError);
    expect(locked).toMatchObject({
      code: 'ENTITLEMENT_REQUIRED',
      details: { status: 'LOCKED', requiresAccount: true },
    });
    expect(access.toError({ status: 'DENY', reason: 'GEO_BLOCKED' }).code).toBe('GEO_BLOCKED');
    expect(() => access.toError({ status: 'ALLOW', source: 'FREE', until: null })).toThrow();
  });
});

describe('vectors of BUSINESS_RULES', () => {
  let guest: GuestActor;
  let title: TestTitle;
  beforeAll(async () => {
    guest = await makeGuest(app);
    title = await makeTitle(app, { episodes: 21 });
  });

  it('TV-01: episode 10 is free for a guest, episode 11 needs an account', async () => {
    expect(await decide(app, guest, title.episodes[9]!)).toEqual(FREE);
    expect(await decide(app, guest, title.episodes[10]!)).toEqual({ ...LOCKED, requiresAccount: true });
  });

  it('TV-18: access during the grace period, none on hold', async () => {
    const user = await app.make.user();
    const until = addMs(app.clock.now(), 3 * DAY);
    const subscriptionId = await givePlan(app, user, 'PREMIUM');
    await givePlan(app, user, 'PREMIUM', { subscriptionId, to: 'GRACE', until });
    expect(await decide(app, actorOf(user), title.episodes[11]!)).toEqual({
      ...allowed('PREMIUM'),
      until: iso(until),
    });
    await givePlan(app, user, 'PREMIUM', { subscriptionId, to: 'ON_HOLD', until });
    expect(await decide(app, actorOf(user), title.episodes[11]!)).toEqual(LOCKED);
  });

  it('TV-19: without renewal the access lasts until the end of the period', async () => {
    const user = await app.make.user();
    const end = addMs(app.clock.now(), 3 * DAY);
    const subscriptionId = await givePlan(app, user, 'PREMIUM', { until: end });
    await givePlan(app, user, 'PREMIUM', { subscriptionId, until: end, autoRenew: false });
    app.clock.set(addMs(end, -1));
    expect(await decide(app, actorOf(user), title.episodes[11]!)).toMatchObject({ source: 'PREMIUM' });
    app.clock.set(end);
    expect(await decide(app, actorOf(user), title.episodes[11]!)).toEqual(LOCKED);
    await givePlan(app, user, 'PREMIUM', { subscriptionId, to: 'EXPIRED', until: end });
    expect(await decide(app, actorOf(user), title.episodes[11]!)).toEqual(LOCKED);
  });

  it('TV-20: the plan comes before a coin unlock, and the unlock stays after the plan', async () => {
    const user = await app.make.user();
    await buyUnlock(app, user, title.episodes[19]!);
    const until = addMs(app.clock.now(), DAY);
    await givePlan(app, user, 'PREMIUM', { until });
    expect(await decide(app, actorOf(user), title.episodes[19]!)).toMatchObject({ source: 'PREMIUM' });
    expect(await decide(app, actorOf(user), title.episodes[20]!)).toMatchObject({ source: 'PREMIUM' });
    app.clock.set(until);
    expect(await decide(app, actorOf(user), title.episodes[19]!)).toEqual(allowed('COIN_UNLOCK'));
    expect(await decide(app, actorOf(user), title.episodes[20]!)).toEqual(LOCKED);
  });
});
