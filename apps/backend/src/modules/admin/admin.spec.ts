import {
  FEATURE_FLAGS,
  routes,
  type AdminRewardPolicy,
  type AdminSetRewardPolicyRequest,
} from '@platform/contracts';
import { TestApp, type SignedIn } from '../../../test/harness';
import { Clock } from '../../kernel/clock/clock';
import { ContextService } from '../../kernel/context/request-context';
import { CryptoService } from '../../kernel/crypto/crypto.service';
import { AuditService } from '../../kernel/audit/audit.service';
import { MemoryCache } from '../../kernel/cache/cache.service';
import { MetricsService } from '../../kernel/metrics/metrics.service';
import { SettingsService } from '../../kernel/settings/settings.service';
import { DAY, MINUTE, SECOND, addMs } from '../../kernel/util/time';
import { makeTitle } from '../access/titles.fixture-spec';
import { AdsModule } from '../ads/ads.module';
import { enableAdmob, httpChannel, serviceChannel, viewer, withTestKeys } from '../ads/ads.fixture-spec';
import { PasswordService } from '../auth/password.service';
import { FAKE_BANK, FakeBank, PROVIDER_KEY, coinPack } from '../billing/fake-bank.fixture-spec';
import { GatewayHttp } from '../billing/gateway-http';
import { PaymentProvidersService } from '../billing/payment-providers.service';
import { AdminModule } from './admin.module';
import { OwnerAlerts } from './alerts/owner-alerts';

const { admin, auth, monetization, playback } = routes;

const bank = new FakeBank();
const GATEWAY = `gateway-${PROVIDER_KEY}`;
const PASSWORD = 'a long owner passphrase 7';
let app: TestApp;

beforeAll(async () => {
  app = await TestApp.start({
    imports: [AdminModule, AdsModule],
    override: (builder) => withTestKeys(builder).overrideProvider(GatewayHttp).useValue(bank),
  });
  bank.clock = () => app.clock.now();
  await app.prisma.fxRate.create({
    data: {
      rateDate: addMs(app.clock.now(), -2 * DAY),
      currency: 'KGS',
      usdPerUnit: '0.0115',
      source: 'test',
    },
  });
});
afterAll(() => app.close());

/** An owner who signed in just now, with a password for the confirmation of G-REAUTH. */
async function owner(): Promise<SignedIn> {
  const person = await app.make.staff('owner');
  const passwordHash = await app.get(PasswordService).hash(PASSWORD);
  await app.prisma.user.update({ where: { id: person.user.id }, data: { passwordHash } });
  return person;
}

const settingOf = async ({ client }: SignedIn, key: string) =>
  (await client.call(admin.listSettings, { query: { prefix: key } })).items.find((item) => item.key === key)!;

/** The live default rule (every country and platform), as the page sends it back with one value changed. */
function ruleFrom(
  live: AdminRewardPolicy,
  over: Partial<AdminSetRewardPolicyRequest>,
): AdminSetRewardPolicyRequest {
  return {
    countryCode: live.countryCode,
    platform: live.platform,
    isEnabled: live.isEnabled,
    dailyLimit: live.dailyLimit,
    weeklyLimit: live.weeklyLimit,
    titleDailyLimit: live.titleDailyLimit,
    cooldownSeconds: live.cooldownSeconds,
    minAccountAgeHours: live.minAccountAgeHours,
    requireVerifiedEmail: live.requireVerifiedEmail,
    maxRiskScore: live.maxRiskScore,
    allowedScopes: live.allowedScopes,
    durationMode: live.durationMode,
    durationHours: live.durationHours,
    fixedEndAt: live.fixedEndAt,
    reasonText: 'The owner changes the daily limit from the panel',
    ...over,
  };
}

const defaultRule = async ({ client }: SignedIn) =>
  (await client.call(admin.listRewardPolicies, { query: {} })).items.find(
    (rule) => rule.countryCode === null && rule.platform === null,
  )!;

describe('[W2-5] the daily limit of rewarded unlocks', () => {
  it('is lowered from 15 to 12 and refuses the 13th ad at once; back at 15 three are left', async () => {
    await enableAdmob(app, 'ANDROID');
    const person = await viewer(app);
    const { episodes } = await makeTitle(app, { episodes: 14, series: { freeEpisodeCount: 0 } });
    const service = serviceChannel(app);
    for (const episode of episodes.slice(0, 12)) {
      const session = await service.start(person, episode.id);
      await service.report(person, session.id, 'SHOWN');
      await service.prove(session);
    }

    const boss = await owner();
    const fifteen = await defaultRule(boss);
    expect(fifteen.dailyLimit).toBe(15);
    const twelve = await boss.client.call(admin.setRewardPolicy, {
      body: ruleFrom(fifteen, { dailyLimit: 12 }),
    });
    expect(twelve).toMatchObject({ dailyLimit: 12, retiredAt: null, createdBy: { id: boss.user.id } });

    expect(await httpChannel(app).refusal(person, episodes[12]!.id)).toMatchObject({
      status: 429,
      code: 'REWARD_LIMIT_REACHED',
      details: { period: 'DAY', limit: 12, used: 12 },
    });
    const [record] = await app.prisma.auditLog.findMany({
      where: { action: 'ads.reward_policy.publish', entityId: twelve.id },
    });
    expect(record).toMatchObject({
      actorUserId: boss.user.id,
      before: { dailyLimit: 15 },
      after: { dailyLimit: 12 },
      result: 'SUCCESS',
    });

    await boss.client.call(admin.setRewardPolicy, { body: ruleFrom(twelve, { dailyLimit: 15 }) });
    const { decision } = await person.client.call(playback.getEpisodeAccess, {
      params: { episodeId: episodes[12]!.id },
    });
    const offer =
      'offers' in decision ? decision.offers.find((item) => item.type === 'REWARDED_AD') : undefined;
    expect(offer).toMatchObject({
      quota: { dailyLimit: 15, usedToday: 12, remainingToday: 3 },
      blockedBy: null,
    });
    await httpChannel(app).start(person, episodes[12]!.id);
  });
});

describe('[W2-5] who may change the money rules', () => {
  const reason = { reasonCode: 'OTHER' as const, reasonText: 'Somebody else than the owner tries it' };

  it('lets finance, content, support, marketing and technical staff read their part and refuses every change', async () => {
    const boss = await owner();
    const live = await defaultRule(boss);
    const product = (await boss.client.call(admin.listProducts, { query: {} })).items[0];
    const plan = (await boss.client.call(admin.listPlans)).items[0];
    const provider = (await boss.client.call(admin.listPaymentProviders)).items[0]!;
    const version = (await settingOf(boss, 'access.episode_price_default_coins')).version;

    for (const role of [
      'finance',
      'content_manager',
      'support_agent',
      'marketing_manager',
      'tech_admin',
    ] as const) {
      const { client } = await app.make.staff(role);
      const changes = [
        await client.fail(admin.updateSettings, {
          body: {
            changes: [{ key: 'access.episode_price_default_coins', value: 1, expectedVersion: version }],
            dryRun: false,
          },
        }),
        await client.fail(admin.updateFlag, {
          params: { flagKey: 'rewarded_unlocks' },
          body: { enabled: false, ...reason },
        }),
        await client.fail(admin.configureIntegration, {
          params: { integrationKey: GATEWAY },
          body: { values: { secretKey: 'not-the-owner' } },
        }),
        await client.fail(admin.testIntegration, { params: { integrationKey: GATEWAY } }),
        await client.fail(admin.disconnectIntegration, { params: { integrationKey: GATEWAY }, body: reason }),
        await client.fail(admin.setRewardPolicy, { body: ruleFrom(live, { dailyLimit: 30 }) }),
        await client.fail(admin.retireRewardPolicy, { params: { rewardPolicyId: live.id }, body: reason }),
        await client.fail(admin.updateAdRules, { body: { set: [], remove: [] } }),
        await client.fail(admin.updatePaymentProvider, {
          params: { paymentProviderId: provider.id },
          body: { status: 'DISABLED' },
        }),
        await client.fail(admin.setPaymentRoutes, {
          params: { paymentProviderId: provider.id },
          body: { routes: [] },
        }),
        await client.fail(admin.createProduct, { body: { type: 'COIN_PACK' } } as never),
        await client.fail(admin.createPlan, { body: {} } as never),
        ...(product
          ? [await client.fail(admin.updateProduct, { params: { productId: product.id }, body: {} } as never)]
          : []),
        ...(plan
          ? [await client.fail(admin.updatePlan, { params: { planId: plan.id }, body: {} } as never)]
          : []),
      ];
      expect([role, changes.map(({ status }) => status)]).toEqual([role, changes.map(() => 403)]);

      const reads = {
        settings: (await client.send(admin.listSettings, { query: {} })).status,
        policies: (await client.send(admin.listRewardPolicies, { query: {} })).status,
        flags: (await client.send(admin.listFlags)).status,
        integrations: (await client.send(admin.listIntegrations)).status,
        audit: (await client.send(admin.listAuditLogs, { query: {} })).status,
      };
      expect([role, reads]).toEqual([
        role,
        {
          settings: role === 'finance' ? 200 : 403,
          policies: role === 'finance' ? 200 : 403,
          flags: 403,
          integrations: role === 'tech_admin' ? 200 : 403,
          audit: role === 'finance' || role === 'tech_admin' ? 200 : 403,
        },
      ]);
    }

    // Finance reads the money rules but may change none of them.
    const finance = await app.make.staff('finance');
    const settings = await finance.client.call(admin.listSettings, { query: {} });
    expect(settings.items.length).toBeGreaterThan(0);
    expect(
      settings.items.every(
        ({ key, canEdit }) =>
          !canEdit && /^(access|economy|rewards|referral|premium|ads|payments)\./.test(key),
      ),
    ).toBe(true);
    // The technical administrator configures sign-in and storage, never a payment provider.
    const tech = await app.make.staff('tech_admin');
    const keys = (await tech.client.call(admin.listIntegrations)).items.map(({ key }) => key);
    expect(keys).toContain('google-sign-in');
    expect(keys.some((key) => key === 'admob' || key.startsWith('gateway-'))).toBe(false);
    // Each refusal of an audited change by staff is evidence too.
    expect(
      await app.prisma.auditLog.count({ where: { result: 'DENIED', action: 'admin.updateSettings' } }),
    ).toBeGreaterThanOrEqual(5);
  });
});

describe('[W2-5] settings', () => {
  it('show the effect before saving, keep every version and record before and after', async () => {
    const boss = await owner();
    const before = await settingOf(boss, 'access.episode_price_default_coins');
    const body = {
      changes: [
        {
          key: 'access.episode_price_default_coins' as const,
          value: before.value === 70 ? 80 : 70,
          expectedVersion: before.version,
        },
      ],
      dryRun: true,
    };
    const preview = await boss.client.call(admin.updateSettings, { body });
    expect(preview).toMatchObject({
      outcome: 'EXECUTED',
      result: { applied: false, settings: [{ value: body.changes[0]!.value, version: before.version }] },
    });
    expect((await settingOf(boss, 'access.episode_price_default_coins')).value).toEqual(before.value);

    const saved = await boss.client.call(admin.updateSettings, {
      body: { ...body, dryRun: false, note: 'Episodes cost a little more' },
    });
    expect(saved).toMatchObject({
      outcome: 'EXECUTED',
      result: { applied: true, settings: [{ value: body.changes[0]!.value, version: before.version + 1 }] },
    });
    const versions = await boss.client.call(admin.listSettingVersions, {
      params: { settingKey: 'access.episode_price_default_coins' },
      query: {},
    });
    expect(versions.items[0]).toMatchObject({
      version: before.version + 1,
      value: body.changes[0]!.value,
      note: 'Episodes cost a little more',
      changedBy: { id: boss.user.id },
    });
    const record = await boss.client.call(admin.getAuditLog, {
      params: { auditLogId: versions.items[0]!.auditId },
    });
    expect(record).toMatchObject({
      action: 'platform.settings.update',
      entityId: 'access.episode_price_default_coins',
      changes: [{ path: 'value', before: before.value, after: body.changes[0]!.value }],
      actor: { id: boss.user.id },
    });
    expect(record.hash).not.toBeNull();
  });

  it('[acceptance 3] refuse a change without a fresh confirmation, and take the same request after it', async () => {
    const boss = await owner();
    const setting = await settingOf(boss, 'payments.checkout_ttl_min');
    const body = {
      changes: [
        {
          key: 'payments.checkout_ttl_min' as const,
          value: setting.value === 45 ? 40 : 45,
          expectedVersion: setting.version,
        },
      ],
      dryRun: false,
    };
    app.clock.advance(6 * MINUTE);
    const refused = [
      await boss.client.fail(admin.updateSettings, { body }),
      await boss.client.fail(admin.updateFlag, {
        params: { flagKey: 'comments' },
        body: { enabled: false, reasonCode: 'OTHER', reasonText: 'Comments stay off' },
      }),
      await boss.client.fail(admin.configureIntegration, {
        params: { integrationKey: GATEWAY },
        body: { values: { secretKey: 'too-late-for-this' } },
      }),
      await boss.client.fail(admin.disconnectIntegration, {
        params: { integrationKey: GATEWAY },
        body: { reasonCode: 'OTHER', reasonText: 'Too late for this' },
      }),
    ];
    expect(refused.map(({ code }) => code)).toEqual(Array(4).fill('REAUTH_REQUIRED'));
    expect((await settingOf(boss, 'payments.checkout_ttl_min')).version).toBe(setting.version);

    await boss.client.call(auth.reauth, { body: { method: 'PASSWORD', password: PASSWORD } });
    const saved = await boss.client.call(admin.updateSettings, { body });
    expect(saved).toMatchObject({ outcome: 'EXECUTED', result: { applied: true } });
  });

  it('[acceptance 6] give VERSION_CONFLICT to the second of two owners who save the same version', async () => {
    const [first, second] = [await owner(), await owner()];
    const setting = await settingOf(first, 'economy.web_purchase_daily_max');
    const change = (count: number) => ({
      body: {
        changes: [
          {
            key: 'economy.web_purchase_daily_max' as const,
            value: { count, usdMinor: 20_000 },
            expectedVersion: setting.version,
          },
        ],
        dryRun: false,
      },
    });
    const answers = await Promise.all([
      first.client.send(admin.updateSettings, change(7)),
      second.client.send(admin.updateSettings, change(9)),
    ]);
    expect(answers.map(({ status }) => status).sort()).toEqual([200, 409]);
    const loser = answers.find(({ status }) => status === 409)!;
    expect(loser.body).toMatchObject({
      error: { code: 'VERSION_CONFLICT', details: { currentVersion: setting.version + 1 } },
    });
    // The loser sees the value that won next to the one he typed.
    const winner = answers[0]!.status === 200 ? 7 : 9;
    expect(await settingOf(second, 'economy.web_purchase_daily_max')).toMatchObject({
      value: { count: winner, usdMinor: 20_000 },
      version: setting.version + 1,
    });
  });

  it('[acceptance 8] refuse a reset zone that PostgreSQL does not know, in the preview and in the save', async () => {
    const boss = await owner();
    const setting = await settingOf(boss, 'rewards.unlock.reset_time_zone');
    // Node still knows this name; PostgreSQL's time zone data removed it in 2020.
    const change = (dryRun: boolean) => ({
      body: {
        changes: [
          {
            key: 'rewards.unlock.reset_time_zone' as const,
            value: 'US/Pacific-New',
            expectedVersion: setting.version,
          },
        ],
        dryRun,
      },
    });
    for (const dryRun of [true, false]) {
      expect(await boss.client.fail(admin.updateSettings, change(dryRun))).toMatchObject({
        status: 422,
        code: 'VALIDATION_FAILED',
        details: [{ path: 'rewards.unlock.reset_time_zone' }],
      });
    }
    const bishkek = await boss.client.call(admin.updateSettings, {
      body: {
        changes: [
          { key: 'rewards.unlock.reset_time_zone', value: 'Asia/Bishkek', expectedVersion: setting.version },
        ],
        dryRun: false,
      },
    });
    expect(bishkek).toMatchObject({ result: { settings: [{ value: 'Asia/Bishkek' }] } });
    const rules = await boss.client.call(admin.listRewardPolicies, { query: {} });
    expect(rules.resetTimeZone).toBe('Asia/Bishkek');
  });

  it('let the owner loosen a four-eyes limit alone, recorded as a decision of the owner', async () => {
    const boss = await owner();
    const setting = await settingOf(boss, 'admin.four_eyes.refund_threshold_usd');
    const answer = await boss.client.call(admin.updateSettings, {
      body: {
        changes: [
          {
            key: 'admin.four_eyes.refund_threshold_usd',
            value: (setting.value as number) + 1,
            expectedVersion: setting.version,
          },
        ],
        dryRun: false,
        note: 'Refunds up to one dollar more need no second person',
      },
    });
    expect(answer).toMatchObject({ outcome: 'EXECUTED', result: { applied: true } });
    const approval = await app.prisma.approval.findFirst({
      where: { action: 'DISABLE_PROTECTION', requestedById: boss.user.id },
    });
    expect(approval).toMatchObject({ status: 'EXECUTED', isOwnerDecision: true });
  });
});

describe('[W2-5] kill switches', () => {
  it('[acceptance 4] stop registrations, rewarded unlocks and the gateway without a restart', async () => {
    const boss = await owner();
    await connectGateway(boss);
    await coinPack(app, 100, 15_000);
    const buyer = await app.make.signedIn({ platform: 'WEB', countryCode: 'KG' });
    const person = await viewer(app);
    const { episodes } = await makeTitle(app, { episodes: 1, series: { freeEpisodeCount: 0 } });

    // A second process: its own cache, filled before the switch.
    const other = new SettingsService(
      app.prisma,
      new MemoryCache(app.get(Clock)),
      app.get(ContextService),
      app.get(AuditService),
      app.get(CryptoService),
    );
    expect(await other.flag('registrations')).toBe(true);
    expect((await app.client().call(auth.config)).registrationOpen).toBe(true);
    expect((await buyer.client.call(monetization.listCoinPacks)).paymentOptions.length).toBeGreaterThan(0);

    const off = (flagKey: 'registrations' | 'rewarded_unlocks' | 'payments.gateway') =>
      boss.client.call(admin.updateFlag, {
        params: { flagKey },
        body: { enabled: false, reasonCode: 'OTHER', reasonText: `Emergency stop of ${flagKey}` },
      });
    for (const key of ['registrations', 'rewarded_unlocks', 'payments.gateway'] as const) {
      expect(await off(key)).toMatchObject({
        outcome: 'EXECUTED',
        result: { key, enabled: false, isKillSwitch: true },
      });
    }

    // This process at once.
    expect((await app.client().call(auth.config)).registrationOpen).toBe(false);
    expect(await httpChannel(app).refusal(person, episodes[0]!.id)).toMatchObject({
      status: 403,
      code: 'AD_NOT_ELIGIBLE',
    });
    expect((await buyer.client.call(monetization.listCoinPacks)).paymentOptions).toEqual([]);
    // Another process within the 10 s of its cache, well inside 30 s.
    expect(await other.flag('registrations')).toBe(true);
    app.clock.advance(10 * SECOND);
    expect(await other.flag('registrations')).toBe(false);

    const records = await app.prisma.auditLog.findMany({
      where: {
        action: 'platform.flags.update',
        entityId: { in: ['registrations', 'rewarded_unlocks', 'payments.gateway'] },
      },
    });
    expect(records).toHaveLength(3);
    expect(
      records.every(
        (row) => (row.before as { enabled: boolean }).enabled && !(row.after as { enabled: boolean }).enabled,
      ),
    ).toBe(true);

    for (const flagKey of ['registrations', 'rewarded_unlocks', 'payments.gateway'] as const) {
      await boss.client.call(admin.updateFlag, {
        params: { flagKey },
        body: {
          enabled: FEATURE_FLAGS[flagKey].enabled,
          reasonCode: 'OTHER',
          reasonText: 'The emergency is over',
        },
      });
    }
    expect((await app.client().call(auth.config)).registrationOpen).toBe(true);
  });
});

/** Freedom Pay with the merchant id of the fake bank; the secret key comes through the integration page. */
async function connectGateway(boss: SignedIn, secretKey: string = FAKE_BANK.secretKey) {
  const provider = await app.prisma.paymentProvider.update({
    where: { key: PROVIDER_KEY },
    data: { status: 'ACTIVE', config: { merchantId: FAKE_BANK.merchantId }, currencies: ['KGS', 'USD'] },
  });
  await app.prisma.paymentRoute.updateMany({
    where: { providerId: provider.id, countryCode: 'KG', platform: 'WEB' },
    data: { isEnabled: true },
  });
  const saved = await boss.client.call(admin.configureIntegration, {
    params: { integrationKey: GATEWAY },
    body: { values: { secretKey } },
  });
  await app.get(PaymentProvidersService).refresh();
  return saved;
}

describe('[W2-5] credentials', () => {
  it('[acceptance 5] show the result of the connection test and never the value', async () => {
    const boss = await owner();
    const secret = `${FAKE_BANK.secretKey}`;
    const answers: unknown[] = [];
    answers.push(await connectGateway(boss, secret));
    const tested = await boss.client.call(admin.testIntegration, { params: { integrationKey: GATEWAY } });
    answers.push(tested);
    expect(tested).toMatchObject({ ok: true });
    const listed = await boss.client.call(admin.listIntegrations);
    answers.push(listed);
    const gateway = listed.items.find(({ key }) => key === GATEWAY)!;
    expect(gateway).toMatchObject({
      status: 'ACTIVE',
      lastError: null,
      fields: [{ name: 'secretKey', isSecret: true, isSet: true, source: 'ADMIN' }],
      updatedBy: { id: boss.user.id },
    });
    expect(gateway.lastCheckedAt).not.toBeNull();
    expect(gateway.fields[0]!.display).toMatch(/…|\.\.\./);

    // A wrong key: the test says so, the page shows it as the last error.
    answers.push(
      await boss.client.call(admin.configureIntegration, {
        params: { integrationKey: GATEWAY },
        body: { values: { secretKey: 'a-wrong-secret-key-0001' } },
      }),
    );
    const failed = await boss.client.call(admin.testIntegration, { params: { integrationKey: GATEWAY } });
    expect(failed.ok).toBe(false);
    const after = (await boss.client.call(admin.listIntegrations)).items.find(({ key }) => key === GATEWAY)!;
    expect(after.lastError).toBe(failed.message);

    const stored = JSON.stringify(
      {
        answers,
        audit: await app.prisma.auditLog.findMany({ where: { entityId: GATEWAY } }),
        mails: await app.prisma.emailOutbox.findMany({ where: { templateKey: 'owner.security-alert' } }),
        events: await app.securityEvents(),
      },
      (_key, value: unknown) => (typeof value === 'bigint' ? value.toString() : value),
    );
    for (const value of [secret, 'a-wrong-secret-key-0001']) expect(stored).not.toContain(value);
    const rows = await app.prisma.integrationCredential.findMany({ where: { integrationKey: GATEWAY } });
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((row) => !Buffer.from(row.ciphertext).toString('latin1').includes(secret))).toBe(true);

    await boss.client.call(admin.configureIntegration, {
      params: { integrationKey: GATEWAY },
      body: { values: { secretKey: FAKE_BANK.secretKey } },
    });
  });

  it('says that a service without a free test was not tested, and keeps its state', async () => {
    const boss = await owner();
    await boss.client.call(admin.configureIntegration, {
      params: { integrationKey: 'google-sign-in' },
      body: { values: { clientIds: 'web-client.apps.googleusercontent.com' } },
    });
    const tested = await boss.client.call(admin.testIntegration, {
      params: { integrationKey: 'google-sign-in' },
    });
    expect(tested).toMatchObject({ ok: false, latencyMs: null });
    const item = (await boss.client.call(admin.listIntegrations)).items.find(
      ({ key }) => key === 'google-sign-in',
    )!;
    expect(item).toMatchObject({ status: 'SANDBOX', lastError: null, lastCheckedAt: null });
    expect(item.fields[0]).toMatchObject({
      display: 'web-client.apps.googleusercontent.com',
      isSecret: false,
    });
    expect(
      await boss.client.fail(admin.testIntegration, { params: { integrationKey: 'apple-sign-in' } }),
    ).toMatchObject({
      status: 503,
      code: 'INTEGRATION_AWAITING_CONFIGURATION',
    });
  });

  it('[acceptance 7] leave one mail per owner for a change, and none for a change that is rolled back', async () => {
    const boss = await owner();
    await owner();
    const owners = await app.prisma.userRoleAssignment.findMany({
      where: { revokedAt: null, role: { key: 'owner' } },
      distinct: ['userId'],
      select: { userId: true },
    });
    expect(owners.length).toBeGreaterThanOrEqual(2);
    const mails = () => app.prisma.emailOutbox.findMany({ where: { templateKey: 'owner.security-alert' } });
    const before = (await mails()).length;

    await boss.client.call(admin.disconnectIntegration, {
      params: { integrationKey: 'google-sign-in' },
      body: { reasonCode: 'OTHER', reasonText: 'The client id was replaced' },
    });
    const sent = (await mails()).slice(before);
    expect(sent.map(({ userId }) => userId).sort()).toEqual(owners.map(({ userId }) => userId).sort());
    expect(sent.every(({ params }) => (params as { kind: string }).kind === 'CREDENTIALS_REMOVED')).toBe(
      true,
    );

    await expect(
      app.asPerson(boss, () =>
        app.prisma.inTransaction(async (tx) => {
          await app.get(OwnerAlerts).security(tx, 'CREDENTIALS_SET', 'google-sign-in');
          throw new Error('The change fails after the alert');
        }),
      ),
    ).rejects.toThrow('The change fails after the alert');
    expect(await mails()).toHaveLength(before + owners.length);

    const mail = await app.mail(boss.user.email!);
    expect(mail?.subject).toMatch(/security alert/);
    expect(mail?.text).toContain('google-sign-in');
  });
});

describe('[W2-5] owner alerts of the money routes (BR-858)', () => {
  it('mails every owner once when a payment provider or its routes change, and nothing when the change fails', async () => {
    const boss = await owner();
    await owner();
    const owners = await app.prisma.userRoleAssignment.findMany({
      where: {
        revokedAt: null,
        role: { key: 'owner' },
        user: { status: 'ACTIVE', email: { not: null } },
        OR: [{ expiresAt: null }, { expiresAt: { gt: app.clock.now() } }],
      },
      distinct: ['userId'],
      select: { userId: true },
    });
    expect(owners.length).toBeGreaterThanOrEqual(2);
    const alerts = async () =>
      (await app.prisma.emailOutbox.findMany({ where: { templateKey: 'owner.security-alert' } }))
        .map(({ userId, params }) => ({ userId, ...(params as { kind: string; subject: string }) }))
        .filter(({ kind }) => kind === 'PROVIDER_CHANGED');
    const provider = await app.prisma.paymentProvider.findUniqueOrThrow({ where: { key: PROVIDER_KEY } });
    const routes = await app.prisma.paymentRoute.findMany({ where: { providerId: provider.id } });
    // Counted by subject, not by position: Postgres returns the rows in no promised order.
    const about = async (subject: string) => (await alerts()).filter((alert) => alert.subject === subject);
    const providerBefore = (await about(PROVIDER_KEY)).length;
    const routesBefore = (await about(`${PROVIDER_KEY}:routes`)).length;
    const before = (await alerts()).length;
    // How many alerts of a subject each owner holds; a change adds exactly one to every owner.
    const perOwner = async (subject: string) => {
      const sent = await about(subject);
      return Object.fromEntries(owners.map(({ userId }) => [userId, sent.filter((alert) => alert.userId === userId).length]));
    };
    const plusOne = (tally: Record<string, number>) =>
      Object.fromEntries(Object.entries(tally).map(([userId, count]) => [userId, count + 1]));
    const providerTally = await perOwner(PROVIDER_KEY);
    const routesTally = await perOwner(`${PROVIDER_KEY}:routes`);

    await boss.client.call(admin.updatePaymentProvider, {
      params: { paymentProviderId: provider.id },
      body: { displayName: provider.displayName, note: 'Same name, saved again' },
    });
    const first = await about(PROVIDER_KEY);
    expect(first).toHaveLength(providerBefore + owners.length);
    expect(await about(`${PROVIDER_KEY}:routes`)).toHaveLength(routesBefore);
    expect(await alerts()).toHaveLength(before + owners.length);
    expect(await perOwner(PROVIDER_KEY)).toEqual(plusOne(providerTally));

    await boss.client.call(admin.setPaymentRoutes, {
      params: { paymentProviderId: provider.id },
      body: {
        routes: routes.map((route) => ({
          countryCode: route.countryCode === 'ZZ' ? null : route.countryCode,
          platform: route.platform,
          productType: route.productType,
          priority: route.priority,
          isEnabled: route.isEnabled,
          storePolicyRef: route.storePolicyRef,
        })),
        note: 'Routes saved unchanged',
      },
    });
    const second = await about(`${PROVIDER_KEY}:routes`);
    expect(second).toHaveLength(routesBefore + owners.length);
    expect(await about(PROVIDER_KEY)).toHaveLength(providerBefore + owners.length);
    expect(await alerts()).toHaveLength(before + 2 * owners.length);
    expect(await perOwner(`${PROVIDER_KEY}:routes`)).toEqual(plusOne(routesTally));

    // A route listed twice is refused before anything is written: no mail.
    const twice = routes[0]!;
    const refused = await boss.client.fail(admin.setPaymentRoutes, {
      params: { paymentProviderId: provider.id },
      body: {
        routes: [twice, twice].map((route) => ({
          countryCode: route.countryCode === 'ZZ' ? null : route.countryCode,
          platform: route.platform,
          productType: route.productType,
          priority: route.priority,
          isEnabled: route.isEnabled,
          storePolicyRef: route.storePolicyRef,
        })),
      },
    });
    expect(refused.code).toBe('INVALID_STATE');
    expect(await alerts()).toHaveLength(before + 2 * owners.length);
  });
});

describe('[W2-5] the audit log', () => {
  it('shows a domain only to its readers and checks the chain on request', async () => {
    const boss = await owner();
    const finance = await app.make.staff('finance');
    const listed = await finance.client.call(admin.listAuditLogs, { query: {} });
    expect(
      listed.items.every(({ action }) =>
        /^(finance|billing|wallet|ads\.rewarded_unlock|access\.(unlock|premium))\./.test(action),
      ),
    ).toBe(true);
    const setting = await app.prisma.auditLog.findFirstOrThrow({
      where: { action: 'platform.settings.update' },
    });
    expect(
      (await finance.client.fail(admin.getAuditLog, { params: { auditLogId: setting.id } })).status,
    ).toBe(404);

    expect(await boss.client.call(admin.getAuditChain)).toMatchObject({
      state: 'NEVER_CHECKED',
      checkedAt: null,
    });
    const checked = await boss.client.call(admin.verifyAuditChain);
    expect(checked).toMatchObject({ state: 'VERIFIED', brokenAtSeq: null });
    expect(checked.checkedRecords).toBeGreaterThan(0);
    expect(await boss.client.call(admin.getAuditChain)).toEqual(checked);
    expect((await finance.client.fail(admin.verifyAuditChain)).status).toBe(403);

    const filtered = await boss.client.call(admin.listAuditLogs, {
      query: { action: 'platform.flags.', limit: 2 },
    });
    expect(filtered.items.every(({ action }) => action.startsWith('platform.flags.'))).toBe(true);
    if (filtered.nextCursor) {
      const next = await boss.client.call(admin.listAuditLogs, {
        query: { action: 'platform.flags.', limit: 2, cursor: filtered.nextCursor },
      });
      expect(next.items[0]!.seq).toBeLessThan(filtered.items[1]!.seq);
    }
  });

  it('shows the nightly check on A31 and mails every owner when it finds a break (BR-857, BR-858)', async () => {
    const boss = await owner();
    await owner();
    // Owners who can receive mail, as OwnerAlerts finds them.
    const owners = await app.prisma.userRoleAssignment.findMany({
      where: {
        revokedAt: null,
        role: { key: 'owner' },
        user: { status: 'ACTIVE', email: { not: null } },
        OR: [{ expiresAt: null }, { expiresAt: { gt: app.clock.now() } }],
      },
      distinct: ['userId'],
      select: { userId: true },
    });
    expect(owners.length).toBeGreaterThanOrEqual(2);
    const mails = async () =>
      (await app.prisma.emailOutbox.findMany({ where: { templateKey: 'owner.security-alert' } })).filter(
        ({ params }) => (params as { kind?: string }).kind === 'AUDIT_CHAIN_BROKEN',
      );
    const before = (await mails()).length;
    // The real nightly job: the kernel handler reaches AuditLogService through the AUDIT_CHAIN_CHECK port (W2-5 finding 5).
    const nightly = async () => {
      const run = await app.jobs.runCron('audit.verify-chain');
      expect(run).toMatchObject({ completed: { 'audit.verify-chain': 1 }, failed: [] });
      // The owner alerts of a break wait in the outbox; they are not sent here.
      return boss.client.call(admin.getAuditChain);
    };

    const intact = await nightly();
    expect(intact).toMatchObject({ state: 'VERIFIED', brokenAtSeq: null });
    expect(await boss.client.call(admin.getAuditChain)).toEqual(intact);
    expect(await mails()).toHaveLength(before);

    const { seq, action } = await app.prisma.auditLog.findFirstOrThrow({
      where: { action: 'platform.settings.update' },
      orderBy: { seq: 'asc' },
    });
    const change = (text: string) =>
      app.prisma.$transaction([
        app.prisma.$executeRaw`ALTER TABLE audit_logs DISABLE TRIGGER trg_audit_logs_append_only`,
        app.prisma.$executeRaw`UPDATE audit_logs SET action = ${text} WHERE seq = ${seq}`,
        app.prisma.$executeRaw`ALTER TABLE audit_logs ENABLE TRIGGER trg_audit_logs_append_only`,
      ]);
    const alarm = jest.spyOn(app.get(MetricsService), 'alert');
    await change('platform.settings.forged');
    try {
      const broken = await nightly();
      expect(broken).toMatchObject({ state: 'BROKEN', brokenAtSeq: Number(seq) });
      expect(await boss.client.call(admin.getAuditChain)).toEqual(broken);
      const record = await app.prisma.auditLog.findFirstOrThrow({
        where: { action: 'audit.chain.verify' },
        orderBy: { seq: 'desc' },
      });
      expect(record).toMatchObject({ actorUserId: null, actorType: 'SYSTEM', result: 'SUCCESS' });
      const sent = await mails();
      expect(before).toBe(0);
      expect(sent.map(({ userId }) => userId).sort()).toEqual(owners.map(({ userId }) => userId).sort());
      expect(sent.map(({ params }) => params)).toEqual(
        owners.map(() =>
          expect.objectContaining({ kind: 'AUDIT_CHAIN_BROKEN', subject: String(seq), actorId: null }),
        ),
      );
      expect(alarm).toHaveBeenCalledWith(
        'audit.chain-broken',
        expect.objectContaining({ breaks: [{ seq: String(seq), problem: 'HASH_MISMATCH' }] }),
      );
    } finally {
      await change(action);
      alarm.mockRestore();
    }
    expect(await nightly()).toMatchObject({ state: 'VERIFIED' });
  });
});
