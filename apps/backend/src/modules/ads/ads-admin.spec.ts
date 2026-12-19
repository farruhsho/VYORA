import { ROLE_KEYS, routes, type AdminSetRewardPolicyRequest, type RoleKey } from '@platform/contracts';
import { TestApp, type SignedIn } from '../../../test/harness';
import { AppConfig } from '../../config/app-config.service';
import { AuditService } from '../../kernel/audit/audit.service';
import { Clock } from '../../kernel/clock/clock';
import { ContextService } from '../../kernel/context/request-context';
import { PortsService } from '../../kernel/ports/ports';
import { DAY, MINUTE, addMs } from '../../kernel/util/time';
import { actorOf, makeTitle, type TestTitle } from '../access/titles.fixture-spec';
import { AdProvidersService } from './ad-providers.service';
import { AdmobVerifier } from './admob';
import { AdsAdminService } from './ads-admin.service';
import { AdsData } from './ads.data';
import { AdsModule } from './ads.module';
import { AdsService } from './ads.service';
import {
  COUNTRY,
  TestAdmobKeys,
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
} from './ads.fixture-spec';

const { admin, finance, wallet, playback, webhooks } = routes;

let app: TestApp;
let owner: SignedIn;

beforeAll(async () => {
  app = await TestApp.start({ imports: [AdsModule], override: withTestKeys });
  owner = await app.make.staff('owner');
});
afterAll(() => app.close());

const title = (episodes: number): Promise<TestTitle> =>
  makeTitle(app, { episodes, series: { freeEpisodeCount: 0 } });

const rule = (over: Partial<AdminSetRewardPolicyRequest> = {}): AdminSetRewardPolicyRequest => ({
  countryCode: 'KZ',
  platform: null,
  isEnabled: true,
  dailyLimit: 25,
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
  reasonText: 'A rule for a test of the limits',
  ...over,
});

/** The owner signs in again: a change of the rules needs a fresh sign-in. */
const freshOwner = async (): Promise<SignedIn> => {
  owner = await app.make.signIn(owner.user, {}, true);
  return owner;
};

describe('a network without credentials', () => {
  it('waits for configuration, offers nothing and refuses callbacks', async () => {
    const person = await viewer(app);
    const { episodes } = await title(1);
    const { decision } = await person.client.call(playback.getEpisodeAccess, {
      params: { episodeId: episodes[0]!.id },
    });
    expect('offers' in decision && decision.offers.some((offer) => offer.type === 'REWARDED_AD')).toBe(false);
    expect(await httpChannel(app).refusal(person, episodes[0]!.id)).toMatchObject({
      status: 503,
      code: 'INTEGRATION_AWAITING_CONFIGURATION',
    });
    expect(await person.client.call(wallet.getAdConfig)).toMatchObject({
      status: 'AWAITING_CONFIGURATION',
      placements: [],
    });
    for (const network of ['admob', 'gam-web', 'applixir'] as const) {
      const refused = await app.client().fail(webhooks.receiveAdVerification, { params: { network } });
      expect([network, refused.status, refused.code]).toEqual([
        network,
        503,
        'INTEGRATION_AWAITING_CONFIGURATION',
      ]);
    }
    const config = await (await freshOwner()).client.call(admin.getAdConfig);
    expect(
      config.providers.find(({ network, platform }) => network === 'ADMOB' && platform === 'ANDROID'),
    ).toMatchObject({
      status: 'AWAITING_CONFIGURATION',
      proofLevel: 'SERVER_VERIFIED',
    });
    expect(config.consent.every(({ isReady }) => !isReady)).toBe(true);
  });

  it('cannot be switched on without its public id, and goes live with it', async () => {
    const { client } = await freshOwner();
    const android = (await client.call(admin.getAdConfig)).providers.find(
      ({ network, platform }) => network === 'ADMOB' && platform === 'ANDROID',
    )!;
    const params = { adProviderId: android.id };
    expect(await client.fail(admin.updateAdProvider, { params, body: { status: 'ACTIVE' } })).toMatchObject({
      status: 503,
      code: 'INTEGRATION_AWAITING_CONFIGURATION',
    });
    const live = await client.call(admin.updateAdProvider, {
      params,
      body: {
        status: 'ACTIVE',
        config: { appId: 'ca-app-pub-3940256099942544~3347511713' },
        contentUnlockApproved: true,
        policySourceUrl: 'https://support.google.com/admob/answer/6128543',
        note: 'Rewarded ads that open an episode are allowed by the AdMob policy',
      },
    });
    expect(live).toMatchObject({
      status: 'ACTIVE',
      contentUnlockApproved: true,
      clientAttestedAllowed: false,
    });
    expect(live.policyCheckedAt).not.toBeNull();
    const [audit] = await app.prisma.auditLog.findMany({
      where: { action: 'ads.provider.update', entityId: android.id },
    });
    expect(audit).toMatchObject({
      before: { status: 'AWAITING_CONFIGURATION', contentUnlockApproved: false },
      after: { status: 'ACTIVE', contentUnlockApproved: true },
    });
    // AdMob proves every view, so views without a proof cannot be allowed for it (BR-521).
    expect(
      (await client.fail(admin.updateAdProvider, { params, body: { clientAttestedAllowed: true } })).code,
    ).toBe('INVALID_STATE');
  });
});

describe('production', () => {
  const production = { isProduction: true, get: () => true } as unknown as AppConfig;

  it('refuses a test ad unit and the key that a test made', async () => {
    const providers = new AdProvidersService(app.prisma, production, app.get(Clock));
    await enableAdmob(app);
    // Google's sample unit is the only rewarded unit here, so production finds no network to show.
    expect(await providers.forUnlock('ANDROID', { isTest: false })).toEqual({ reason: 'NO_NETWORK' });
    expect(
      await new AdProvidersService(app.prisma, app.get(AppConfig), app.get(Clock)).forUnlock('ANDROID', {
        isTest: false,
      }),
    ).toMatchObject({ placement: { isTestUnit: true } });

    const verifier = new AdmobVerifier(new TestAdmobKeys() as never, production);
    const query = signedQuery({ customData: null, userId: null, timestamp: app.clock.now() });
    await expect(verifier.verify(query)).rejects.toMatchObject({ code: 'WEBHOOK_SIGNATURE_INVALID' });

    const placements = new AdsAdminService(
      app.prisma,
      providers,
      app.get(AuditService),
      app.get(ContextService),
      production,
      app.get(Clock),
      app.get(PortsService),
    );
    const sample = {
      key: 'sample',
      format: 'REWARDED' as const,
      platform: 'ANDROID' as const,
      network: 'ADMOB' as const,
      adUnitId: 'ca-app-pub-3940256099942544/1033173712',
      isTestUnit: true,
      enabled: true,
      rewardAmount: null,
    };
    await expect(app.asPerson(owner, () => placements.createPlacement(sample))).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    });
    // A unit of Google's sample publisher serves only test ads, whatever its mark says.
    await expect(
      app.asPerson(owner, () => placements.createPlacement({ ...sample, isTestUnit: false })),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED', details: [{ path: 'body.adUnitId' }] });
    const unit = await app.prisma.adPlacement.findFirstOrThrow({
      where: { platform: 'ANDROID', network: 'ADMOB' },
    });
    await expect(
      app.asPerson(owner, () => placements.updatePlacement(unit.id, { isTestUnit: false })),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED', details: [{ path: 'body.adUnitId' }] });

    // Marked as a real unit past this service, it is still never served in production.
    await app.prisma.adPlacement.update({ where: { id: unit.id }, data: { isTestUnit: false } });
    const person = await viewer(app);
    const isProduction = jest.spyOn(app.get(AppConfig), 'isProduction', 'get').mockReturnValue(true);
    try {
      expect(await providers.forUnlock('ANDROID', { isTest: false })).toEqual({ reason: 'NO_NETWORK' });
      const actor = actorOf(person.user, { sessionId: person.sessionId });
      const answer = await app.as(actor, () => app.get(AdsService).config(actor), {
        platform: 'ANDROID',
        countryCode: COUNTRY,
      });
      expect(answer).toMatchObject({ status: 'ACTIVE', placements: [] });
    } finally {
      isProduction.mockRestore();
      await app.prisma.adPlacement.update({ where: { id: unit.id }, data: { isTestUnit: true } });
    }
  });
});

describe('the rules of rewarded unlocks', () => {
  const others = ROLE_KEYS.filter((role): role is Exclude<RoleKey, 'owner'> => role !== 'owner');

  it.each(others)('are changed by nobody but the owner: %s gets 403', async (role) => {
    const { client } = await app.make.staff(role);
    const [live] = (await (await freshOwner()).client.call(admin.listRewardPolicies, { query: {} })).items;
    const refused = [
      await client.fail(admin.setRewardPolicy, { body: rule() }),
      await client.fail(admin.retireRewardPolicy, {
        params: { rewardPolicyId: live!.id },
        body: { reasonCode: 'OTHER', reasonText: 'Not allowed to end it' },
      }),
      await client.fail(admin.updateAdRules, { body: { set: [], remove: [] } }),
    ];
    expect(refused.map(({ status }) => status)).toEqual([403, 403, 403]);
  });

  it('need a fresh sign-in of the owner and keep before and after in the audit', async () => {
    await freshOwner();
    app.clock.advance(6 * MINUTE);
    expect((await owner.client.fail(admin.setRewardPolicy, { body: rule() })).code).toBe('REAUTH_REQUIRED');
    const { client } = await freshOwner();
    const first = await client.call(admin.setRewardPolicy, {
      body: rule({ countryCode: 'UZ', dailyLimit: 20 }),
    });
    const second = await client.call(admin.setRewardPolicy, {
      body: rule({ countryCode: 'UZ', dailyLimit: 18 }),
    });
    expect(second).toMatchObject({
      countryCode: 'UZ',
      dailyLimit: 18,
      retiredAt: null,
      createdBy: { id: owner.user.id },
    });
    const audits = await app.prisma.auditLog.findMany({
      where: { action: 'ads.reward_policy.publish', entityId: second.id },
    });
    expect(audits).toMatchObject([
      {
        actorUserId: owner.user.id,
        before: { countryCode: 'UZ', dailyLimit: 20, version: first.version, retiredAt: null },
        after: { countryCode: 'UZ', dailyLimit: 18, version: second.version },
        reasonText: 'A rule for a test of the limits',
      },
    ]);
    const retired = await client.call(admin.retireRewardPolicy, {
      params: { rewardPolicyId: second.id },
      body: { reasonCode: 'OTHER', reasonText: 'Back to the default rule' },
    });
    expect(retired.retiredAt).not.toBeNull();
    expect(
      (
        await client.fail(admin.retireRewardPolicy, {
          params: { rewardPolicyId: second.id },
          body: { reasonCode: 'OTHER', reasonText: 'Back to the default rule' },
        })
      ).code,
    ).toBe('INVALID_STATE');
    const { items } = await client.call(admin.listRewardPolicies, { query: { includeRetired: true } });
    expect(
      items
        .filter(({ countryCode }) => countryCode === 'UZ')
        .map(({ dailyLimit }) => dailyLimit)
        .sort(),
    ).toEqual([18, 20]);
  });
});

describe('views without a proof, allowed by the owner (TV-64)', () => {
  it('open one episode, use a slot, stay CLIENT_ATTESTED, and stop when switched off', async () => {
    const browser = await app.make.signedIn({
      countryCode: COUNTRY,
      platform: 'WEB',
      data: { isTestAccount: true },
    });
    const { episodes } = await title(3);
    const start = (episodeId: string) =>
      browser.client.send(wallet.createAdSession, { body: { purpose: 'CONTENT_UNLOCK', episodeId } });
    const report = (adSessionId: string, event: 'SHOWN' | 'EARNED') =>
      browser.client.call(wallet.reportAdSession, { params: { adSessionId }, body: { event } });
    const { client } = await freshOwner();
    const yandex = (await client.call(admin.getAdConfig)).providers.find(
      ({ network }) => network === 'YANDEX_WEB',
    )!;
    const allow = (allowed: boolean) =>
      client.call(admin.updateAdProvider, {
        params: { adProviderId: yandex.id },
        body: {
          status: 'ACTIVE',
          contentUnlockApproved: allowed,
          clientAttestedAllowed: allowed,
          policySourceUrl: 'https://yandex.ru/support/partner2/web/products-rewarded/intro.html',
        },
      });
    // Yandex shows ads, but without the owner's acceptance the report of the browser opens nothing: no offer at all.
    await allow(false);
    expect(
      await browser.client.fail(wallet.createAdSession, {
        body: { purpose: 'CONTENT_UNLOCK', episodeId: episodes[0]!.id },
      }),
    ).toMatchObject({
      status: 403,
      code: 'AD_NOT_ELIGIBLE',
    });
    expect(await allow(true)).toMatchObject({
      clientAttestedAllowed: true,
      proofLevel: 'CLIENT_ATTESTED',
    });
    const allowance = await app.prisma.adProvider.findUniqueOrThrow({ where: { id: yandex.id } });
    expect(allowance).toMatchObject({ clientAttestedAllowedById: owner.user.id });
    expect(allowance.clientAttestedAllowedAt).not.toBeNull();
    await client.call(admin.createAdPlacement, {
      body: {
        key: 'episode_unlock',
        format: 'REWARDED',
        platform: 'WEB',
        network: 'YANDEX_WEB',
        adUnitId: 'R-A-0000000-1',
        isTestUnit: true,
        enabled: true,
        rewardAmount: null,
      },
    });

    const first = (await start(episodes[1]!.id)).body as { id: string };
    await report(first.id, 'SHOWN');
    expect((await report(first.id, 'EARNED')).unlock).toMatchObject({
      status: 'UNLOCKED',
      quota: { usedToday: 1 },
    });
    expect(await unlocksOf(app, browser.user)).toMatchObject([
      {
        status: 'UNLOCKED',
        verificationState: 'CLIENT_ATTESTED',
        network: 'YANDEX_WEB',
        providerEventId: null,
      },
    ]);
    const list = await (
      await app.make.staff('finance')
    ).client.call(finance.listRewardedUnlocks, {
      query: { userId: browser.user.id, includeTest: true },
    });
    expect(list.items.map(({ verificationState }) => verificationState)).toEqual(['CLIENT_ATTESTED']);

    const second = (await start(episodes[2]!.id)).body as { id: string };
    await report(second.id, 'SHOWN');
    await allow(false);
    expect((await report(second.id, 'EARNED')).unlock!.status).toBe('VERIFICATION_PENDING');
    // Not only the service: the database refuses a view without a proof of a network that is not allowed.
    await expect(
      app.prisma.$executeRaw`
        UPDATE rewarded_unlocks SET status = 'VERIFIED', verification_state = 'CLIENT_ATTESTED', verified_at = now()
         WHERE ad_session_id = ${second.id}::uuid`,
    ).rejects.toThrow(/an ad without a proof of the network opens nothing here/);
    expect((await start(episodes[0]!.id)).status).toBe(403);
    expect(await counterOf(app, browser.user)).toMatchObject([{ used: 1 }]);
  });
});

describe('finance', () => {
  it('lists attempts and ends an unlock through an approval, without giving back the slot', async () => {
    await enableAdmob(app);
    const person = await viewer(app);
    const { episodes } = await title(1);
    const session = await httpChannel(app).start(person, episodes[0]!.id);
    await httpChannel(app).prove(session);
    const [unlocked] = await unlocksOf(app, person.user);

    const analyst = await app.make.staff('finance');
    const page = await analyst.client.call(finance.listRewardedUnlocks, {
      query: { userId: person.user.id, includeTest: true, status: ['UNLOCKED'] },
    });
    expect(page.items).toMatchObject([
      {
        id: unlocked!.id,
        status: 'UNLOCKED',
        verificationState: 'VERIFIED',
        counterAfter: 1,
        dailyLimit: 15,
        requestedEpisode: { id: episodes[0]!.id, episodeNumber: 1 },
      },
    ]);
    expect(
      (await analyst.client.call(finance.listRewardedUnlocks, { query: { userId: person.user.id } })).items,
    ).toEqual([]);

    const body = {
      reasonCode: 'FRAUD' as const,
      reasonText: 'Views from an emulator farm',
      caseRef: 'SEC-1',
    };
    const params = { rewardedUnlockId: unlocked!.id };
    // Four eyes: the request of finance waits for a second person.
    expect((await analyst.client.call(finance.reverseRewardedUnlock, { params, body })).status).toBe(
      'UNLOCKED',
    );
    const reversed = await (await freshOwner()).client.call(finance.reverseRewardedUnlock, { params, body });
    expect(reversed).toMatchObject({ status: 'REVERSED', reverseReason: 'FRAUD' });
    expect(
      await app.prisma.auditLog.findFirst({
        where: { action: 'ads.rewarded_unlock.reverse', entityId: unlocked!.id },
      }),
    ).toMatchObject({ flagged: true, before: { status: 'UNLOCKED' }, after: { status: 'REVERSED' } });
    const { decision } = await person.client.call(playback.getEpisodeAccess, {
      params: { episodeId: episodes[0]!.id },
    });
    expect(decision.status).toBe('LOCKED');
    expect(await counterOf(app, person.user)).toMatchObject([{ used: 1 }]);
    expect((await owner.client.fail(finance.reverseRewardedUnlock, { params, body })).code).toBe(
      'INVALID_STATE',
    );
  });
});

describe('the jobs and the personal data', () => {
  it('finds no broken counter, and exports and erases the data of a person', async () => {
    await enableAdmob(app);
    const person = await viewer(app);
    const { episodes } = await title(1);
    const session = await serviceChannel(app).start(person, episodes[0]!.id);
    await deliver(app, signedQuery(callbackOf(app, session)));
    expect((await app.jobs.drain(['webhooks.process'])).failed).toEqual([]);
    expect((await app.jobs.runCron('ads.counter-check')).failed).toEqual([]);
    expect(
      await app.prisma.$queryRaw<
        unknown[]
      >`SELECT * FROM app_reward_counter_breaks(${addMs(app.clock.now(), -2 * DAY)}::date)`,
    ).toEqual([]);

    const data = app.get(AdsData);
    const files = [];
    for await (const file of data.export(person.user.id)) files.push(file);
    expect(files.map(({ path }) => path)).toEqual(['ads/rewarded-unlocks.json']);
    expect(JSON.parse(String(files[0]!.content))).toMatchObject([
      { status: 'UNLOCKED', episodeId: episodes[0]!.id },
    ]);
    await app.asSystem(() => app.prisma.inTransaction((tx) => data.erase(tx, person.user.id)));
    expect(await app.prisma.adSession.findMany({ where: { userId: person.user.id } })).toMatchObject([
      { deviceId: null, countryCode: null, status: 'CREDITED' },
    ]);
  });
});

describe('owner alerts (BR-858)', () => {
  it('mails every owner once when a network or an ad unit is switched, and nothing for other edits', async () => {
    await app.make.staff('owner');
    await enableAdmob(app, 'IOS');
    const owners = (
      await app.prisma.userRoleAssignment.findMany({
        where: { revokedAt: null, role: { key: 'owner' } },
        distinct: ['userId'],
        select: { userId: true },
      })
    ).map(({ userId }) => userId);
    expect(owners.length).toBeGreaterThanOrEqual(2);
    const alerts = async () =>
      (
        await app.prisma.emailOutbox.findMany({
          where: { templateKey: 'owner.security-alert' },
          orderBy: { id: 'asc' },
        })
      )
        .map(({ userId, params }) => ({ userId, ...(params as { kind: string; subject: string }) }))
        .filter(({ subject }) => subject === 'episode_unlock' || subject === 'ADMOB:IOS');
    const each = (kind: string, subject: string) =>
      [...owners].sort().map((userId) => ({ userId, kind, subject }));
    const sentSince = async (count: number) =>
      (await alerts())
        .slice(count)
        .sort((a, b) => String(a.userId).localeCompare(String(b.userId)))
        .map(({ userId, kind, subject }) => ({ userId, kind, subject }));

    const { client } = await freshOwner();
    const config = await client.call(admin.getAdConfig);
    const provider = config.providers.find(
      ({ network, platform }) => network === 'ADMOB' && platform === 'IOS',
    )!;
    const placement = config.placements.find(
      ({ platform, key }) => platform === 'IOS' && key === 'episode_unlock',
    )!;
    const before = (await alerts()).length;

    await client.call(admin.updateAdPlacement, {
      params: { placementId: placement.id },
      body: { enabled: false },
    });
    expect(await sentSince(before)).toEqual(each('SWITCH_OFF', 'episode_unlock'));
    await client.call(admin.updateAdPlacement, {
      params: { placementId: placement.id },
      body: { enabled: true },
    });
    expect(await sentSince(before + owners.length)).toEqual(each('SWITCH_ON', 'episode_unlock'));
    // Neither switches anything: no mail.
    await client.call(admin.updateAdPlacement, {
      params: { placementId: placement.id },
      body: { enabled: true },
    });
    await client.call(admin.updateAdProvider, {
      params: { adProviderId: provider.id },
      body: { priority: 7 },
    });
    expect(await alerts()).toHaveLength(before + 2 * owners.length);

    await client.call(admin.updateAdProvider, {
      params: { adProviderId: provider.id },
      body: { status: 'DISABLED', note: 'Paused for a check of the account' },
    });
    expect(await sentSince(before + 2 * owners.length)).toEqual(each('PROVIDER_CHANGED', 'ADMOB:IOS'));
  });
});
