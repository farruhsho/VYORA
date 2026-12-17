import { routes } from '@platform/contracts';
import { Module } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { TestApp, type SignedIn } from '../../../test/harness';
import { OutboxService } from '../../kernel/events/outbox.service';
import { SettingsService } from '../../kernel/settings/settings.service';
import { contentHash } from '../../kernel/util/canonical-json';
import { DAY, addMs, iso } from '../../kernel/util/time';
import { GuestMergeContributors } from '../auth/auth.types';
import { UserDataContributors } from '../users/users.types';
import { AccessConfigService } from './access-config.service';
import { AccessModule } from './access.module';
import { WATCHED_EPISODES, type WatchedEpisodesPort } from './access.types';
import { EntitlementsService } from './entitlements.service';
import { buyUnlock, decide, giveStaffGrant, inTx } from './grants.fixture-spec';
import { actorOf, benefits, givePlan, makeEpisode, makeGuest, makeTitle } from './titles.fixture-spec';
import { UnlocksService } from './unlocks.service';

const { admin, users } = routes;

/** Stands in for `playback`, which is above access and tells who has watched something. */
@Module({
  providers: [
    {
      provide: WATCHED_EPISODES,
      useValue: {
        watchers: (ids) => Prisma.sql`
          SELECT user_id, guest_session_id, episode_id, series_id FROM watch_progress
           WHERE episode_id = ANY (${[...ids]}::uuid[]) AND max_position_ms > 0`,
      } satisfies WatchedEpisodesPort,
    },
  ],
})
class WatchedModule {}

let app: TestApp;
let owner: SignedIn;

beforeAll(async () => {
  app = await TestApp.start({ imports: [AccessModule, WatchedModule] });
  owner = await app.make.staff('owner');
});
afterAll(() => app.close());

const person = async () => actorOf(await app.make.user());
const audits = (entityId: string, action = 'access.config.change') =>
  app.prisma.auditLog.findMany({ where: { action, entityId } });

describe('changing the access settings (BR-100 to BR-113)', () => {
  it('TV-03: whoever has watched an episode keeps it when the free count drops', async () => {
    const title = await makeTitle(app, { episodes: 11 });
    const [nine, ten] = [title.episodes[8]!, title.episodes[9]!];
    const [u, v, guest] = [await app.make.user(), await app.make.user(), await makeGuest(app)];
    const now = app.clock.now();
    for (const who of [{ userId: u.id }, { guestSessionId: guest.guestSessionId }]) {
      await app.prisma.watchProgress.create({
        data: {
          ...who,
          episodeId: nine.id,
          seriesId: title.id,
          positionMs: 10_000,
          maxPositionMs: 30_000,
          durationMs: 120_000,
          clientTs: now,
          serverTs: now,
          platform: 'ANDROID',
        },
      });
    }
    const coinPrice = await app.get(SettingsService).get('access.episode_price_default_coins');
    const result = await owner.client.call(admin.updateSeriesAccess, {
      params: { seriesId: title.id },
      body: { freeEpisodeCount: 8, dryRun: false, note: 'Eight free episodes are enough' },
    });
    expect(result).toMatchObject({
      applied: true,
      access: { freeEpisodeCount: 8 },
      impact: {
        ranges: [
          { fromIndex: 1, toIndex: 8, access: 'FREE', coinPrice: null },
          { fromIndex: 9, toIndex: 11, access: 'LOCKED', coinPrice },
        ],
        episodesChanged: 2,
        grandfatheredUsers: 1,
        grandfatheredGuests: 1,
        warnings: [],
      },
    });
    const kept = { status: 'ALLOW', source: 'GRANTED_UNLOCK', until: null };
    expect(await decide(app, actorOf(u), nine)).toEqual(kept);
    expect(await decide(app, guest, nine)).toEqual(kept);
    expect(await decide(app, actorOf(u), ten)).toMatchObject({ status: 'LOCKED' });
    expect(await decide(app, actorOf(v), nine)).toMatchObject({ status: 'LOCKED' });
    expect(await app.prisma.episodeUnlock.findMany({ where: { userId: u.id } })).toMatchObject([
      { source: 'POLICY_GRANDFATHER', coinsSpent: 0, episodeId: nine.id },
    ]);
    expect(await audits(title.id)).toMatchObject([
      {
        actorUserId: owner.user.id,
        before: { freeEpisodeCount: 10 },
        after: { freeEpisodeCount: 8, grandfatheredUsers: 1, grandfatheredGuests: 1 },
        reasonText: 'Eight free episodes are enough',
      },
    ]);
  });

  it('shows the effect first and changes nothing', async () => {
    const title = await makeTitle(app, { episodes: 12 });
    const body = {
      freeEpisodeCount: 0,
      coinUnlockEnabled: false,
      adUnlockEnabled: false,
      episodes: [{ episodeId: title.episodes[1]!.id, accessOverride: 'FREE' as const }],
      dryRun: true,
      note: 'What would happen',
    };
    const params = { seriesId: title.id };
    const preview = await owner.client.call(admin.updateSeriesAccess, { params, body });
    expect(preview).toMatchObject({
      applied: false,
      access: { freeEpisodeCount: 0, coinUnlockEnabled: false },
      impact: {
        ranges: [
          { fromIndex: 1, toIndex: 1, access: 'LOCKED', coinPrice: null },
          { fromIndex: 2, toIndex: 2, access: 'FREE' },
          { fromIndex: 3, toIndex: 12, access: 'LOCKED' },
        ],
        episodesChanged: 11,
        warnings: ['NO_UNLOCK_METHOD'],
      },
    });
    const row = await app.prisma.series.findUniqueOrThrow({ where: { id: title.id } });
    expect(row).toMatchObject({ freeEpisodeCount: 10, coinUnlockEnabled: true });
    expect(await decide(app, await person(), title.episodes[0]!)).toMatchObject({ source: 'FREE' });
    expect(await audits(title.id)).toEqual([]);

    const real = await owner.client.call(admin.updateSeriesAccess, {
      params,
      body: { ...body, dryRun: false },
    });
    expect(real).toEqual({ ...preview, applied: true });
    expect(await decide(app, await person(), title.episodes[0]!)).toMatchObject({ status: 'LOCKED' });
    expect(await audits(title.id)).toHaveLength(1);
  });

  it('TV-62: follows the rule of BR-101 until a person sets a number', async () => {
    const change = async (seriesId: string, set: Record<string, unknown>) => {
      const { access } = await owner.client.call(admin.updateSeriesAccess, {
        params: { seriesId },
        body: { dryRun: false, note: 'Free episodes', ...set },
      });
      const row = await app.prisma.series.findUniqueOrThrow({ where: { id: seriesId } });
      expect(row).toMatchObject({
        freeEpisodeCount: access.freeEpisodeCount,
        freeEpisodeCountAuto: access.freeEpisodeCountAuto,
      });
      return [access.freeEpisodeCount, access.freeEpisodeCountAuto];
    };
    const auto = { freeEpisodeCountAuto: true };
    const draft = await makeTitle(app, { episodes: 5, isPublished: false });
    expect(await change(draft.id, auto)).toEqual([3, true]);
    // Another field does not take the series out of the rule.
    expect(await change(draft.id, { coinPriceDefault: 60 })).toEqual([3, true]);
    expect(await change(draft.id, { freeEpisodeCount: 1 })).toEqual([1, false]);
    expect(await change(draft.id, { ...auto, accessTier: 'PREMIUM_ONLY' })).toEqual([3, true]);

    const { id } = await makeTitle(app, { episodes: 10, series: { freeEpisodeCount: 2 } });
    expect(await change(id, auto)).toEqual([6, true]);
    // Once public, the rule takes no free episode away.
    expect(await change(id, { freeEpisodeCount: 8 })).toEqual([8, false]);
    expect(await change(id, auto)).toEqual([8, true]);
    expect(await change(id, { freeEpisodeCount: 2 })).toEqual([2, false]);

    const premium = await makeTitle(app, {
      episodes: 10,
      series: { accessTier: 'PREMIUM_ONLY', freeEpisodeCount: 0 },
    });
    expect(await change(premium.id, auto)).toEqual([3, true]);
  });

  it('changes one episode at once, also in copies that are cached', async () => {
    const early = addMs(app.clock.now(), DAY);
    const { episodes } = await makeTitle(app, { episodes: 2, overrides: { 2: { earlyAccessUntil: early } } });
    const actor = await person();
    const params = { episodeId: episodes[0]!.id };
    expect(await decide(app, actor, episodes[0]!)).toMatchObject({ status: 'ALLOW' });
    const { impact } = await owner.client.call(admin.updateEpisodeAccess, {
      params,
      body: { accessOverride: 'LOCKED', coinPrice: 90, dryRun: false, note: 'A finale' },
    });
    expect(impact).toMatchObject({
      ranges: [
        { fromIndex: 1, toIndex: 1, access: 'LOCKED', coinPrice: 90 },
        { fromIndex: 2, toIndex: 2, access: 'FREE' },
      ],
      episodesChanged: 1,
    });
    expect(await decide(app, actor, episodes[0]!)).toMatchObject({ status: 'LOCKED' });
    const second = { episodeId: episodes[1]!.id };
    expect(await decide(app, actor, episodes[1]!)).toMatchObject({ opensAt: iso(early) });
    const until = iso(addMs(early, DAY));
    await owner.client.call(admin.updateEpisodeAccess, {
      params: second,
      body: { earlyAccessUntil: until, dryRun: false, note: 'One more day for subscribers' },
    });
    expect(await decide(app, actor, episodes[1]!)).toMatchObject({
      reason: 'EARLY_RELEASE',
      opensAt: until,
    });
    await owner.client.call(admin.updateEpisodeAccess, {
      params: second,
      body: { earlyAccessUntil: null, accessOverride: 'INHERIT', dryRun: false, note: 'Open now' },
    });
    expect(await decide(app, actor, episodes[1]!)).toMatchObject({ status: 'ALLOW', source: 'FREE' });
  });

  it('keeps an episode that people could open out of an early release (BR-110, BR-250)', async () => {
    const title = await makeTitle(app, { episodes: 12 });
    const [first, twelve] = [title.episodes[0]!, title.episodes[11]!];
    const buyer = await app.make.user();
    await buyUnlock(app, buyer, twelve);
    const week = iso(addMs(app.clock.now(), 7 * DAY));
    const early = (episodeId: string, dryRun: boolean) =>
      owner.client.fail(admin.updateEpisodeAccess, {
        params: { episodeId },
        body: { earlyAccessUntil: week, dryRun, note: 'Early for subscribers' },
      });
    for (const dryRun of [true, false]) {
      expect(await early(twelve.id, dryRun)).toMatchObject({
        status: 422,
        code: 'VALIDATION_FAILED',
        details: [{ path: 'body.earlyAccessUntil' }],
      });
    }
    // Also an episode that was free, inside of a change of the whole series.
    const series = await owner.client.fail(admin.updateSeriesAccess, {
      params: { seriesId: title.id },
      body: { episodes: [{ episodeId: first.id, earlyAccessUntil: week }], dryRun: false, note: 'Early' },
    });
    expect(series.code).toBe('VALIDATION_FAILED');
    expect(await decide(app, actorOf(buyer), twelve)).toEqual({
      status: 'ALLOW',
      source: 'COIN_UNLOCK',
      until: null,
    });
    expect(await decide(app, await person(), first)).toMatchObject({ status: 'ALLOW', source: 'FREE' });

    // Nobody could open an episode before its first publication, so it may still begin early.
    const coming = await makeEpisode(app, title, { episodeNumber: 13, sequenceIndex: 13 }, false);
    await owner.client.call(admin.updateEpisodeAccess, {
      params: { episodeId: coming.id },
      body: { earlyAccessUntil: week, dryRun: false, note: 'Early for subscribers' },
    });
    expect(await app.prisma.episode.findUniqueOrThrow({ where: { id: coming.id } })).toMatchObject({
      earlyAccessUntil: new Date(week),
    });
  });

  it('refuses what makes no sense', async () => {
    const [title, other] = [await makeTitle(app, { episodes: 1 }), await makeTitle(app, { episodes: 1 })];
    const film = await makeTitle(app, {
      episodes: 1,
      series: { contentType: 'FILM', freeEpisodeCount: 0, adUnlockScope: 'FILM' },
    });
    const trailer = await makeEpisode(app, title, { kind: 'TRAILER', episodeNumber: 9, sequenceIndex: null });
    const refusal = async (seriesId: string, body: Record<string, unknown>) => {
      const { code } = await owner.client.fail(admin.updateSeriesAccess, {
        params: { seriesId },
        body: { dryRun: false, note: 'Nonsense', ...body },
      });
      return code;
    };
    const closing = (episodeId: string) => ({ episodes: [{ episodeId, accessOverride: 'LOCKED' }] });
    expect(await refusal(title.id, closing(other.episodes[0]!.id))).toBe('VALIDATION_FAILED');
    expect(await refusal(title.id, closing(trailer.id))).toBe('VALIDATION_FAILED');
    expect(await refusal(title.id, { accessTier: 'PREMIUM_ONLY', premiumEligible: false })).toBe(
      'VALIDATION_FAILED',
    );
    expect(await refusal(film.id, { freeEpisodeCount: 1 })).toBe('VALIDATION_FAILED');
    expect(await refusal(film.id, { adUnlockScope: 'SEASON' })).toBe('VALIDATION_FAILED');
    expect(await refusal(title.id, { freeEpisodeCountAuto: true, freeEpisodeCount: 1 })).toBe(
      'VALIDATION_FAILED',
    );
    expect(await refusal(film.id, { freeEpisodeCountAuto: true })).toBe('VALIDATION_FAILED');
    expect(await refusal(randomUUID(), { freeEpisodeCount: 1 })).toBe('NOT_FOUND');
    await app.prisma.series.update({ where: { id: other.id }, data: { status: 'REMOVED' } });
    expect(await refusal(other.id, { freeEpisodeCount: 1 })).toBe('INVALID_STATE');
  });

  it('belongs to people who may change prices', async () => {
    const title = await makeTitle(app, { episodes: 1 });
    const clients = [(await app.make.signedIn()).client, (await app.make.staff('support_agent')).client];
    for (const client of clients) {
      const error = await client.fail(admin.updateSeriesAccess, {
        params: { seriesId: title.id },
        body: { freeEpisodeCount: 0, dryRun: true, note: 'Let me' },
      });
      expect(error.status).toBe(403);
    }
  });

  it('gives other modules the same change inside of their transaction', async () => {
    const title = await makeTitle(app, { episodes: 2 });
    const reason = { reasonCode: 'OTHER' as const, reasonText: 'A bulk change' };
    const counts = await app.asPerson(owner, () =>
      app.prisma.inTransaction((tx) =>
        app
          .get(AccessConfigService)
          .change(tx, { seriesId: title.id, episodeId: null, set: { freeEpisodeCount: 1 } }, reason),
      ),
    );
    expect(counts).toEqual({ grandfatheredUsers: 0, grandfatheredGuests: 0 });
    expect(await decide(app, await person(), title.episodes[1]!)).toMatchObject({ status: 'LOCKED' });
  });
});

describe('plans (BR-600 to BR-626)', () => {
  it('stores a delivery that comes twice once', async () => {
    const user = await app.make.user();
    const publish = jest.spyOn(app.get(OutboxService), 'publish');
    const until = addMs(app.clock.now(), 30 * DAY);
    const subscriptionId = await givePlan(app, user, 'STANDARD', { until });
    await givePlan(app, user, 'STANDARD', { subscriptionId, until });
    const rows = await app.prisma.entitlement.findMany({
      where: { userId: user.id },
      include: { events: true },
    });
    expect(rows).toMatchObject([{ version: 0, state: 'ACTIVE', events: [{ toState: 'ACTIVE' }] }]);
    expect(publish.mock.calls.filter(([, name]) => name === 'entitlement.changed')).toHaveLength(1);
    publish.mockRestore();
  });

  it('keeps one row when deliveries of one purchase arrive at the same moment', async () => {
    const user = await app.make.user();
    const until = addMs(app.clock.now(), 30 * DAY);
    const subscriptionId = await givePlan(app, user, 'PREMIUM', { to: 'PENDING', until });
    await Promise.all([1, 2, 3].map(() => givePlan(app, user, 'PREMIUM', { subscriptionId, until })));
    const rows = await app.prisma.entitlement.findMany({ where: { userId: user.id } });
    expect(rows).toMatchObject([{ state: 'ACTIVE', version: 1 }]);
  });

  it('keeps the benefits of a paid period, and takes the best of two plans', async () => {
    const user = await app.make.user();
    const until = addMs(app.clock.now(), 30 * DAY);
    const subscriptionId = await givePlan(app, user, 'STANDARD', { until, over: { maxStreams: 2 } });
    // The plan became worse. This person has paid for the better one.
    await givePlan(app, user, 'STANDARD', { subscriptionId, to: 'GRACE', until, over: { maxStreams: 1 } });
    const at = app.clock.now();
    const effective = () => app.get(EntitlementsService).effective(user.id, at);
    expect((await effective()).benefits).toMatchObject({ tier: 'STANDARD', maxStreams: 2 });
    await app.asPerson(owner, () =>
      app.prisma.inTransaction(async (tx) => {
        const plan = await tx.subscriptionPlan.findFirstOrThrow({ where: { tier: 'PREMIUM' } });
        await app.get(EntitlementsService).grantComp(tx, {
          userId: user.id,
          planId: plan.id,
          benefits: benefits('PREMIUM'),
          startsAt: at,
          accessUntil: addMs(at, DAY),
          grantedBy: actorOf(owner.user),
          reason: { reasonCode: 'OTHER', reasonText: 'Sorry for the trouble' },
          approvalId: null,
          isTest: false,
        });
      }),
    );
    expect(await effective()).toMatchObject({
      accessUntil: until,
      benefits: { tier: 'PREMIUM', maxStreams: 4, contentAccess: 'ALL' },
    });
    const { client } = await app.make.signIn(user);
    expect(await client.call(users.getMe)).toMatchObject({ premium: { isActive: true } });
  });

  it('gives a person without a plan the free one', async () => {
    const { userId } = await person();
    expect(await app.get(EntitlementsService).effective(userId, app.clock.now())).toMatchObject({
      accessUntil: null,
      entitlements: [],
      benefits: { tier: 'FREE', maxStreams: 1, maxQualityHeight: 720 },
    });
  });

  it('closes plans whose time is over, with their history', async () => {
    const [ending, running] = [await app.make.user(), await app.make.user()];
    const until = addMs(app.clock.now(), DAY);
    await givePlan(app, ending, 'PREMIUM', { until });
    await givePlan(app, running, 'PREMIUM', { until: addMs(until, 1) });
    app.clock.set(until);
    expect((await app.jobs.runCron('access.expire-entitlements')).failed).toEqual([]);
    const read = (userId: string) =>
      app.prisma.entitlement.findFirstOrThrow({
        where: { userId },
        include: { events: { orderBy: { occurredAt: 'asc' } } },
      });
    expect(await read(running.id)).toMatchObject({ state: 'ACTIVE', accessUntil: addMs(until, 1) });
    const closed = await read(ending.id);
    expect(closed).toMatchObject({ state: 'EXPIRED', accessUntil: null });
    expect(closed.events.map(({ fromState, toState, actorType }) => [fromState, toState, actorType])).toEqual(
      [
        [null, 'ACTIVE', 'WEBHOOK'],
        ['ACTIVE', 'EXPIRED', 'SYSTEM'],
      ],
    );
  });
});

describe('unlocks (BR-250 to BR-253)', () => {
  it('takes one back once, after a second person agreed', async () => {
    const { episodes } = await makeTitle(app, { episodes: 1, series: { freeEpisodeCount: 0 } });
    const user = await app.make.user();
    const { unlockId } = (await buyUnlock(app, user, episodes[0]!))!;
    const payload = { unlockId };
    const createdAt = app.clock.now();
    const [second, executor] = [await app.make.staff('owner'), await app.make.staff('owner')];
    const { id: approvalId } = await app.prisma.approval.create({
      data: {
        action: 'UNLOCK_REVOKE',
        payload,
        payloadHash: contentHash(payload),
        requiredPermission: 'access.unlock.revoke',
        targetUserId: user.id,
        requestedById: second.user.id,
        requestReason: 'A stolen card paid for it',
        createdAt,
        expiresAt: addMs(createdAt, DAY),
      },
    });
    const revoke = () =>
      app.asPerson(executor, () =>
        app.prisma.inTransaction((tx) =>
          app.get(UnlocksService).revoke(tx, unlockId, { approvalId, reason: 'FRAUD', caseRef: 'CASE-1' }),
        ),
      );
    await revoke();
    await revoke();
    expect(await app.prisma.episodeUnlock.findUniqueOrThrow({ where: { id: unlockId } })).toMatchObject({
      revokedById: executor.user.id,
      revokeReason: 'FRAUD',
      revokeCaseRef: 'CASE-1',
    });
    expect(await audits(unlockId, 'access.unlock.revoke')).toMatchObject([
      { approvalId, reasonCode: 'FRAUD' },
    ]);
    expect(await decide(app, actorOf(user), episodes[0]!)).toMatchObject({ status: 'LOCKED' });
  });

  it('opens an episode once, also from several requests at the same moment', async () => {
    const { episodes } = await makeTitle(app, { episodes: 2, series: { freeEpisodeCount: 0 } });
    const user = await app.make.user();
    await buyUnlock(app, user, episodes[1]!);
    const results = await Promise.all([1, 2, 3].map(() => buyUnlock(app, user, episodes[0]!)));
    expect(results.filter((result) => result !== null)).toHaveLength(1);
    expect(await app.prisma.episodeUnlock.count({ where: { userId: user.id } })).toBe(2);
  });
});

describe('personal data', () => {
  it('exports what a person holds, and keeps purchases without words about the person', async () => {
    const title = await makeTitle(app, { episodes: 1, series: { freeEpisodeCount: 0 } });
    const user = await app.make.user();
    await buyUnlock(app, user, title.episodes[0]!);
    await givePlan(app, user, 'STANDARD');
    const grant = await giveStaffGrant(app, user, title.id, owner.user);
    const data = app.get(UserDataContributors).get('access')!;
    const files = new Map<string, unknown[]>();
    for await (const { path, content } of data.export(user.id))
      files.set(path, JSON.parse(String(content)) as unknown[]);
    expect(files.get('access/unlocks.json')).toMatchObject([{ source: 'COINS', coinsSpent: 50 }]);
    expect(files.get('access/plans.json')).toMatchObject([{ planTier: 'STANDARD', state: 'ACTIVE' }]);
    expect(files.get('access/grants.json')).toMatchObject([{ seriesId: title.id }]);

    await inTx(app, (tx) => data.erase(tx, user.id));
    const kept = await app.prisma.accessGrant.findUniqueOrThrow({ where: { id: grant.id } });
    expect(kept.reasonText).toBe('Erased with the account');
    expect(await app.prisma.episodeUnlock.count({ where: { userId: user.id } })).toBe(1);
  });

  it('moves the free episodes of a guest to the account once', async () => {
    const title = await makeTitle(app, { episodes: 2, series: { freeEpisodeCount: 0 } });
    const guest = await makeGuest(app);
    const user = await app.make.user();
    const { guestSessionId } = guest;
    for (const { id: episodeId } of title.episodes) {
      await app.prisma.guestGrant.create({
        data: { guestSessionId, episodeId, source: 'POLICY_GRANDFATHER' },
      });
    }
    const merge = app.get(GuestMergeContributors).get('access')!;
    expect(await merge.preview(guestSessionId)).toBe(2);
    const actor = actorOf(user);
    for (let run = 0; run < 2; run++)
      await app.as(actor, () => app.prisma.inTransaction((tx) => merge.merge(tx, guestSessionId, user.id)));
    expect(await merge.preview(guestSessionId)).toBe(0);
    expect(await app.prisma.episodeUnlock.findMany({ where: { userId: user.id } })).toMatchObject([
      { source: 'MERGE' },
      { source: 'MERGE' },
    ]);
    expect(await decide(app, actor, title.episodes[0]!)).toMatchObject({ source: 'GRANTED_UNLOCK' });
    expect(await decide(app, guest, title.episodes[0]!)).toMatchObject({ status: 'LOCKED' });
  });
});
