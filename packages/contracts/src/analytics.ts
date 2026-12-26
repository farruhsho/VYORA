/**
 * Event ingestion and dashboards. The ingestion route uses ClientEventBatchSchema from events.ts.
 * Schemas for routes/analytics.routes.ts. Name prefixes: Analytics*, Metric*. Conventions: README.md.
 *
 * Rules for every number (brief 3 section 6, BI-006, BI-007):
 * - Measured values and estimates are separate fields or lists, never one list with a label that can be overlooked.
 * - A value that cannot be computed is null with a `status`. Zero means "measured, and it was zero".
 * - Test data is excluded. `includeTest` needs `analytics.test_data.read`; `meta.includesTest` then tells the interface
 *   to show the test data banner.
 * - Money in reports is USD in micros, converted at the rate of the transaction day (BR-415).
 * - Confirmed and estimated revenue are never added up (BR-890): `ad_revenue` is shown next to `net_revenue`, not in it.
 * - Money belongs to the owner. In a report that other staff may open too, money is left out or null unless the caller
 *   holds `finance.report.read` and re-authenticated lately; `meta.money` tells why.
 */
import { z } from 'zod';
import { AdminEpisodeRefSchema } from './admin';
import {
  CoinsSchema,
  CountryCodeSchema,
  DATE_RANGE_SHAPE,
  IdSchema,
  InternalPathSchema,
  IsoDateSchema,
  IsoDateTimeSchema,
  LanguageCodeSchema,
  TimeZoneSchema,
  UsdMicrosSchema,
  pageOf,
  pageQuery,
  queryBoolean,
  queryInt,
  queryList,
  sortBy,
  text,
} from './common';
import { EVENT_NAMES, type EventName } from './events';
import {
  ActorTypeSchema,
  AdNetworkSchema,
  AiTaskTypeSchema,
  ClientPlatformSchema,
  ContentTypeSchema,
  EntitlementStateSchema,
  MetricBasisSchema,
  ModerationActionTypeSchema,
  ModerationPrioritySchema,
  ReportCategorySchema,
  RewardFailureCodeSchema,
  RewardSourceSchema,
  UnlockScopeSchema,
} from './generated/enums';
import type { PermissionName } from './permissions';

// ---- metric catalogue --------------------------------------------------------------------------

export const MetricUnitSchema = z.enum(['COUNT', 'RATIO', 'SECONDS', 'USD_MICROS']);
export type MetricUnit = z.infer<typeof MetricUnitSchema>;

/** Where a value comes from. */
export const MetricSourceSchema = z.enum([
  'EVENTS',
  'DATABASE',
  'LEDGER',
  'PAYMENTS',
  'COST_LINES',
  /** Recorded invoices. */
  'EXPENSES',
  /** Imported from an ad network, payment provider or cloud provider. */
  'PROVIDER_REPORT',
  /** Computed from other values; see `method`. */
  'FORMULA',
]);
export type MetricSource = z.infer<typeof MetricSourceSchema>;

interface MetricSpec {
  readonly unit: MetricUnit;
  /** Fixed per metric. A measured and an estimated variant of the same cost are two metrics. */
  readonly basis: 'MEASURED' | 'ESTIMATED';
  readonly source: MetricSource;
  /** Needed to see it. */
  readonly permission: PermissionName;
  /** Shown as help text. KPI definitions: PRD 1.1. */
  readonly definition: string;
  /** Events behind it, for the drill-down to listEvents. */
  readonly events?: readonly EventName[];
}

const measured = (
  unit: MetricUnit,
  source: MetricSource,
  permission: PermissionName,
  definition: string,
  events?: readonly EventName[],
) => ({ unit, basis: 'MEASURED', source, permission, definition, events }) as const;
/** `definition` contains the formula. */
const estimated = (unit: MetricUnit, source: MetricSource, permission: PermissionName, definition: string) =>
  ({ unit, basis: 'ESTIMATED', source, permission, definition }) as const;

const VIEWERS = 'analytics.platform.read';
const MONEY = 'finance.report.read';

/** Every number of the dashboards. Keys are stored in `analytics_daily_metrics.metric`. */
export const METRICS = {
  // ---- people ----
  total_users: measured('COUNT', 'DATABASE', VIEWERS, 'Registered accounts that are not deleted'),
  new_accounts: measured('COUNT', 'EVENTS', VIEWERS, 'Completed registrations', ['signup_completed']),
  dau: measured('COUNT', 'EVENTS', VIEWERS, 'People and guests with a session in the UTC day', [
    'session_start',
  ]),
  mau: measured('COUNT', 'EVENTS', VIEWERS, 'People and guests with a session in the last 30 UTC days', [
    'session_start',
  ]),
  wau: measured('COUNT', 'EVENTS', VIEWERS, 'People and guests with a session in the last 7 UTC days', [
    'session_start',
  ]),
  returning_users: measured(
    'COUNT',
    'EVENTS',
    VIEWERS,
    'People and guests with a session in the period and an earlier one on another UTC day',
    ['session_start'],
  ),
  plan_subscribers: measured('COUNT', 'DATABASE', VIEWERS, 'Accounts with an active paid or trial plan'),
  free_users: measured('COUNT', 'DATABASE', VIEWERS, 'Registered accounts without an active plan'),
  subscriber_churn: measured(
    'RATIO',
    'DATABASE',
    VIEWERS,
    'Subscriptions that ended in the period / active ones at its start',
  ),
  suspicious_accounts: measured('COUNT', 'DATABASE', VIEWERS, 'Accounts with an open risk flag'),
  concurrent_viewers: measured('COUNT', 'DATABASE', VIEWERS, 'Open playback sessions right now'),
  guest_viewers: measured('COUNT', 'EVENTS', VIEWERS, 'Guest sessions that started an episode', [
    'playback_start',
  ]),
  guest_conversion: measured(
    'RATIO',
    'EVENTS',
    VIEWERS,
    'New guest sessions merged into a new account within 30 days / new guest sessions',
    ['guest_session_created', 'merge_completed'],
  ),
  active_countries: measured('COUNT', 'EVENTS', VIEWERS, 'Countries with at least one viewer', [
    'playback_start',
  ]),
  active_languages: measured('COUNT', 'EVENTS', VIEWERS, 'Audio languages that were watched', [
    'playback_start',
  ]),
  retention_d1: measured('RATIO', 'EVENTS', VIEWERS, 'Share of a first-day cohort with a session on day 1', [
    'session_start',
  ]),
  retention_d7: measured('RATIO', 'EVENTS', VIEWERS, 'Share of a first-day cohort with a session on day 7', [
    'session_start',
  ]),
  retention_d30: measured(
    'RATIO',
    'EVENTS',
    VIEWERS,
    'Share of a first-day cohort with a session on day 30',
    ['session_start'],
  ),

  // ---- watching ----
  watch_seconds: measured('SECONDS', 'EVENTS', VIEWERS, 'Watch time accepted by the server', [
    'playback_session_ended',
  ]),
  published_films: measured('COUNT', 'DATABASE', VIEWERS, 'Published films'),
  published_episodes: measured('COUNT', 'DATABASE', VIEWERS, 'Published episodes of series'),
  episode_starts: measured('COUNT', 'EVENTS', VIEWERS, 'Started episodes and films', ['playback_start']),
  valid_views: measured(
    'COUNT',
    'DATABASE',
    VIEWERS,
    'Views with enough watch time by a person who is not suspicious, once per viewer, episode and window (BR-765)',
  ),
  suspicious_views: measured('COUNT', 'DATABASE', VIEWERS, 'Views left out of valid_views as suspicious'),
  unique_viewers: measured('COUNT', 'EVENTS', VIEWERS, 'People and guests with a valid view'),
  average_watch_seconds: measured('SECONDS', 'EVENTS', VIEWERS, 'watch_seconds / episode_starts'),
  rewarded_unlocks: measured('COUNT', 'DATABASE', VIEWERS, 'Content unlocked by a verified rewarded ad', [
    'episode_unlocked',
  ]),
  coin_unlocks: measured('COUNT', 'DATABASE', VIEWERS, 'Content unlocked with coins', ['episode_unlocked']),
  completion_rate: measured(
    'RATIO',
    'EVENTS',
    VIEWERS,
    'Episodes watched to at least 90 % / started episodes',
    ['playback_complete', 'playback_start'],
  ),
  unlock_conversion: measured(
    'RATIO',
    'EVENTS',
    VIEWERS,
    'People with an episode unlock from a paid source / people who saw a locked episode',
    ['episode_unlocked', 'locked_episode_view'],
  ),
  purchase_conversion: measured(
    'RATIO',
    'PAYMENTS',
    MONEY,
    'People with a verified payment / people with a session',
  ),

  // ---- money that was measured ----
  coin_sales: measured(
    'USD_MICROS',
    'PAYMENTS',
    MONEY,
    'Verified coin pack payments before fees and refunds',
  ),
  coin_revenue: measured(
    'USD_MICROS',
    'LEDGER',
    MONEY,
    'Purchased coins spent on episodes x their value after store fees (BR-311)',
  ),
  subscription_revenue: measured(
    'USD_MICROS',
    'PAYMENTS',
    MONEY,
    'Verified subscription payments before fees and refunds',
  ),
  refunds: measured('USD_MICROS', 'PAYMENTS', MONEY, 'Refunds and lost disputes'),
  payment_fees: measured('USD_MICROS', 'PAYMENTS', MONEY, 'Store, payment and dispute fees'),
  net_payment_revenue: measured(
    'USD_MICROS',
    'PAYMENTS',
    MONEY,
    'Coin and subscription payments - taxes - fees - refunds. Advertising is not included',
  ),
  gross_revenue: measured(
    'USD_MICROS',
    'FORMULA',
    MONEY,
    'Coin and subscription payments before fees, taxes and refunds + ad_revenue_confirmed',
  ),
  ad_revenue_confirmed: measured(
    'USD_MICROS',
    'PROVIDER_REPORT',
    MONEY,
    'Earnings that the ad networks finalized, rewarded ads included',
  ),
  rewarded_ad_revenue_confirmed: measured(
    'USD_MICROS',
    'PROVIDER_REPORT',
    MONEY,
    'Finalized earnings of rewarded ads. Part of ad_revenue_confirmed',
  ),
  net_revenue: measured(
    'USD_MICROS',
    'FORMULA',
    MONEY,
    'net_payment_revenue + ad_revenue_confirmed. Earnings that are not finalized are not included',
  ),
  operating_expenses: measured(
    'USD_MICROS',
    'EXPENSES',
    MONEY,
    'Booked costs without AI production, infrastructure and marketing',
  ),
  ai_cost: measured(
    'USD_MICROS',
    'COST_LINES',
    MONEY,
    'Settled cost of all AI calls, failed attempts included (BR-1207)',
  ),
  infra_invoices: measured(
    'USD_MICROS',
    'EXPENSES',
    MONEY,
    'Storage, delivery and other infrastructure invoices',
  ),
  marketing_spend: measured('USD_MICROS', 'EXPENSES', MONEY, 'Recorded marketing spend (UR-13)'),

  // ---- estimates ----
  ad_revenue: estimated(
    'USD_MICROS',
    'PROVIDER_REPORT',
    MONEY,
    'Earnings that the ad networks report and have not finalized. Never added to net_revenue',
  ),
  rewarded_ad_revenue: estimated(
    'USD_MICROS',
    'PROVIDER_REPORT',
    MONEY,
    'Part of ad_revenue that comes from rewarded ads',
  ),
  rewarded_ecpm: estimated(
    'USD_MICROS',
    'FORMULA',
    MONEY,
    'Reported earnings of rewarded ads / impressions x 1000',
  ),
  arpdau: estimated('USD_MICROS', 'FORMULA', MONEY, 'net_revenue / dau, as the average of the days'),
  tax_liability: estimated(
    'USD_MICROS',
    'FORMULA',
    MONEY,
    'Taxable amounts x the entered tax rates (BR-894). Not a tax return',
  ),
  delivery_cost: estimated('USD_MICROS', 'FORMULA', MONEY, 'Delivered data and minutes x the list price'),
  storage_cost: estimated('USD_MICROS', 'FORMULA', MONEY, 'Average stored data x the list price'),
  customer_acquisition_cost: estimated(
    'USD_MICROS',
    'FORMULA',
    MONEY,
    'marketing_spend / registrations attributed to marketing by the attribution model',
  ),
  gross_margin: estimated(
    'RATIO',
    'FORMULA',
    MONEY,
    '(net_revenue - AI cost - storage, delivery and other infrastructure) / net_revenue. Invoices where booked, else estimates',
  ),
  operating_profit: estimated(
    'USD_MICROS',
    'FORMULA',
    MONEY,
    'Gross margin amount - marketing_spend - operating_expenses',
  ),
} as const satisfies Record<string, MetricSpec>;

export type MetricKey = keyof typeof METRICS;
export const METRIC_KEYS = Object.keys(METRICS) as MetricKey[];
export const MetricKeySchema = z.enum(METRIC_KEYS as [MetricKey, ...MetricKey[]]);
export const metricSpec = (key: MetricKey): MetricSpec => METRICS[key];

// ---- filters and report frame ------------------------------------------------------------------

/** Filters of every report (BI-006). Without dates: the last 7 days, today included. At most 366 days. */
export const ANALYTICS_FILTER_SHAPE = {
  ...DATE_RANGE_SHAPE,
  /** Days of the report. DAU, MAU and retention always use UTC days (PRD 1.1). */
  timeZone: TimeZoneSchema.default('UTC'),
  platform: queryList(ClientPlatformSchema).optional(),
  countryCode: queryList(CountryCodeSchema).optional(),
  /** Audio language that was watched. */
  languageCode: queryList(LanguageCodeSchema).optional(),
  seriesId: IdSchema.optional(),
  includeTest: queryBoolean().default(false),
} as const;
export const AnalyticsFilterSchema = z.object(ANALYTICS_FILTER_SHAPE);
export type AnalyticsFilter = z.infer<typeof AnalyticsFilterSchema>;

export const AnalyticsGranularitySchema = z.enum(['DAY', 'WEEK', 'MONTH']);
export type AnalyticsGranularity = z.infer<typeof AnalyticsGranularitySchema>;

/** What a report covers. */
export const AnalyticsMetaSchema = z.object({
  from: IsoDateSchema,
  to: IsoDateSchema,
  timeZone: z.string(),
  includesTest: z.boolean(),
  generatedAt: IsoDateTimeSchema,
  /** Events up to this moment are counted. Older than 15 minutes = show "Data delayed". Null = no events yet. */
  dataUntil: IsoDateTimeSchema.nullable(),
  /** REAUTH_REQUIRED = the owner has to confirm the password to see money here. */
  money: z.enum(['SHOWN', 'NOT_PERMITTED', 'REAUTH_REQUIRED']),
});
export type AnalyticsMeta = z.infer<typeof AnalyticsMetaSchema>;

export const MetricStatusSchema = z.enum([
  'OK',
  /** Nothing was recorded yet. */
  'NO_DATA',
  /** A part of the period is missing, for example today or a late provider report. */
  'PARTIAL',
  /** The source is not connected (D-007). */
  'AWAITING_CONFIGURATION',
]);
export type MetricStatus = z.infer<typeof MetricStatusSchema>;

const METRIC_VALUE_SHAPE = {
  key: MetricKeySchema,
  unit: MetricUnitSchema,
  value: z.number().nullable(),
  /** The same number of days before the period. */
  previousValue: z.number().nullable(),
  source: MetricSourceSchema,
  status: MetricStatusSchema,
  /** Time of the newest data in it. */
  asOf: IsoDateTimeSchema.nullable(),
} as const;
export const MetricMeasuredSchema = z.object({ ...METRIC_VALUE_SHAPE, basis: z.literal('MEASURED') });
export type MetricMeasured = z.infer<typeof MetricMeasuredSchema>;
export const MetricEstimateSchema = z.object({
  ...METRIC_VALUE_SHAPE,
  basis: MetricBasisSchema.exclude(['MEASURED']),
  /** Formula and assumptions, shown next to the number. */
  method: z.string(),
});
export type MetricEstimate = z.infer<typeof MetricEstimateSchema>;

/** A USD estimate inside a report row. */
export const MetricUsdEstimateSchema = z.object({
  amountMicrosUsd: UsdMicrosSchema,
  basis: MetricBasisSchema.exclude(['MEASURED']),
  method: z.string(),
});
export type MetricUsdEstimate = z.infer<typeof MetricUsdEstimateSchema>;

// ---- executive dashboard (A01) -----------------------------------------------------------------

/** Cards the caller may see (METRICS[key].permission). Charts, funnel, alerts and top series have own routes. */
export const AnalyticsOverviewSchema = z.object({
  meta: AnalyticsMetaSchema,
  measured: z.array(MetricMeasuredSchema),
  estimated: z.array(MetricEstimateSchema),
  /** Platform budget of the current month. Null without `ai.budget.read`. A limit of 0 blocks paid generation. */
  aiBudget: z
    .object({
      spentMicrosUsd: UsdMicrosSchema,
      reservedMicrosUsd: UsdMicrosSchema,
      limitMicrosUsd: UsdMicrosSchema,
    })
    .nullable(),
});
export type AnalyticsOverview = z.infer<typeof AnalyticsOverviewSchema>;

/** Open problems that need a person. They close by themselves once the cause is gone. */
export const AnalyticsAlertSchema = z.object({
  id: z.string(),
  kind: z.enum([
    'AUDIT_CHAIN_BROKEN',
    'CHILD_SAFETY_REPORT',
    'WALLET_MISMATCH',
    'PROVIDER_CIRCUIT_OPEN',
    'PURCHASE_NOT_ACKNOWLEDGED',
    'PURCHASE_UNKNOWN_PRODUCT',
    'WEBHOOK_FAILURES',
    'DEAD_LETTERS',
    'AI_BUDGET_THRESHOLD',
    'MODERATION_SLA',
    'COPYRIGHT_DEADLINE',
    'SCHEDULE_FAILED',
    'RIGHTS_EXPIRING',
    'DATA_REQUEST_DUE',
    'ANALYTICS_DELAYED',
    'SETTLEMENT_OVERDUE',
    'SETTLEMENT_MISMATCH',
    'BANK_LINE_UNMATCHED',
    'CHARGEBACK_OPENED',
    'PAYMENT_PROVIDER_ERROR',
    'AD_PROVIDER_ERROR',
    'REWARD_ABUSE',
    'SUSPICIOUS_VIEWS',
  ]),
  severity: ModerationPrioritySchema,
  /** Number of affected things. */
  count: z.int().min(1),
  /** English, for example `2 Google purchases not acknowledged for 24 h`. */
  message: z.string(),
  since: IsoDateTimeSchema,
  /** Screen where it is solved. */
  path: InternalPathSchema,
});
export type AnalyticsAlert = z.infer<typeof AnalyticsAlertSchema>;
export const AnalyticsAlertListSchema = z.object({ items: z.array(AnalyticsAlertSchema) });

// ---- charts ------------------------------------------------------------------------------------

export const AnalyticsTimeseriesQuerySchema = z.object({
  ...ANALYTICS_FILTER_SHAPE,
  metrics: queryList(MetricKeySchema, 6),
  granularity: AnalyticsGranularitySchema.default('DAY'),
});

const SERIES_LINE_SHAPE = {
  key: MetricKeySchema,
  unit: MetricUnitSchema,
  status: MetricStatusSchema,
  points: z.array(
    z.object({
      /** First day of the interval. */
      date: IsoDateSchema,
      value: z.number().nullable(),
      /** The interval is not over or its data is incomplete. Shown hatched. */
      isPartial: z.boolean(),
    }),
  ),
} as const;
export const AnalyticsTimeseriesSchema = z.object({
  meta: AnalyticsMetaSchema,
  measured: z.array(z.object(SERIES_LINE_SHAPE)),
  estimated: z.array(z.object({ ...SERIES_LINE_SHAPE, method: z.string() })),
});
export type AnalyticsTimeseries = z.infer<typeof AnalyticsTimeseriesSchema>;

export const AnalyticsDimensionSchema = z.enum([
  'PLATFORM',
  'COUNTRY',
  'INTERFACE_LANGUAGE',
  'CONTENT_LANGUAGE',
  'SERIES',
  'EPISODE',
  /** Guests and registered people. */
  'ACTOR_TYPE',
]);
export type AnalyticsDimension = z.infer<typeof AnalyticsDimensionSchema>;

export const AnalyticsBreakdownQuerySchema = z.object({
  ...ANALYTICS_FILTER_SHAPE,
  metric: MetricKeySchema,
  dimension: AnalyticsDimensionSchema,
  limit: queryInt(1, 250).default(50),
});

/** One metric split by one dimension, largest first. */
export const AnalyticsBreakdownSchema = z.object({
  meta: AnalyticsMetaSchema,
  metric: z.discriminatedUnion('basis', [
    MetricMeasuredSchema,
    MetricEstimateSchema.extend({ basis: z.literal('ESTIMATED') }),
    MetricEstimateSchema.extend({ basis: z.literal('PROJECTED') }),
  ]),
  dimension: AnalyticsDimensionSchema,
  rows: z.array(
    z.object({
      /** Country code, language code, platform or id. `OTHER` holds the rest after `limit`. */
      key: z.string(),
      label: z.string(),
      value: z.number(),
      /** Part of the total. Null for ratios. */
      share: z.number().nullable(),
    }),
  ),
});
export type AnalyticsBreakdown = z.infer<typeof AnalyticsBreakdownSchema>;

export const AnalyticsRetentionQuerySchema = z.object({
  ...ANALYTICS_FILTER_SHAPE,
  granularity: AnalyticsGranularitySchema.default('WEEK'),
});

/** Cohorts by first session. */
export const AnalyticsRetentionSchema = z.object({
  meta: AnalyticsMetaSchema,
  cohorts: z.array(
    z.object({
      start: IsoDateSchema,
      size: z.int().min(0),
      /** Null = that day is still in the future. */
      days: z.array(z.object({ day: z.int().min(1), ratio: z.number().nullable() })),
    }),
  ),
});
export type AnalyticsRetention = z.infer<typeof AnalyticsRetentionSchema>;

/** UNLOCK: locked view, offer tap, unlock. GUEST_SIGN_UP: first play, tenth episode, locked view, sign-up (A03). */
export const AnalyticsFunnelKeySchema = z.enum(['UNLOCK', 'GUEST_SIGN_UP']);
export const AnalyticsFunnelParamsSchema = z.object({ funnelKey: AnalyticsFunnelKeySchema });
export const AnalyticsFunnelSchema = z.object({
  meta: AnalyticsMetaSchema,
  steps: z.array(
    z.object({
      key: z.string(),
      label: z.string(),
      /** Distinct people and guests. */
      actors: z.int().min(0),
      /** Part of the first step. */
      ratio: z.number().nullable(),
      /** Split of the step, for example COINS, REWARDED_AD and PREMIUM. */
      parts: z.array(z.object({ key: z.string(), actors: z.int().min(0) })),
    }),
  ),
});
export type AnalyticsFunnel = z.infer<typeof AnalyticsFunnelSchema>;

/** CAMPAIGN is the `utm_campaign` of the first link: one clip or one post. */
export const ViewerFunnelGroupSchema = z.enum(['DAY', 'SERIES', 'SOURCE', 'CAMPAIGN']);
export type ViewerFunnelGroup = z.infer<typeof ViewerFunnelGroupSchema>;

/**
 * Where a person came from first, in lower case: the `utm_source` of the link, else the host of the page before, else
 * `direct`. `unknown` = no consent to tie the link to this person, or the visit is older than the measuring.
 */
const viewerSource = text(1, 255).toLowerCase();

export const AnalyticsViewerFunnelQuerySchema = z.object({
  ...DATE_RANGE_SHAPE,
  timeZone: TimeZoneSchema.default('UTC'),
  groupBy: ViewerFunnelGroupSchema.default('DAY'),
  /** Only people who came to this title; the steps up to `opened` then count this title alone. */
  seriesId: IdSchema.optional(),
  source: viewerSource.optional(),
  includeTest: queryBoolean().default(false),
});
export type AnalyticsViewerFunnelQuery = z.infer<typeof AnalyticsViewerFunnelQuerySchema>;

const people = z.int().min(0);
/** Distinct people in every field. The steps are measured on their own, so a later one can be larger than an earlier one. */
const VIEWER_FUNNEL_COUNTS = {
  /**
   * New people, counted on the day of the first visit. An account and the guest visits before it are one person, and so
   * is an account that existed already and signs in from a new browser: that is nobody new.
   */
  visitors: people,
  startedFirst: people,
  finishedFirst: people,
  reachedLocked: people,
  /** By ad, coins or plan. Somebody who used two of them is one person here and counts in both parts. */
  opened: people,
  openedByAd: people,
  openedByCoins: people,
  /** Watched a closed episode with a plan. A plan opens everything at once, so there is no unlock to count. */
  openedByPlan: people,
  signedUp: people,
  /**
   * An order was made, or a payment outside of our own checkout. Null without `finance.report.read`, as `paid`. Both are
   * numbers of people and no amounts, so the owner does not have to confirm the password for them.
   */
  startedPayment: people.nullable(),
  paid: people.nullable(),
} as const;
export const ViewerFunnelCountsSchema = z.object(VIEWER_FUNNEL_COUNTS);
export type ViewerFunnelCounts = z.infer<typeof ViewerFunnelCountsSchema>;

/**
 * From the first visit to a payment, for the people who came for the first time in the period; what they did later counts
 * too, so the numbers of the last days still grow. Staff never count. Test accounts and test rows count only with
 * `includeTest`.
 */
export const AnalyticsViewerFunnelSchema = z.object({
  meta: AnalyticsMetaSchema,
  groupBy: ViewerFunnelGroupSchema,
  /** Everybody once. With groupBy SERIES the rows can add up to more: one person may have come to several titles. */
  total: ViewerFunnelCountsSchema,
  /** Days newest first, everything else largest first. At most 100 rows. */
  rows: z.array(
    z.object({
      /** The day, the id of the title, the source or the campaign. Null = no title or no campaign. */
      key: z.string().nullable(),
      /** Name of the title; null for the other groups. */
      label: z.string().nullable(),
      ...VIEWER_FUNNEL_COUNTS,
    }),
  ),
  /**
   * Visits whose link may not be tied to a person: no consent to statistics (UR-08). They are visits and not more people:
   * the new people among them are in `visitors` already, with the source `unknown`.
   */
  unlinkedVisits: z.int().min(0),
});
export type AnalyticsViewerFunnel = z.infer<typeof AnalyticsViewerFunnelSchema>;

// ---- content (A05, A30, studio) ----------------------------------------------------------------

/**
 * Revenue of a title by BR-315. Coins are measured; plan and ad revenue are allocations, so they stay apart. Null
 * as `meta.money` explains, or in a list without meta when the caller may not see money.
 */
export const AnalyticsTitleRevenueSchema = z.object({
  coinMicrosUsd: UsdMicrosSchema,
  premium: MetricUsdEstimateSchema.nullable(),
  ads: MetricUsdEstimateSchema.nullable(),
});
export type AnalyticsTitleRevenue = z.infer<typeof AnalyticsTitleRevenueSchema>;

/** Valid views by the way the viewer got access. The five numbers add up to `validViews`. */
export const AnalyticsViewsByAccessSchema = z.object({
  free: z.int().min(0),
  rewardedAd: z.int().min(0),
  coins: z.int().min(0),
  plan: z.int().min(0),
  /** Staff, promotion and other grants. */
  granted: z.int().min(0),
});
export type AnalyticsViewsByAccess = z.infer<typeof AnalyticsViewsByAccessSchema>;

const PERFORMANCE_SHAPE = {
  starts: z.int().min(0),
  /** BR-765. Popularity and rankings use this number, not `starts`. */
  validViews: z.int().min(0),
  viewsByAccess: AnalyticsViewsByAccessSchema,
  suspiciousViews: z.int().min(0),
  /** People and guests with a valid view: the same definition as the metric `unique_viewers`. */
  viewers: z.int().min(0),
  watchSeconds: z.int().min(0),
  averageWatchSeconds: z.number().nullable(),
  completionRatio: z.number().nullable(),
  /** Null when a filter is set that one of its parts cannot apply. */
  unlocks: z.int().min(0).nullable(),
  /**
   * Parts of `unlocks`. Unlock rows know no audio language, and coin unlocks no platform or country either: with such a
   * filter the part is null instead of a number for everyone.
   */
  rewardedUnlocks: z.int().min(0).nullable(),
  coinUnlocks: z.int().min(0).nullable(),
  /** Null with no locked views, or when `unlocks` is null. */
  unlockConversion: z.number().nullable(),
  revenue: AnalyticsTitleRevenueSchema.nullable(),
} as const;

export const AnalyticsSeriesListQuerySchema = pageQuery({
  ...ANALYTICS_FILTER_SHAPE,
  contentType: ContentTypeSchema.optional(),
  sort: sortBy(
    ['validViews', 'starts', 'watchSeconds', 'completionRatio', 'unlocks', 'coinRevenue'],
    '-validViews',
  ),
});
export const AnalyticsSeriesRowSchema = z.object({
  seriesId: IdSchema,
  contentType: ContentTypeSchema,
  title: z.string(),
  ...PERFORMANCE_SHAPE,
});
export type AnalyticsSeriesRow = z.infer<typeof AnalyticsSeriesRowSchema>;
export const AnalyticsSeriesPageSchema = pageOf(AnalyticsSeriesRowSchema);

export const AnalyticsSeriesReportSchema = z.object({
  meta: AnalyticsMetaSchema,
  series: AnalyticsSeriesRowSchema,
  /** `unlocks` is null as in PERFORMANCE_SHAPE. */
  daily: z.array(
    z.object({ date: IsoDateSchema, starts: z.int(), watchSeconds: z.int(), unlocks: z.int().nullable() }),
  ),
  episodes: z.array(z.object({ episode: AdminEpisodeRefSchema, ...PERFORMANCE_SHAPE })),
  countries: z.array(z.object({ countryCode: CountryCodeSchema, validViews: z.int().min(0) })),
  platforms: z.array(z.object({ platform: ClientPlatformSchema, validViews: z.int().min(0) })),
  /** By the audio language that was watched. */
  languages: z.array(
    z.object({
      languageCode: LanguageCodeSchema,
      starts: z.int().min(0),
      watchSeconds: z.int().min(0),
      completionRatio: z.number().nullable(),
    }),
  ),
});
export type AnalyticsSeriesReport = z.infer<typeof AnalyticsSeriesReportSchema>;

export const AnalyticsEpisodeReportSchema = z.object({
  meta: AnalyticsMetaSchema,
  episode: AdminEpisodeRefSchema,
  ...PERFORMANCE_SHAPE,
  /** 20 steps of 5 %: part of the valid views that reached the start of the step. */
  dropOff: z.array(z.object({ atPercent: z.int().min(0).max(95), ratio: z.number() })).max(20),
  /** Start of the step with the steepest fall after the first one. Null with fewer than 50 valid views. */
  dropOffPercent: z.int().min(5).max(95).nullable(),
});
export type AnalyticsEpisodeReport = z.infer<typeof AnalyticsEpisodeReportSchema>;

// ---- production (A14, A30, BI-005) -------------------------------------------------------------

export const AnalyticsProductionQuerySchema = z.object({
  ...DATE_RANGE_SHAPE,
  timeZone: TimeZoneSchema.default('UTC'),
  groupBy: z
    .enum(['PROVIDER', 'MODEL', 'TASK', 'PROJECT', 'SERIES', 'EPISODE', 'SCENE', 'LANGUAGE'])
    .default('MODEL'),
  taskType: AiTaskTypeSchema.optional(),
  projectId: IdSchema.optional(),
  episodeId: IdSchema.optional(),
  includeTest: queryBoolean().default(false),
});
export const AnalyticsProductionReportSchema = z.object({
  meta: AnalyticsMetaSchema,
  rows: z.array(
    z.object({
      key: z.string(),
      label: z.string(),
      jobs: z.int().min(0),
      failedJobs: z.int().min(0),
      failureRatio: z.number().nullable(),
      medianSeconds: z.number().nullable(),
      /** Settled cost lines, failed attempts included. */
      costMicrosUsd: UsdMicrosSchema,
      costPerOutputSecondMicrosUsd: UsdMicrosSchema.nullable(),
      /** BR-1208. Only for published episodes. */
      costPerFinishedMinuteMicrosUsd: UsdMicrosSchema.nullable(),
      /** Mean of human ratings from 1 to 5. */
      averageRating: z.number().nullable(),
      ratingCount: z.int().min(0),
    }),
  ),
});
export type AnalyticsProductionReport = z.infer<typeof AnalyticsProductionReportSchema>;

// ---- reports of single screens -----------------------------------------------------------------

/** A03. */
export const AnalyticsGuestReportSchema = z.object({
  meta: AnalyticsMetaSchema,
  activeSessions: z.int().min(0),
  newToday: z.int().min(0),
  /** Within 30 days (PRD 1.1). */
  conversionRatio: z.number().nullable(),
  /** Accepted merges / offered merges. */
  mergeRatio: z.number().nullable(),
  medianEpisodesBeforeSignUp: z.number().nullable(),
});
export type AnalyticsGuestReport = z.infer<typeof AnalyticsGuestReportSchema>;

/** A16, A17, A30. */
export const AnalyticsTrustReportSchema = z.object({
  meta: AnalyticsMetaSchema,
  queue: z.array(
    z.object({ priority: ModerationPrioritySchema, open: z.int().min(0), overdue: z.int().min(0) }),
  ),
  decidedCases: z.int().min(0),
  /** Cases decided within their deadline (BR-1310). */
  slaRatio: z.number().nullable(),
  medianHoursToDecision: z.number().nullable(),
  reports: z.array(z.object({ category: ReportCategorySchema, count: z.int().min(0) })),
  actions: z.array(z.object({ action: ModerationActionTypeSchema, count: z.int().min(0) })),
  appeals: z.object({ received: z.int().min(0), overturned: z.int().min(0) }),
  copyright: z.object({
    received: z.int().min(0),
    actioned: z.int().min(0),
    medianHoursToAction: z.number().nullable(),
  }),
});
export type AnalyticsTrustReport = z.infer<typeof AnalyticsTrustReportSchema>;

/** A19. */
export const AnalyticsRewardsReportSchema = z.object({
  meta: AnalyticsMetaSchema,
  sources: z.array(
    z.object({
      source: RewardSourceSchema,
      claims: z.int().min(0),
      coins: CoinsSchema,
      held: z.int().min(0),
      rejected: z.int().min(0),
    }),
  ),
  /** People who reached the daily earn cap, summed over the days (BR-460). */
  earnCapHits: z.int().min(0),
  daily: z.array(z.object({ date: IsoDateSchema, claims: z.int().min(0), coins: CoinsSchema })),
});
export type AnalyticsRewardsReport = z.infer<typeof AnalyticsRewardsReportSchema>;

/** "Rewarded Unlock Analytics" of brief 6. Counts come from rewarded_unlocks and ad_sessions, never from the client. */
export const AnalyticsRewardedUnlockReportSchema = z.object({
  meta: AnalyticsMetaSchema,
  requests: z.int().min(0),
  impressions: z.int().min(0),
  /** Completions that the network proved. */
  verified: z.int().min(0),
  unlocked: z.int().min(0),
  failures: z.array(z.object({ code: RewardFailureCodeSchema, count: z.int().min(0) })),
  /** Refused for risk, a wrong user, a duplicate or a late event. */
  suspicious: z.int().min(0),
  reversed: z.int().min(0),
  /** People who used every unlock of a day, summed over the days. */
  reachedDailyLimit: z.int().min(0),
  users: z.int().min(0),
  averagePerUser: z.number().nullable(),
  averagePerDay: z.number().nullable(),
  daily: z.array(
    z.object({
      /** Reward day in the reset time zone. */
      date: IsoDateSchema,
      unlocked: z.int().min(0),
      users: z.int().min(0),
      reachedLimit: z.int().min(0),
    }),
  ),
  countries: z.array(z.object({ countryCode: CountryCodeSchema, unlocked: z.int().min(0) })),
  platforms: z.array(z.object({ platform: ClientPlatformSchema, unlocked: z.int().min(0) })),
  scopes: z.array(z.object({ scope: UnlockScopeSchema, unlocked: z.int().min(0) })),
  titles: z
    .array(
      z.object({
        seriesId: IdSchema,
        title: z.string(),
        contentType: ContentTypeSchema,
        unlocked: z.int().min(0),
      }),
    )
    .max(100),
  episodes: z.array(z.object({ episode: AdminEpisodeRefSchema, unlocked: z.int().min(0) })).max(100),
  /** Revenue of rewarded ads. Null as `meta.money` explains. */
  revenue: z
    .object({
      status: MetricStatusSchema,
      /** Finalized by the networks, for the finalized days only. */
      confirmedMicrosUsd: UsdMicrosSchema.nullable(),
      /** Reported for the days that are not finalized. */
      estimated: MetricUsdEstimateSchema.nullable(),
      /** First report against the final value of the finalized days: how good the estimates are. */
      finalizedDaysFirstReportedMicrosUsd: UsdMicrosSchema.nullable(),
      ecpm: MetricUsdEstimateSchema.nullable(),
    })
    .nullable(),
});
export type AnalyticsRewardedUnlockReport = z.infer<typeof AnalyticsRewardedUnlockReportSchema>;

/** A20. Counters are measured. Earnings are estimates until the network finalized them. */
export const AnalyticsAdsReportSchema = z.object({
  meta: AnalyticsMetaSchema,
  measured: z.object({
    requests: z.int().min(0),
    impressions: z.int().min(0),
    fillRatio: z.number().nullable(),
    completions: z.int().min(0),
    verifiedRewards: z.int().min(0),
    creditedRewards: z.int().min(0),
    rejections: z.array(z.object({ reason: z.string(), count: z.int().min(0) })),
  }),
  /** What the networks reported: the owner's money. Null as `meta.money` explains. */
  earnings: z
    .object({
      status: MetricStatusSchema,
      asOf: IsoDateTimeSchema.nullable(),
      networks: z.array(
        z.object({
          network: AdNetworkSchema,
          platform: ClientPlatformSchema,
          confirmedMicrosUsd: UsdMicrosSchema.nullable(),
          estimate: MetricUsdEstimateSchema.nullable(),
        }),
      ),
    })
    .nullable(),
});
export type AnalyticsAdsReport = z.infer<typeof AnalyticsAdsReportSchema>;

/** A21. */
export const AnalyticsSubscriptionsReportSchema = z.object({
  meta: AnalyticsMetaSchema,
  states: z.array(z.object({ state: EntitlementStateSchema, count: z.int().min(0) })),
  started: z.int().min(0),
  trialsStarted: z.int().min(0),
  trialsConverted: z.int().min(0),
  ended: z.int().min(0),
  /** Ended / active at the start of the period. */
  churnRatio: z.number().nullable(),
  /** Payments that succeeded during the grace or hold period. */
  recovered: z.int().min(0),
  monthlyRecurringRevenue: MetricUsdEstimateSchema.nullable(),
});
export type AnalyticsSubscriptionsReport = z.infer<typeof AnalyticsSubscriptionsReportSchema>;

// ---- drill-down to events (BI-006) -------------------------------------------------------------

/** Ledger and payment sources have their own lists in the finance domain. */
export const AnalyticsEventListQuerySchema = pageQuery(
  {
    ...ANALYTICS_FILTER_SHAPE,
    eventName: queryList(z.enum(EVENT_NAMES as [EventName, ...EventName[]]), 10).optional(),
    episodeId: IdSchema.optional(),
  },
  { defaultLimit: 50 },
);
/** No user, guest, session or device id: people cannot be followed here. */
export const AnalyticsEventSchema = z.object({
  id: IdSchema,
  name: z.string(),
  version: z.int(),
  occurredAt: IsoDateTimeSchema,
  actorType: ActorTypeSchema,
  platform: ClientPlatformSchema.nullable(),
  appVersion: z.string().nullable(),
  countryCode: CountryCodeSchema.nullable(),
  languageCode: LanguageCodeSchema.nullable(),
  seriesId: IdSchema.nullable(),
  episodeId: IdSchema.nullable(),
  properties: z.record(z.string(), z.unknown()),
  isServerAuthored: z.boolean(),
  isTest: z.boolean(),
});
export type AnalyticsEvent = z.infer<typeof AnalyticsEventSchema>;
export const AnalyticsEventPageSchema = pageOf(AnalyticsEventSchema);
