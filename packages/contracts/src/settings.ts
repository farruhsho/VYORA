/**
 * Typed registry of configuration keys (BUSINESS_RULES section 19), plus keys that other documents define.
 * The service reads a row of `platform_settings` and falls back to `default`; writes are validated with `schema`,
 * versioned and audited (BR-850). A numeric range that section 19 does not state is a sanity bound chosen here and is
 * marked `boundsAssumed`.
 *
 * Runtime values that live in their own table are marked `table`: the registry then only holds the platform default.
 */
import { z } from 'zod';
import { CountryCodeSchema, IsoDateSchema, LocalTimeSchema, TimeZoneSchema } from './common';
import { ContentRatingSchema, IdentityCheckMethodSchema } from './generated/enums';
import type { PermissionName } from './permissions';

interface SettingSpec<T extends z.ZodType = z.ZodType> {
  readonly schema: T;
  readonly default: z.output<T>;
  readonly description: string;
  /** Rules that define or use the value. UR-xx are proposals (USER_FLOWS section 6). */
  readonly refs: string;
  /** Who may change it. Default: `platform.settings.edit` (owner). */
  readonly editableBy?: PermissionName;
  /** Needs founder approval before production. */
  readonly founder?: true;
  readonly boundsAssumed?: true;
  readonly table?:
    'ad_policy_rules' | 'ranking_configs' | 'products' | 'ai_budgets' | 'localization_auto_publish_policies';
}

const setting = <T extends z.ZodType>(
  schema: T,
  defaultValue: z.output<T>,
  description: string,
  refs: string,
  extra: Pick<SettingSpec, 'editableBy' | 'founder' | 'boundsAssumed' | 'table'> = {},
): SettingSpec<T> => ({ schema, default: defaultValue, description, refs, ...extra });

const int = (min: number, max: number) => z.int().min(min).max(max);
const num = (min: number, max: number) => z.number().min(min).max(max);
const assumed = { boundsAssumed: true } as const;
const adRule = { table: 'ad_policy_rules', boundsAssumed: true, editableBy: 'platform.ads.edit' } as const;
const expiryDays = (source: string) =>
  setting(int(7, 365), 30, `Days until ${source} coins expire`, 'BR-320');

/** Ranking weights: every weight in [0, 1], sum 1.0 (BR-903). */
export const RankingWeightsSchema = z
  .strictObject({
    cont: num(0, 1),
    aff: num(0, 1),
    qual: num(0, 1),
    lang: num(0, 1),
    pop: num(0, 1),
    fresh: num(0, 1),
    eng: num(0, 1),
    rewatch: num(0, 1),
  })
  .refine((weights) => Math.abs(Object.values(weights).reduce((sum, w) => sum + w, 0) - 1) < 1e-6, {
    error: 'Weights must sum to 1.0',
  });
export type RankingWeights = z.infer<typeof RankingWeightsSchema>;

/** Countries where a capability is on. `ALL_EXCEPT []` means everywhere. */
export const CountryRuleSchema = z.strictObject({
  mode: z.enum(['ALL_EXCEPT', 'ONLY']),
  countries: z.array(CountryCodeSchema).max(250),
});

export const SETTINGS = {
  // ---- access ----
  'access.free_episode_count_default': setting(
    int(0, 10_000),
    10,
    'Most free episodes a standard series gets by itself. A number set for a series goes first',
    'BR-101',
  ),
  'access.free_episode_share_max': setting(
    int(0, 100),
    60,
    'Most percent of a season that is free by itself, so that a short series still has something to sell. At least 1 episode',
    'BR-101',
  ),
  'access.premium_only_free_count_default': setting(
    int(0, 10_000),
    3,
    'Free episodes of a premium-only series',
    'BR-105',
  ),
  'access.episode_price_default_coins': setting(
    int(1, 5000),
    40,
    'Default coin price of an episode',
    'BR-109',
  ),
  'access.auto_unlock_daily_max': setting(int(0, 100), 20, 'Auto-unlocks per user per reward day', 'BR-215'),

  // ---- rewarded unlocks (BR-214..219). Limits, duration and eligibility: rewarded_unlock_policies ----
  'platform.time_zone': setting(
    TimeZoneSchema,
    'UTC',
    'Time zone of the platform: the default of reports and of the reward reset',
    'BR-216, BI-006',
    { founder: true },
  ),
  'rewards.unlock.reset_time_zone': setting(
    TimeZoneSchema.nullable(),
    null,
    'Midnight in this zone starts a new day for rewarded unlocks. null = platform.time_zone; Kyrgyzstan: Asia/Bishkek',
    'BR-216',
    { founder: true, editableBy: 'economy.reward_limit.edit' },
  ),
  'rewards.unlock.country_change_min_days': setting(
    int(1, 365),
    30,
    'Days between two changes of the country whose limits apply to a person. Travelling or a VPN changes nothing sooner',
    'BR-217',
    { ...assumed, editableBy: 'economy.reward_limit.edit' },
  ),
  'ads.days_without_ads': setting(
    z
      .array(
        z.strictObject({
          date: IsoDateSchema,
          /** Null = every country. */
          countryCode: CountryCodeSchema.nullable(),
          reason: z.string().trim().min(1).max(200),
        }),
      )
      .max(366),
    [],
    'Days on which no ad is offered or shown, for example a day of mourning. Local calendar day of the country',
    'BR-513',
    { editableBy: 'platform.ads.edit' },
  ),
  'ads.coin_rewards.enabled': setting(
    z.boolean(),
    false,
    'Offer rewarded ads for bonus coins too. Every such ad takes one slot of the daily limit of rewarded unlocks',
    'BR-517',
    { founder: true, editableBy: 'economy.reward_limit.edit' },
  ),

  // ---- coin economy ----
  'economy.bonus_expiry_days.daily': expiryDays('daily bonus'),
  'economy.bonus_expiry_days.task': expiryDays('task'),
  'economy.bonus_expiry_days.ad_reward': expiryDays('rewarded ad'),
  'economy.bonus_expiry_days.referral': expiryDays('referral'),
  'economy.bonus_expiry_days.promo': expiryDays('promo code'),
  'economy.bonus_expiry_days.admin_grant': expiryDays('staff-granted'),
  'economy.bonus_expiry_days.compensation': expiryDays('compensation'),
  'economy.coin_packs': setting(
    z
      .array(
        z.strictObject({
          coins: int(1, 1_000_000),
          /** Base price in US cents; store tiers and web price lists derive from it. */
          usdMinor: int(1, 1_000_000),
          firstPurchaseOnly: z.boolean(),
        }),
      )
      .min(1)
      .max(20),
    [
      { coins: 100, usdMinor: 99, firstPurchaseOnly: false },
      { coins: 550, usdMinor: 499, firstPurchaseOnly: false },
      { coins: 1150, usdMinor: 999, firstPurchaseOnly: false },
      { coins: 2400, usdMinor: 1999, firstPurchaseOnly: false },
      { coins: 6250, usdMinor: 4999, firstPurchaseOnly: false },
      { coins: 300, usdMinor: 99, firstPurchaseOnly: true },
    ],
    'Proposed coin pack ladder. Seeds the products table; the live catalog is products and price_points',
    'BR-405',
    { ...assumed, founder: true, table: 'products', editableBy: 'economy.price.edit' },
  ),
  'economy.web_purchase_daily_max': setting(
    z.strictObject({ count: int(0, 100), usdMinor: int(0, 1_000_000) }),
    { count: 5, usdMinor: 20_000 },
    'Web coin purchases per user per day: number and USD-equivalent cents',
    'BR-409',
    { ...assumed, editableBy: 'economy.price.edit' },
  ),

  // ---- rewards and referral ----
  'rewards.daily.schedule': setting(
    z.array(int(0, 10_000)).length(7),
    [5, 5, 10, 10, 15, 15, 30],
    'Daily bonus coins for streak days 1-7',
    'BR-451',
    { editableBy: 'economy.config.edit' },
  ),
  'rewards.daily_earn_cap': setting(
    int(0, 10_000),
    300,
    'Bonus coins a user can earn per reward day',
    'BR-460',
    {
      editableBy: 'economy.config.edit',
    },
  ),
  'rewards.claim_min_interval_h': setting(int(1, 23), 12, 'Hours between two daily claims', 'BR-454'),
  'rewards.tz_change_min_days': setting(int(1, 365), 30, 'Days between reward time zone changes', 'BR-453'),
  'referral.referrer_reward': setting(int(0, 10_000), 100, 'Coins for the referrer', 'BR-471', assumed),
  'referral.referee_reward': setting(int(0, 10_000), 50, 'Coins for the referred user', 'BR-471', assumed),
  'referral.monthly_cap': setting(
    int(0, 10_000),
    10,
    'Qualified referrals credited per month',
    'BR-472',
    assumed,
  ),
  'referral.lifetime_cap': setting(
    int(0, 100_000),
    50,
    'Qualified referrals credited in total',
    'BR-472',
    assumed,
  ),

  // ---- advertising (a country row in ad_policy_rules overrides these) ----
  'ads.rewarded.enabled_countries': setting(
    CountryRuleSchema,
    { mode: 'ALL_EXCEPT', countries: [] },
    'Countries where an ad can pay coins. Unlocks with an ad are switched per country in the reward rules (BR-217)',
    'BR-513',
    adRule,
  ),
  'ads.rewarded.reward_amount': setting(int(1, 1000), 10, 'Bonus coins per verified rewarded ad', 'BR-514', {
    table: 'ad_policy_rules',
    editableBy: 'platform.ads.edit',
  }),
  'ads.rewarded.hourly_cap': setting(int(0, 60), 15, 'Coin ads per user per rolling hour', 'BR-510', adRule),
  'ads.rewarded.daily_cap': setting(int(0, 200), 15, 'Coin ads per user per reward day', 'BR-510', adRule),
  'ads.rewarded.cooldown_s': setting(int(0, 3600), 30, 'Seconds between two coin ads', 'BR-510', adRule),
  'ads.rewarded.device_daily_cap': setting(
    int(0, 500),
    30,
    'Rewarded ads per device per day, all accounts and purposes',
    'BR-511',
    adRule,
  ),
  'ads.rewarded.session_ttl_min': setting(
    int(10, 120),
    60,
    'Minutes a rewarded ad session is creditable',
    'BR-502',
    {
      table: 'ad_policy_rules',
      editableBy: 'platform.ads.edit',
    },
  ),
  'ads.rewarded.allow_premium': setting(z.boolean(), false, 'Offer rewarded ads to ad-free plans', 'BR-501', {
    editableBy: 'platform.ads.edit',
  }),
  'ads.web_rewarded.enabled': setting(
    z.boolean(),
    false,
    'Coin ads on the web. Needs an ad provider whose reward the server can verify. Unlocks: reward rule of the platform WEB',
    'BR-520',
    { editableBy: 'platform.ads.edit' },
  ),
  'ads.web_rewarded.hourly_cap': setting(int(0, 60), 15, 'Web coin ads per user per hour', 'BR-520', adRule),
  'ads.web_rewarded.daily_cap': setting(
    int(0, 200),
    15,
    'Web coin ads per user per reward day',
    'BR-520',
    adRule,
  ),
  'ads.interstitial.every_n_boundaries': setting(
    int(1, 100),
    3,
    'Episode ends per interstitial',
    'BR-531',
    adRule,
  ),
  'ads.interstitial.min_gap_min': setting(int(1, 240), 5, 'Minutes between interstitials', 'BR-531', adRule),
  'ads.interstitial.minor_min_gap_min': setting(
    int(10, 240),
    10,
    'Minutes between interstitials for minors',
    'BR-533',
    adRule,
  ),

  // ---- premium ----
  'premium.web_hold_until_day': setting(
    int(1, 60),
    30,
    'Day on which a failed web renewal expires',
    'BR-623',
    assumed,
  ),
  'payments.gateway.retry_days': setting(
    z.array(int(1, 30)).min(1).max(6),
    [1, 3, 6],
    'Days after a failed renewal charge of a bank gateway on which this server tries again',
    'BR-626',
    { ...assumed, editableBy: 'platform.payment_provider.manage' },
  ),
  'payments.checkout_ttl_min': setting(int(5, 1440), 30, 'Minutes a payment page can be paid', 'BR-416', {
    ...assumed,
    editableBy: 'platform.payment_provider.manage',
  }),
  'payments.refund.auto_window_days': setting(
    int(0, 60),
    14,
    'Days in which a web purchase is refunded without a person, while no coin is spent. 0 = a person decides every time',
    'BR-723',
    { ...assumed, editableBy: 'platform.payment_provider.manage' },
  ),
  'payments.refund.auto_window_days_by_country': setting(
    z.record(CountryCodeSchema, int(0, 60)),
    {},
    'Other value for buyers of a country, for example when its law gives more days',
    'BR-723',
    { editableBy: 'platform.payment_provider.manage' },
  ),
  'payments.refund.leaving_plan_countries': setting(
    CountryRuleSchema,
    { mode: 'ONLY', countries: [] },
    'Countries where a person who ends a web plan at once gets the unused days back. Elsewhere the plan runs to its paid end',
    'BR-627',
    { founder: true, editableBy: 'platform.payment_provider.manage' },
  ),
  'payments.refund.leaving_coins_countries': setting(
    CountryRuleSchema,
    { mode: 'ONLY', countries: [] },
    'Countries where a person who leaves gets unspent coins that were bought on the web back, at the price paid',
    'BR-727',
    { founder: true, editableBy: 'platform.payment_provider.manage' },
  ),
  'premium.family_sharing': setting(z.boolean(), false, 'Apple Family Sharing for subscriptions', 'BR-621', {
    founder: true,
  }),

  // ---- guests and accounts ----
  'guest.session_ttl_days': setting(
    int(1, 365),
    90,
    'Days a guest session lives after last activity',
    'BR-751',
    assumed,
  ),
  'guest.max_rating': setting(ContentRatingSchema, 'AGE_16', 'Highest rating guests can watch', 'BR-1402'),
  'guest.wallet_enabled': setting(z.boolean(), false, 'Guest wallet fallback (GUEST-006)', 'BR-756'),
  'guest.rewarded_unlocks_enabled': setting(
    z.boolean(),
    false,
    'Guests may open a locked episode with one verified rewarded ad, without an account. The limits are kept per guest session and per device (the same daily limit, 3 guest earners per device in 30 days). Off by default: BR-757 forbids rewarded ads for guests until the founder decides (D-035)',
    'BR-757, GUEST-007',
    { editableBy: 'platform.ads.edit', founder: true },
  ),
  'account.min_age': setting(int(13, 21), 13, 'Minimum age to register', 'BR-1400', {
    ...assumed,
    founder: true,
  }),
  'account.min_age_by_country': setting(
    z.record(CountryCodeSchema, int(13, 21)),
    { KG: 14 },
    'Higher minimum age per country where the law requires it. Kyrgyzstan: own consent from 14 (Digital Code, Art. 81)',
    'BR-1400',
    { ...assumed, founder: true },
  ),
  'privacy.request_due_working_days': setting(
    int(1, 20),
    7,
    'Working days to answer a request for a copy or a correction of personal data. Kyrgyzstan: 7 (Digital Code, Art. 73, 75)',
    'BR-1432',
    { ...assumed, founder: true },
  ),
  'support.answer_due_working_days': setting(
    int(1, 20),
    5,
    'Working days to answer a complaint, a report or an appeal, or to explain the delay. Kyrgyzstan: 5 (Digital Code, Art. 119)',
    'BR-1310, BR-1312',
    { ...assumed, founder: true },
  ),
  'legal.terms_notice_days': setting(
    int(0, 180),
    30,
    'Days between the publication of a major change of a legal text and its start. Until then the old text applies',
    'BR-1411',
    { ...assumed, founder: true },
  ),
  'platform.served_countries': setting(
    CountryRuleSchema,
    { mode: 'ALL_EXCEPT', countries: [] },
    'Countries where new guests and new accounts can start. People who already have an account keep it',
    'BR-1406',
    { founder: true },
  ),
  'auth.reauth_max_age_min': setting(
    int(1, 60),
    5,
    'Minutes a re-authentication stays fresh',
    'G-REAUTH',
    assumed,
  ),
  'auth.reauth_report_max_age_min': setting(
    int(5, 120),
    30,
    'Minutes a re-authentication stays fresh for reading the full financial reports',
    'G-REAUTH, BR-858',
    assumed,
  ),
  'auth.mfa.max_attempts': setting(
    int(3, 10),
    5,
    'Wrong codes in 15 min before the delay applies',
    'UR-11',
    assumed,
  ),
  'auth.mfa.recovery_code_count': setting(int(5, 20), 10, 'Recovery codes per set', 'UR-11', assumed),

  // ---- governance ----
  'admin.four_eyes.coin_grant_threshold': setting(
    int(0, 5000),
    5000,
    'Coin grant above which a second approver or the owner is needed',
    'BR-853',
    assumed,
  ),
  'admin.four_eyes.refund_threshold_usd': setting(
    int(0, 100_000),
    100,
    'Web refund (USD) above which a second approver is needed',
    'BR-853',
    assumed,
  ),
  // Sums over time, so that nobody goes around the limits with many small actions.
  'admin.four_eyes.window_days': setting(
    int(1, 365),
    30,
    'Days over which coins, Premium days and access given to one user by all staff are added up',
    'BR-853',
    assumed,
  ),
  'admin.four_eyes.staff_daily_coins': setting(
    int(0, 50_000),
    20_000,
    'Coins one staff member may give in 24 hours without a second approver',
    'BR-853',
    assumed,
  ),
  'admin.four_eyes.staff_daily_refund_usd': setting(
    int(0, 100_000),
    500,
    'Web refunds (USD) one staff member may start in 24 hours without a second approver',
    'BR-853',
    assumed,
  ),
  'admin.four_eyes.comp_premium_days': setting(
    int(0, 90),
    90,
    'Complimentary Premium days for one user without a second approver',
    'BR-853',
    assumed,
  ),
  'admin.four_eyes.access_grants_per_user': setting(
    int(0, 100),
    10,
    'Opened episodes and series for one user without a second approver',
    'BR-853',
    assumed,
  ),
  'studio.allow_self_approval': setting(
    z.boolean(),
    false,
    'Let a producer approve own language versions and publications; such records are flagged',
    'ROLE-005',
  ),

  // ---- statistics (BR-765) ----
  'analytics.valid_view': setting(
    z.strictObject({ minSeconds: int(1, 120), minPercent: int(1, 100), dedupeMinutes: int(1, 1440) }),
    { minSeconds: 10, minPercent: 30, dedupeMinutes: 30 },
    'A valid view needs one of the two minimums; a viewer counts once per episode within the window',
    'BR-765',
    assumed,
  ),

  // ---- recommendations ----
  'rec.weights': setting(
    RankingWeightsSchema,
    { cont: 0.25, aff: 0.2, qual: 0.15, lang: 0.1, pop: 0.1, fresh: 0.1, eng: 0.05, rewatch: 0.05 },
    'Feed ranking weights',
    'BR-903, BR-913',
    { table: 'ranking_configs' },
  ),
  'rec.cold_start_weights': setting(
    RankingWeightsSchema,
    { cont: 0, aff: 0, qual: 0.3, lang: 0.25, pop: 0.25, fresh: 0.2, eng: 0, rewatch: 0 },
    'Weights for guests, new users and the non-personalized feed',
    'BR-908, BR-909',
    { table: 'ranking_configs' },
  ),
  'rec.exploration_every_n': setting(int(2, 100), 10, 'One exploration item per N feed items', 'BR-907', {
    ...assumed,
    table: 'ranking_configs',
  }),

  // ---- AI gateway ----
  'ai.budget.platform_monthly_usd': setting(
    num(0, 1_000_000),
    0,
    'Platform AI budget per month. 0 blocks every paid job',
    'BR-1201',
    { ...assumed, founder: true, table: 'ai_budgets', editableBy: 'ai.budget.edit' },
  ),
  'ai.budget.platform_daily_usd': setting(
    num(0, 1_000_000).nullable(),
    null,
    'Platform AI spend per day. null = only the monthly budget applies',
    'BR-1200, brief 3 section 2',
    { ...assumed, table: 'ai_budgets', editableBy: 'ai.budget.edit' },
  ),
  'ai.quota.user_daily_usd': setting(
    num(0, 1_000_000).nullable(),
    null,
    'AI spend per staff member per day. null = no personal limit',
    'brief 3 section 2',
    { ...assumed, table: 'ai_budgets', editableBy: 'ai.budget.edit' },
  ),
  'ai.quota.user_monthly_usd': setting(
    num(0, 1_000_000).nullable(),
    null,
    'AI spend per staff member per month. null = no personal limit',
    'brief 3 section 2',
    { ...assumed, table: 'ai_budgets', editableBy: 'ai.budget.edit' },
  ),
  'ai.quota.user_daily_jobs': setting(
    int(0, 10_000),
    200,
    'AI jobs per staff member per day',
    'brief 3 section 2',
    {
      ...assumed,
      table: 'ai_budgets',
      editableBy: 'ai.budget.edit',
    },
  ),
  'ai.quota.user_concurrent_jobs': setting(
    int(1, 100),
    5,
    'Running AI jobs per staff member',
    'brief 3 section 2',
    {
      ...assumed,
      editableBy: 'ai.budget.edit',
    },
  ),
  'ai.job_approval_threshold_usd': setting(num(0, 10_000), 5, 'Job estimate that needs approval', 'BR-1204', {
    ...assumed,
    editableBy: 'ai.budget.edit',
  }),
  'ai.reservation_factor': setting(
    num(1, 2),
    1.2,
    'Reserved amount as a multiple of the estimate',
    'BR-1203',
  ),
  'ai.job_cost_cap_factor': setting(
    num(1, 2),
    2,
    'Spend cap of a job as a multiple of the estimate',
    'BR-1224',
  ),
  'ai.retries.cheap': setting(int(1, 5), 3, 'Attempts per model for cheap tasks', 'BR-1221'),
  'ai.retries.expensive': setting(int(1, 3), 2, 'Attempts per model for expensive tasks', 'BR-1221'),
  'ai.fallback.max_cost_factor': setting(
    num(1, 5),
    1.5,
    'Fallback estimate limit vs the original',
    'BR-1223',
    assumed,
  ),
  'ai.circuit.fail_ratio': setting(
    num(0.1, 1),
    0.5,
    'Failure ratio that opens a circuit',
    'BR-1230',
    assumed,
  ),
  'ai.circuit.window_calls': setting(int(5, 1000), 20, 'Calls in the circuit window', 'BR-1230', assumed),
  'ai.circuit.open_min': setting(int(1, 120), 5, 'Minutes a circuit stays open', 'BR-1230', assumed),
  'ai.max_wall_time_min': setting(
    z.strictObject({
      text: int(1, 240),
      image: int(1, 240),
      tts: int(1, 240),
      video: int(1, 240),
      lipSync: int(1, 240),
      upscale: int(1, 240),
    }),
    { text: 2, image: 5, tts: 5, video: 30, lipSync: 30, upscale: 30 },
    'Minutes before a running attempt gets a status check',
    'BR-1229',
    assumed,
  ),

  // ---- localization, quality, identity ----
  'loc.auto_publish': setting(
    z.literal(false),
    false,
    'Cannot be enabled globally: policies exist per series, language and track type',
    'BR-1102, BR-1103',
    { table: 'localization_auto_publish_policies', editableBy: 'localization.auto_publish.edit' },
  ),
  'qc.loudness_lufs': setting(num(-31, -9), -16, 'Integrated loudness target', 'BR-1014', assumed),
  'qc.true_peak_dbtp': setting(num(-9, 0), -1, 'Maximum true peak', 'BR-1010, BR-1014', assumed),
  'quality.auto_regen_max': setting(
    int(0, 5),
    2,
    'Automatic regenerations per shot and stage',
    'UR-01',
    assumed,
  ),
  'identity.thresholds': setting(
    z.partialRecord(IdentityCheckMethodSchema, num(0, 1)),
    {},
    'Similarity threshold per method, set only after calibration. Without one a human checks every shot',
    'UR-02',
  ),

  // ---- notifications ----
  'notif.quiet_hours': setting(
    z.strictObject({ start: LocalTimeSchema, end: LocalTimeSchema }),
    { start: '22:00', end: '08:00' },
    'Default quiet hours in the user time zone',
    'BR-1502',
  ),
  'notif.daily_push_cap': setting(
    int(0, 20),
    3,
    'Non-transactional pushes per user per day',
    'BR-1503',
    assumed,
  ),

  // ---- marketing and SEO ----
  'marketing.attribution_window_days': setting(
    int(1, 90),
    30,
    'Days a campaign click can earn credit',
    'UR-08',
    assumed,
  ),
  'marketing.automation.max_days': setting(
    int(1, 90),
    90,
    'Longest automation grant for an account',
    'UR-07',
  ),
  'marketing.late_post_max_min': setting(
    int(5, 1440),
    60,
    'Minutes a late post may still go out',
    'UR-15',
    assumed,
  ),
  'seo.min_items_per_listing': setting(
    int(1, 50),
    3,
    'Series a listing page needs to be indexable',
    'UR-10',
    assumed,
  ),
} as const satisfies Record<string, SettingSpec>;

export type SettingKey = keyof typeof SETTINGS;
export type SettingValue<K extends SettingKey> = z.output<(typeof SETTINGS)[K]['schema']>;
export type PlatformSettings = { [K in SettingKey]: SettingValue<K> };

export const SETTING_KEYS = Object.keys(SETTINGS) as SettingKey[];
export const SettingKeySchema = z.enum(SETTING_KEYS as [SettingKey, ...SettingKey[]]);

/** Specification of a key with the optional fields visible. */
export const settingSpec = (key: SettingKey): SettingSpec => SETTINGS[key];

/** Permission needed to change a key. */
export const settingPermission = (key: SettingKey): PermissionName =>
  settingSpec(key).editableBy ?? 'platform.settings.edit';

/** Validates one value. Throws a ZodError when it is out of bounds. */
export const parseSetting = <K extends SettingKey>(key: K, value: unknown): SettingValue<K> =>
  SETTINGS[key].schema.parse(value) as SettingValue<K>;

/** Validates a whole map of stored values and fills the defaults of missing keys. */
export const PlatformSettingsSchema = z.object(
  Object.fromEntries(
    SETTING_KEYS.map((key) => [key, settingSpec(key).schema.default(settingSpec(key).default as never)]),
  ),
) as unknown as z.ZodType<PlatformSettings, Partial<PlatformSettings>>;

// ---- feature flags -----------------------------------------------------------------------------

interface FlagSpec {
  readonly enabled: boolean;
  /** Kill switches are named after the capability: switching one off disables the capability. */
  readonly isKillSwitch: boolean;
  readonly description: string;
}

/**
 * Seed of `feature_flags` (ADM-018, MR-41). `enabled: true` always means "the capability is available". A capability
 * whose provider has no credentials stays "awaiting configuration" whatever the flag says (D-007).
 */
export const FEATURE_FLAGS = {
  registrations: { enabled: true, isKillSwitch: true, description: 'New accounts' },
  'payments.stripe': { enabled: true, isKillSwitch: true, description: 'Web payments' },
  'payments.apple': { enabled: true, isKillSwitch: true, description: 'App Store purchases' },
  'payments.google': { enabled: true, isKillSwitch: true, description: 'Google Play purchases' },
  'payments.gateway': { enabled: true, isKillSwitch: true, description: 'Hosted checkout of other banks' },
  ads: { enabled: true, isKillSwitch: true, description: 'All advertising' },
  rewarded_unlocks: { enabled: true, isKillSwitch: true, description: 'Unlocking with a rewarded ad' },
  ai_generation: { enabled: true, isKillSwitch: true, description: 'New AI generation jobs' },
  marketing_publishing: { enabled: true, isKillSwitch: true, description: 'Publishing to social accounts' },
  viewer_mfa: { enabled: false, isKillSwitch: false, description: 'Two-step sign-in for viewers (AUTH-010)' },
  referrals: { enabled: false, isKillSwitch: false, description: 'Referral program (RWD-003)' },
  comments: { enabled: false, isKillSwitch: false, description: 'Comments (SOC-005)' },
} as const satisfies Record<string, FlagSpec>;

export type FeatureFlagKey = keyof typeof FEATURE_FLAGS;
export const FEATURE_FLAG_KEYS = Object.keys(FEATURE_FLAGS) as FeatureFlagKey[];
export const FeatureFlagKeySchema = z.enum(FEATURE_FLAG_KEYS as [FeatureFlagKey, ...FeatureFlagKey[]]);
