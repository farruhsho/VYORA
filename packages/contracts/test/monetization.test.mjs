/** Brief 6 in the contract: rewarded unlocks, plans, providers and the owner's money. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import c from '../dist/index.js';

const ID = '0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';
const quota = {
  dailyLimit: 15,
  usedToday: 15,
  remainingToday: 0,
  resetsAt: '2026-12-17T18:00:00Z',
  remainingThisWeek: null,
};
const policy = {
  countryCode: null,
  platform: null,
  isEnabled: true,
  dailyLimit: 15,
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
  reasonText: 'Default of brief 6',
};

test('a used-up limit keeps the ad offer visible, with the reason and the reset time', () => {
  const offer = {
    type: 'REWARDED_AD',
    scope: 'EPISODE',
    duration: { mode: 'PERIOD', hours: 72 },
    quota,
    blockedBy: 'LIMIT_DAILY',
    consentRequired: false,
    retryAt: quota.resetsAt,
  };
  assert.equal(c.AccessOfferSchema.parse(offer).quota.remainingToday, 0);
  assert.ok(!c.AccessOfferSchema.safeParse({ ...offer, blockedBy: 'RISK_SCORE' }).success);
});

test('a consent form to answer first is no block: it travels beside the real ones (BR-1404)', () => {
  const offer = {
    type: 'REWARDED_AD',
    scope: 'EPISODE',
    duration: { mode: 'PERIOD', hours: 72 },
    quota,
    blockedBy: 'LIMIT_DAILY',
    consentRequired: true,
    retryAt: quota.resetsAt,
  };
  assert.equal(c.AccessOfferSchema.parse(offer).blockedBy, 'LIMIT_DAILY');
  assert.ok(!c.AccessOfferSchema.safeParse({ ...offer, blockedBy: 'CONSENT_REQUIRED' }).success);
  const { consentRequired: _omitted, ...withoutConsent } = offer;
  assert.ok(!c.AccessOfferSchema.safeParse(withoutConsent).success);
});

test('the answer of the consent form goes with the ad session', () => {
  const request = { purpose: 'CONTENT_UNLOCK', episodeId: ID };
  for (const adConsent of ['PERSONALIZED', 'NON_PERSONALIZED']) {
    assert.ok(c.AdSessionRequestSchema.safeParse({ ...request, adConsent }).success, adConsent);
    assert.ok(c.AdSessionRequestSchema.safeParse({ purpose: 'COINS', adConsent }).success, adConsent);
  }
  assert.ok(!c.AdSessionRequestSchema.safeParse({ ...request, adConsent: 'YES' }).success);
  assert.ok(!c.AdConfigSchema.shape.status.safeParse('CONSENT_REQUIRED').success);
});

test('the client can ask for an ad but has no route that unlocks or credits', () => {
  const paths = Object.values(c.routes.wallet).map((route) => `${route.method} ${route.path}`);
  assert.ok(paths.includes('POST /ads/rewarded/sessions'));
  assert.ok(paths.includes('POST /ads/rewarded/sessions/:adSessionId/report'));
  assert.ok(!paths.some((path) => /ads\/.*(grant|complete|reward$)/.test(path)));
  const events = c.AdSessionReportRequestSchema;
  assert.ok(events.safeParse({ event: 'EARNED' }).success);
  for (const body of [{ event: 'UNLOCKED' }, { event: 'EARNED', status: 'UNLOCKED' }])
    assert.ok(!events.safeParse(body).success);
  const request = { purpose: 'CONTENT_UNLOCK', episodeId: ID };
  assert.ok(c.AdSessionRequestSchema.safeParse(request).success);
  // The scope, the limit and the duration are decided by the server.
  for (const field of ['scope', 'dailyLimit', 'durationHours'])
    assert.ok(!c.AdSessionRequestSchema.safeParse({ ...request, [field]: 1 }).success, field);
});

test('reward policy: the duration fits its mode and the limit has bounds', () => {
  const ok = (change) => c.AdminSetRewardPolicyRequestSchema.safeParse({ ...policy, ...change }).success;
  assert.ok(ok({}));
  assert.ok(ok({ countryCode: 'KG', platform: 'ANDROID', dailyLimit: 20, weeklyLimit: 60 }));
  assert.ok(ok({ durationMode: 'PERMANENT', durationHours: null }));
  assert.ok(ok({ durationMode: 'FIXED_END', durationHours: null, fixedEndAt: '2027-01-01T00:00:00Z' }));
  assert.ok(!ok({ durationMode: 'PERMANENT' }));
  assert.ok(!ok({ durationHours: null }));
  assert.ok(!ok({ dailyLimit: -1 }));
  assert.ok(!ok({ dailyLimit: 101 }));
});

test('plans: the free plan cannot be added twice and a custom period needs its days', () => {
  const plan = {
    code: 'standard_monthly',
    tier: 'STANDARD',
    period: 'MONTHLY',
    periodDays: null,
    isAutoRenewing: true,
    trialDays: 0,
    graceDays: 7,
    benefits: {
      contentAccess: 'STANDARD',
      adExperience: 'AD_FREE',
      earlyAccess: false,
      maxQualityHeight: 1080,
      maxStreams: 2,
      maxDevices: 5,
      downloadsAllowed: false,
      monthlyBonusCoins: 0,
    },
    isActive: false,
    sortOrder: 20,
    translations: [{ languageCode: 'en', name: 'Standard', description: null }],
  };
  const ok = (change) => c.AdminCreatePlanRequestSchema.safeParse({ ...plan, ...change }).success;
  assert.ok(ok({}));
  assert.ok(ok({ tier: 'CUSTOM', period: 'CUSTOM', periodDays: 10 }));
  assert.ok(!ok({ tier: 'FREE' }));
  assert.ok(!ok({ period: 'NONE' }));
  assert.ok(!ok({ period: 'CUSTOM' }));
  // Not in the MVP: nothing checks the titles of such a plan, and a web trial would be free access without a card.
  assert.ok(!ok({ benefits: { ...plan.benefits, contentAccess: 'SELECTED' } }));
  assert.ok(!ok({ trialDays: 7 }));
  assert.ok(!c.AdminUpdatePlanRequestSchema.safeParse({ trialDays: 7 }).success);
});

test('prices of many titles are set on a route of the owner, not through the bulk edit of the catalog', () => {
  const series = { seriesIds: [ID], dryRun: true };
  assert.ok(c.AdminSetSeriesPricesRequestSchema.safeParse({ ...series, coinPriceDefault: 60 }).success);
  assert.ok(
    !c.AdminBulkSeriesRequestSchema.safeParse({ ...series, action: 'SET_PRICE', coinPriceDefault: 60 })
      .success,
  );
  const episodes = { episodeIds: [ID], dryRun: true };
  assert.ok(c.AdminSetEpisodesAccessRequestSchema.safeParse({ ...episodes, coinPrice: 60 }).success);
  assert.ok(
    !c.AdminBulkEpisodesRequestSchema.safeParse({ ...episodes, action: 'SET_ACCESS', coinPrice: 60 }).success,
  );
  assert.deepEqual(c.routes.admin.setSeriesPrices.auth, { permission: 'economy.config.edit' });
  assert.deepEqual(c.routes.admin.setEpisodesAccess.auth, { permission: 'economy.config.edit' });
});

test('integrations: payment and ad secrets need the owner, other services the technical administrator', () => {
  assert.equal(c.integrationPermission('stripe'), 'platform.payment_provider.manage');
  assert.equal(c.integrationPermission('gateway-freedom-pay'), 'platform.payment_provider.manage');
  assert.equal(c.integrationPermission('admob'), 'platform.ads.edit');
  assert.equal(c.integrationPermission('storage'), 'platform.integration.manage');
  for (const key of ['gateway-', 'gateway-X', 'toString', 'unknown'])
    assert.ok(!c.AdminIntegrationKeySchema.safeParse(key).success, key);
  const tech = c.DEFAULT_ROLE_PERMISSIONS.tech_admin;
  assert.ok(tech.includes('platform.integration.manage'));
  assert.ok(!tech.some((key) => /payment_provider|ads\.edit|finance|economy/.test(key)));
});

test('the finance role works with records and cannot open or export the reports of the owner', () => {
  const finance = c.DEFAULT_ROLE_PERMISSIONS.finance;
  for (const key of ['finance.operations.read', 'finance.operations.export', 'finance.reconciliation.manage'])
    assert.ok(finance.includes(key), key);
  for (const report of ['REVENUE', 'AD_REVENUE', 'CASH_FLOW', 'PROFITABILITY', 'OWNER_SUMMARY'])
    assert.ok(!finance.includes(c.ADMIN_EXPORTS[report]), report);
  for (const report of ['PAYMENTS', 'SETTLEMENTS', 'BANK_STATEMENT', 'EXPENSES'])
    assert.ok(finance.includes(c.ADMIN_EXPORTS[report]), report);
});

test('confirmed and estimated revenue are separate metrics', () => {
  assert.equal(c.METRICS.net_revenue.basis, 'MEASURED');
  assert.equal(c.METRICS.ad_revenue_confirmed.basis, 'MEASURED');
  assert.equal(c.METRICS.ad_revenue.basis, 'ESTIMATED');
  assert.ok(!/\+ ad_revenue\b(?!_)/.test(c.METRICS.net_revenue.definition));
  const estimated = c.FinanceRevenueReportSchema.shape.estimated.shape;
  assert.deepEqual(Object.keys(estimated).sort(), ['ads', 'adsStatus']);
});

test('a bank statement names one amount column, or credit and debit', () => {
  const columns = { bookedOn: 'Date', dateFormat: 'DD.MM.YYYY', decimalSeparator: ',' };
  const ok = (change) => c.FinanceBankColumnsSchema.safeParse({ ...columns, ...change }).success;
  assert.ok(ok({ amount: 'Sum' }));
  assert.ok(ok({ credit: 'In', debit: 'Out' }));
  assert.ok(!ok({}));
  assert.ok(!ok({ credit: 'In' }));
  assert.ok(!ok({ amount: 'Sum', credit: 'In', debit: 'Out' }));
});

test('free episodes: at most ten, at most 60 % of the season, at least one', () => {
  const free = (episodes, cap = 10, share = 60) => c.defaultFreeEpisodeCount(episodes, cap, share);
  assert.deepEqual(
    [0, 1, 2, 5, 10, 16, 17, 60].map((episodes) => free(episodes)),
    [0, 1, 1, 3, 6, 9, 10, 10],
  );
  assert.equal(free(5, 0), 0);
  assert.equal(free(5, 10, 0), 0);
  assert.equal(free(5, 10, 100), 5);
  const { default: cap } = c.SETTINGS['access.free_episode_count_default'];
  const { default: share } = c.SETTINGS['access.free_episode_share_max'];
  assert.equal(free(5, cap, share), 3);
});

test('fifteen ads fit into one evening, and nothing else in the defaults contradicts brief 6', () => {
  for (const key of ['ads.rewarded.hourly_cap', 'ads.rewarded.daily_cap', 'ads.web_rewarded.hourly_cap'])
    assert.equal(c.SETTINGS[key].default, 15, key);
  assert.equal(c.SETTINGS['access.episode_price_default_coins'].default, 40);
  assert.deepEqual(c.SETTINGS['account.min_age_by_country'].default, { KG: 14 });
  for (const key of ['payments.refund.leaving_plan_countries', 'payments.refund.leaving_coins_countries'])
    assert.deepEqual(c.SETTINGS[key].default, { mode: 'ONLY', countries: [] }, key);
});

test('only a network that answers to the server proves a view', () => {
  assert.equal(c.adProofLevel('SIGNED_CALLBACK'), 'SERVER_VERIFIED');
  assert.equal(c.adProofLevel('PROVIDER_API'), 'SERVER_VERIFIED');
  assert.equal(c.adProofLevel('NONE'), 'CLIENT_ATTESTED');
});

test('the focus of a picture runs from the head down to the chin', () => {
  const ok = (focus) => c.ImageFocusSchema.safeParse(focus).success;
  assert.ok(ok({ head: 0.1, brows: 0.24, lips: 0.44, chin: 0.52 }));
  assert.ok(ok({ chin: 0.5 }));
  assert.ok(!ok({}));
  assert.ok(!ok({ brows: 0.5, chin: 0.4 }));
  assert.ok(!ok({ head: 0.3, chin: 0.3 }));
  assert.ok(!ok({ chin: 1.2 }));
  assert.ok(!ok({ eyes: 0.3 }));
});
