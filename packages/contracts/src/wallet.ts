/**
 * Coin balance and ledger, unlocks, daily bonus, tasks, promo codes, referrals, rewarded ads.
 * Schemas for routes/wallet.routes.ts. Name prefixes: Wallet*, Ledger*, Unlock*, Reward*, Task*, Promo*, Referral*, Ad*. Conventions: README.md.
 *
 * Amounts come from the server only (BR-355): no request here carries a credit or a balance, and `expectedPrice` is only
 * compared. Held or refused rewards never tell why (BR-545).
 */
import { z } from 'zod';
import { EpisodeRefSchema, SeriesRefSchema } from './catalog';
import {
  CoinCurrencySchema,
  CoinDeltaSchema,
  CoinPriceSchema,
  CoinsSchema,
  IdSchema,
  InternalPathSchema,
  IsoDateSchema,
  IsoDateTimeSchema,
  LanguageCodeSchema,
  TimeZoneSchema,
  pageOf,
  pageQuery,
  text,
} from './common';
import {
  AdFormatSchema,
  AdNetworkSchema,
  AdPurposeSchema,
  AdSessionStatusSchema,
  CoinBucketSchema,
  CoinOperationTypeSchema,
  CoinSourceSchema,
  CoinTxnTypeSchema,
  NetworkModeSchema,
  ReferralStatusSchema,
  RewardFailureCodeSchema,
  RewardedUnlockStatusSchema,
  TaskCompletionStatusSchema,
  TaskRecurrenceSchema,
  UnlockScopeSchema,
  UnlockSourceSchema,
  WalletStatusSchema,
} from './generated/enums';
import { AccessRewardBlockSchema, AccessRewardQuotaSchema, PlaybackGrantSchema } from './playback';

// ---- wallet ------------------------------------------------------------------------------------

export const WalletSchema = z.object({
  /** FROZEN: "Your wallet is under review". Spending answers WALLET_FROZEN (BR-358). */
  status: WalletStatusSchema,
  /** Everything spendable now: the sum of the buckets below (BR-212). */
  balance: CoinsSchema,
  purchased: CoinsSchema,
  bonus: CoinsSchema,
  /** Sandbox coins of test accounts; 0 for everybody else (BR-801). */
  test: CoinsSchema,
  /** New coins repay this first (BR-710). */
  debt: CoinsSchema,
  /** The next bonus coins to expire (BR-320). */
  nextExpiry: z.object({ coins: CoinsSchema, expiresAt: IsoDateTimeSchema }).nullable(),
});
export type Wallet = z.infer<typeof WalletSchema>;

// ---- ledger ------------------------------------------------------------------------------------

/** Tabs of the history (V12). Purchase corrections such as refunds are in PURCHASED. Left out = all. */
export const LedgerFilterSchema = z.enum(['PURCHASED', 'EARNED', 'SPENT', 'EXPIRED']);
export type LedgerFilter = z.infer<typeof LedgerFilterSchema>;

export const LedgerQuerySchema = pageQuery({
  type: LedgerFilterSchema.optional(),
  locale: LanguageCodeSchema.optional(),
});
export type LedgerQuery = z.infer<typeof LedgerQuerySchema>;

/**
 * One visible row: the ledger rows of one operation that have the same type, added up (BR-312). A purchase that repays
 * debt therefore shows two rows.
 */
export const LedgerEntrySchema = z.object({
  id: IdSchema,
  /** Reference the person quotes to support. */
  operationId: IdSchema,
  operationType: CoinOperationTypeSchema,
  type: CoinTxnTypeSchema,
  source: CoinSourceSchema,
  amount: CoinDeltaSchema,
  balanceAfter: CoinsSchema,
  /** VYT = test coins. */
  currency: CoinCurrencySchema,
  /** "Paid with 30 bonus + 30 purchased coins". */
  parts: z.array(z.object({ bucket: CoinBucketSchema, amount: CoinDeltaSchema })),
  /** Change of the coin debt in the same operation; 0 in most rows. */
  debtChange: CoinDeltaSchema,
  /** Expiry of the bonus coins this row credited. */
  expiresAt: IsoDateTimeSchema.nullable(),
  episode: z.object({ series: SeriesRefSchema, episodeId: IdSchema, number: z.int().min(1) }).nullable(),
  /** Set for purchases and their refunds: details in monetization.getPayment. */
  paymentId: IdSchema.nullable(),
  createdAt: IsoDateTimeSchema,
});
export type LedgerEntry = z.infer<typeof LedgerEntrySchema>;

export const LedgerPageSchema = pageOf(LedgerEntrySchema);
export type LedgerPage = z.infer<typeof LedgerPageSchema>;

// ---- unlocks -----------------------------------------------------------------------------------

export const UnlockRequestSchema = z.strictObject({
  /** The price on the button. A different current price answers PRICE_CHANGED without a debit (BR-211). */
  expectedPrice: CoinPriceSchema,
  networkMode: NetworkModeSchema.default('UNKNOWN'),
});
export type UnlockRequest = z.infer<typeof UnlockRequestSchema>;

/** A repeat with the same key returns the same outcome with a fresh playback grant (BR-354). */
export const UnlockResultSchema = z.object({
  /** ALREADY_ENTITLED: a grant existed, nothing was charged (BR-205). */
  status: z.enum(['UNLOCKED', 'ALREADY_ENTITLED']),
  debited: CoinsSchema,
  wallet: WalletSchema,
  /** Null when playback cannot start now although the unlock is done, for example at the stream limit. */
  playback: PlaybackGrantSchema.nullable(),
});
export type UnlockResult = z.infer<typeof UnlockResultSchema>;

/** Series with at least one unlocked episode, last unlocked first (V19 "Unlocked"). */
export const UnlockSeriesPageSchema = pageOf(
  z.object({ series: SeriesRefSchema, episodeCount: z.int().min(1), lastUnlockedAt: IsoDateTimeSchema }),
);
export type UnlockSeriesPage = z.infer<typeof UnlockSeriesPageSchema>;

export const UnlockedEpisodeSchema = z.object({
  episode: EpisodeRefSchema,
  source: z.enum([...UnlockSourceSchema.options, 'REWARDED_AD']),
  coinsSpent: CoinsSchema,
  unlockedAt: IsoDateTimeSchema,
  /** Null = permanent. Only unlocks by a rewarded ad end; ended ones are not listed. */
  accessUntil: IsoDateTimeSchema.nullable(),
});
export type UnlockedEpisode = z.infer<typeof UnlockedEpisodeSchema>;

export const UnlockedEpisodePageSchema = pageOf(UnlockedEpisodeSchema);
export type UnlockedEpisodePage = z.infer<typeof UnlockedEpisodePageSchema>;

// ---- rewarded ads: state shared with the rewards page ------------------------------------------

/**
 * One attempt to unlock content with one rewarded ad (BR-214..219). Content opens only at UNLOCKED, which the server sets
 * after the ad provider proved the view; the client never unlocks anything. A finished attempt can be tried again.
 */
export const AdUnlockSchema = z.object({
  id: IdSchema,
  status: RewardedUnlockStatusSchema,
  scope: UnlockScopeSchema,
  /** Null for a bundle. */
  series: SeriesRefSchema.nullable(),
  /** The episode to play next. */
  episodeId: IdSchema.nullable(),
  /** Null while it runs, after success, and when the reason is not disclosed (BR-545). */
  failureCode: RewardFailureCodeSchema.extract([
    'AD_NOT_AVAILABLE',
    'AD_ERROR',
    'AD_DISMISSED',
    'VERIFICATION_TIMEOUT',
    'LIMIT_REACHED',
    'ALREADY_ENTITLED',
    'CONTENT_UNAVAILABLE',
  ]).nullable(),
  quota: AccessRewardQuotaSchema,
  unlockedAt: IsoDateTimeSchema.nullable(),
  /** End of the access; null on an UNLOCKED attempt = permanent. */
  accessUntil: IsoDateTimeSchema.nullable(),
});
export type AdUnlock = z.infer<typeof AdUnlockSchema>;

/**
 * NOT_OFFERED                  switched off, region, platform, ad-free plan or no verified ad provider: hide the option
 * ALREADY_ENTITLED             the person can watch already
 * AD_CAP_HOURLY, AD_CAP_DAILY, EARN_CAP_REACHED   ads for coins only (BR-510, BR-460)
 * the others                   see AccessRewardBlockSchema
 */
export const AdIneligibleReasonSchema = z.enum([
  'NOT_OFFERED',
  'ALREADY_ENTITLED',
  'AD_CAP_HOURLY',
  'AD_CAP_DAILY',
  'EARN_CAP_REACHED',
  ...AccessRewardBlockSchema.options,
]);
export type AdIneligibleReason = z.infer<typeof AdIneligibleReasonSchema>;

export const AdEligibilitySchema = z.object({
  isEligible: z.boolean(),
  reason: AdIneligibleReasonSchema.nullable(),
  /** "Come back in 12 min". */
  retryAt: IsoDateTimeSchema.nullable(),
  /** "+10 coins"; 0 for an unlock, which never credits coins. */
  rewardCoins: CoinsSchema,
  /** Unlocks, and coin ads when they are offered, share this allowance (BR-517). */
  quota: AccessRewardQuotaSchema,
});
export type AdEligibility = z.infer<typeof AdEligibilitySchema>;

// ---- rewards page ------------------------------------------------------------------------------

/** The 7-day check-in (BR-451..457). */
export const RewardDailySchema = z.object({
  days: z
    .array(
      z.object({
        day: z.int().min(1).max(7),
        coins: CoinsSchema,
        state: z.enum(['CLAIMED', 'TODAY', 'UPCOMING']),
      }),
    )
    .length(7),
  /** Days in a row so far; 0 = the next claim starts a new cycle. */
  streakDay: z.int().min(0).max(7),
  canClaim: z.boolean(),
  /** "Next bonus in 3 h 20 min" (BR-454); null when it can be claimed, and for guests. */
  opensAt: IsoDateTimeSchema.nullable(),
});
export type RewardDaily = z.infer<typeof RewardDailySchema>;

/**
 * LAPSED tasks are not listed. `path` is where the person can do the task; null = nowhere in particular.
 * Progress counts server events only (BR-462).
 */
export const TaskItemSchema = z.object({
  id: IdSchema,
  title: z.string(),
  description: z.string().nullable(),
  recurrence: TaskRecurrenceSchema,
  rewardCoins: CoinsSchema,
  progress: z.int().min(0),
  target: z.int().min(1),
  status: TaskCompletionStatusSchema,
  /** End of the claim window (BR-463); null = open while the task exists. */
  resetsAt: IsoDateTimeSchema.nullable(),
  path: InternalPathSchema.nullable(),
});
export type TaskItem = z.infer<typeof TaskItemSchema>;

export const TaskListSchema = z.object({ items: z.array(TaskItemSchema) });
export type TaskList = z.infer<typeof TaskListSchema>;

export const TaskListQuerySchema = z.object({
  recurrence: TaskRecurrenceSchema.optional(),
  locale: LanguageCodeSchema.optional(),
});
export type TaskListQuery = z.infer<typeof TaskListQuerySchema>;

/**
 * `tasks.condition_params`: narrows a condition. `seriesId` for PLAYBACK_COMPLETE_COUNT, WATCH_SECONDS and FOLLOW_SERIES;
 * `genreId` for PLAYBACK_COMPLETE_COUNT, WATCH_SECONDS and DISTINCT_SERIES_STARTED. The other conditions take none. There
 * is no purchase, app review, install or tracking condition (BR-465).
 */
export const TaskConditionParamsSchema = z.strictObject({
  seriesId: IdSchema.optional(),
  genreId: IdSchema.optional(),
});
export type TaskConditionParams = z.infer<typeof TaskConditionParamsSchema>;

/** Guests get a preview with the configured amounts and no claims (BR-757). */
export const RewardSummarySchema = z.object({
  requiresAccount: z.boolean(),
  /** Calendar date in the reward time zone (BR-452); null before the first claim. */
  rewardDay: IsoDateSchema.nullable(),
  rewardTimeZone: TimeZoneSchema.nullable(),
  earnedToday: CoinsSchema,
  /** Daily bonus, tasks and ads together (BR-460). */
  dailyEarnCap: CoinsSchema,
  bonusExpiryDays: z.int().min(1),
  daily: RewardDailySchema,
  /** Ads for coins. NOT_OFFERED unless the owner switched them on (BR-517). Null for guests. */
  ads: AdEligibilitySchema.nullable(),
  /** Up to three; all of them in wallet.listTasks. */
  tasks: z.array(TaskItemSchema).max(3),
  /** Dot on the Rewards tab (RWD-004). */
  claimableCount: z.int().min(0),
  /** "Your reward is being checked. This can take up to 7 days." */
  hasHeldRewards: z.boolean(),
  isReferralOpen: z.boolean(),
});
export type RewardSummary = z.infer<typeof RewardSummarySchema>;

export const RewardDailyClaimRequestSchema = z.strictObject({
  /** Becomes the reward time zone on the first claim, ignored later (BR-452). */
  timeZone: TimeZoneSchema.optional(),
});
export type RewardDailyClaimRequest = z.infer<typeof RewardDailyClaimRequestSchema>;

export const RewardClaimResultSchema = z.object({
  /** HELD = in review; the coins arrive later or not at all. */
  status: z.enum(['CREDITED', 'HELD']),
  coins: CoinsSchema,
  expiresAt: IsoDateTimeSchema.nullable(),
  wallet: WalletSchema,
});
export type RewardClaimResult = z.infer<typeof RewardClaimResultSchema>;

export const RewardDailyClaimResultSchema = RewardClaimResultSchema.extend({ daily: RewardDailySchema });
export type RewardDailyClaimResult = z.infer<typeof RewardDailyClaimResultSchema>;

// ---- promo codes -------------------------------------------------------------------------------

/** Compared without case (BR-221). */
export const PromoRedeemRequestSchema = z.strictObject({ code: text(1, 64) });
export type PromoRedeemRequest = z.infer<typeof PromoRedeemRequestSchema>;

/** What the code gave (BR-220). Free windows need no code. */
export const PromoRedeemResultSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('CODE_COINS'),
    coins: CoinsSchema,
    expiresAt: IsoDateTimeSchema.nullable(),
    wallet: WalletSchema,
  }),
  z.object({
    type: z.literal('CODE_UNLOCK'),
    unlocks: z.array(z.object({ series: SeriesRefSchema, episodeCount: z.int().min(1) })),
  }),
  z.object({ type: z.literal('CODE_PREMIUM'), days: z.int().min(1), premiumUntil: IsoDateTimeSchema }),
]);
export type PromoRedeemResult = z.infer<typeof PromoRedeemResultSchema>;

// ---- referrals (flag `referrals`) --------------------------------------------------------------

/** 8 base32 characters (BR-478), typed without regard to case. */
export const ReferralCodeSchema = z
  .string()
  .trim()
  .max(16)
  .regex(/^[A-Za-z2-7]{8}$/);

/** Friends are only counted: nothing about who they are or why one did not qualify. */
export const ReferralOverviewSchema = z.object({
  code: z.string(),
  /** Page to share: registration with the code filled in. */
  sharePath: InternalPathSchema,
  referrerCoins: CoinsSchema,
  refereeCoins: CoinsSchema,
  pendingCount: z.int().min(0),
  creditedCount: z.int().min(0),
  earnedCoins: CoinsSchema,
  /** Rewards left this month (UTC) and for the account (BR-472). */
  remainingThisMonth: z.int().min(0),
  remainingLifetime: z.int().min(0),
  /** The person's own referral. `canApply` is true for 7 days after registration and only once (BR-470, BR-475). */
  applied: z.object({
    canApply: z.boolean(),
    applyUntil: IsoDateTimeSchema.nullable(),
    status: ReferralStatusSchema.nullable(),
  }),
});
export type ReferralOverview = z.infer<typeof ReferralOverviewSchema>;

export const ReferralApplyRequestSchema = z.strictObject({ code: ReferralCodeSchema });
export type ReferralApplyRequest = z.infer<typeof ReferralApplyRequestSchema>;

/** Nothing is credited yet: coins come when the conditions of BR-470 hold. */
export const ReferralApplyResultSchema = z.object({
  status: ReferralStatusSchema,
  refereeCoins: CoinsSchema,
  episodesRequired: z.int().min(0),
  completeBy: IsoDateTimeSchema,
});
export type ReferralApplyResult = z.infer<typeof ReferralApplyResultSchema>;

// ---- advertising -------------------------------------------------------------------------------

export const AdPlacementSchema = z.object({
  key: z.string(),
  format: AdFormatSchema,
  network: AdNetworkSchema,
  adUnitId: z.string(),
  /** Test units never credit real coins and never count as revenue. */
  isTestUnit: z.boolean(),
});
export type AdPlacement = z.infer<typeof AdPlacementSchema>;

/**
 * What the client may show on this platform to this person. `placements` is empty for Premium (BR-532) and while no ad
 * network is configured. Where a consent form applies the placements come too: the app shows the form of the network
 * first and sends its answer with the ad session (`adConsent`). Nothing is ever shown inside an episode (BR-530).
 */
export const AdConfigSchema = z.object({
  status: z.enum(['ACTIVE', 'OFF', 'AWAITING_CONFIGURATION']),
  /** Minors, and people who refused personalization (BR-533, BR-1404). */
  nonPersonalizedOnly: z.boolean(),
  placements: z.array(AdPlacementSchema),
  /** Frequency rules between episodes (BR-531, BR-533). Null = no interstitials. */
  interstitial: z
    .object({
      minCompletedEpisodes: z.int().min(0),
      everyNBoundaries: z.int().min(1),
      minGapSeconds: z.int().min(0),
      notBeforeSecondsAfterInstall: z.int().min(0),
    })
    .nullable(),
});
export type AdConfig = z.infer<typeof AdConfigSchema>;

export const AdEligibilityQuerySchema = z.discriminatedUnion('purpose', [
  z.object({ purpose: z.literal('COINS') }),
  z.object({ purpose: z.literal('CONTENT_UNLOCK'), episodeId: IdSchema, bundleId: IdSchema.optional() }),
]);
export type AdEligibilityQuery = z.infer<typeof AdEligibilityQuerySchema>;

/**
 * The answer of the consent form of the ad network that the app showed just before this request (BR-1404, NFR-PRIV-02).
 * PERSONALIZED: consent given; NON_PERSONALIZED: personal ads refused, the ad is still served, non-personalised. Required
 * where a consent form applies (`AccessOffer.consentRequired`): without it the server refuses the session there
 * (AD_NOT_ELIGIBLE). Where it applies the server keeps the answer as a PERSONALIZED_ADS consent record.
 */
export const AdSessionConsentSchema = z.enum(['PERSONALIZED', 'NON_PERSONALIZED']);
export type AdSessionConsent = z.infer<typeof AdSessionConsentSchema>;

export const AdSessionRequestSchema = z.discriminatedUnion('purpose', [
  z.strictObject({ purpose: z.literal('COINS'), adConsent: AdSessionConsentSchema.optional() }),
  /**
   * The locked episode, or the episode of a film. The server decides how much the ad opens (the title's setting); a bundle
   * that contains the title is the only choice the client has.
   */
  z.strictObject({
    purpose: z.literal('CONTENT_UNLOCK'),
    episodeId: IdSchema,
    bundleId: IdSchema.optional(),
    adConsent: AdSessionConsentSchema.optional(),
  }),
]);
export type AdSessionRequest = z.infer<typeof AdSessionRequestSchema>;

/**
 * One rewarded ad (BR-502). For coins only `status` CREDITED means a reward, for content only `unlock.status` UNLOCKED; a
 * "reward earned" callback in the app means nothing (BR-506). HELD = "Your reward is being checked".
 */
export const AdSessionSchema = z.object({
  id: IdSchema,
  purpose: AdPurposeSchema,
  status: AdSessionStatusSchema,
  rewardCoins: CoinsSchema,
  /** Set for CONTENT_UNLOCK. */
  unlock: AdUnlockSchema.nullable(),
  expiresAt: IsoDateTimeSchema,
  creditedAt: IsoDateTimeSchema.nullable(),
  /** Balance after the credit; null before it and for an unlock. */
  wallet: WalletSchema.nullable(),
});
export type AdSession = z.infer<typeof AdSessionSchema>;

/** How to load the ad. The two `ssv` values go to the ad SDK unchanged; the signed callback must repeat them (BR-503). */
export const AdSessionCreatedSchema = AdSessionSchema.extend({
  placement: AdPlacementSchema,
  ssv: z.object({ userId: z.string(), customData: z.string() }),
});
export type AdSessionCreated = z.infer<typeof AdSessionCreatedSchema>;

/**
 * What the ad SDK reported. It moves the attempt to AD_SHOWN, VERIFICATION_PENDING or FAILED and never unlocks anything.
 *   SHOWN      the ad is on screen
 *   EARNED     the SDK called its reward callback: wait for the proof of the provider
 *   DISMISSED  closed before the reward
 *   NO_FILL    no ad was available; ERROR and CANCELLED (while loading) also free the next attempt
 */
export const AdSessionReportRequestSchema = z.strictObject({
  event: z.enum(['SHOWN', 'EARNED', 'DISMISSED', 'NO_FILL', 'ERROR', 'CANCELLED']),
  /** Code of the SDK, for support. */
  errorCode: text(1, 64).optional(),
});
export type AdSessionReportRequest = z.infer<typeof AdSessionReportRequestSchema>;
