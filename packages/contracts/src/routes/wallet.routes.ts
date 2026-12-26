/** Routes of the wallet domain. Schemas: ../wallet.ts. */
import { CatalogLocaleQuerySchema } from '../catalog';
import { LanguageCodeSchema, idParams, pageQuery } from '../common';
import { defineRoutes } from '../route';
import {
  AdConfigSchema,
  AdEligibilityQuerySchema,
  AdEligibilitySchema,
  AdSessionCreatedSchema,
  AdSessionReportRequestSchema,
  AdSessionRequestSchema,
  AdSessionSchema,
  LedgerPageSchema,
  LedgerQuerySchema,
  PromoRedeemRequestSchema,
  PromoRedeemResultSchema,
  ReferralApplyRequestSchema,
  ReferralApplyResultSchema,
  ReferralOverviewSchema,
  RewardClaimResultSchema,
  RewardDailyClaimRequestSchema,
  RewardDailyClaimResultSchema,
  RewardSummarySchema,
  TaskListQuerySchema,
  TaskListSchema,
  UnlockRequestSchema,
  UnlockResultSchema,
  UnlockSeriesPageSchema,
  UnlockedEpisodePageSchema,
  WalletSchema,
} from '../wallet';

const localizedPage = pageQuery({ locale: LanguageCodeSchema.optional() });

export const walletRoutes = defineRoutes('wallet', {
  // ---- balance and history ----
  getWallet: {
    method: 'GET',
    path: '/wallet',
    auth: 'user',
    description: 'Balance by bucket, next expiry, debt and status (WAL-001)',
    response: WalletSchema,
  },
  listLedger: {
    method: 'GET',
    path: '/wallet/ledger',
    auth: 'user',
    description: 'Where coins came from and went, newest first (WAL-002)',
    query: LedgerQuerySchema,
    response: LedgerPageSchema,
  },

  // ---- unlocks ----
  unlockEpisode: {
    method: 'POST',
    path: '/episodes/:episodeId/unlock',
    auth: 'user',
    description:
      'Open an episode or a film with coins: at most one debit, the unlock is permanent (BR-205, BR-210..213). Create the key ' +
      'when the sheet opens and keep it for retries',
    params: idParams('episodeId'),
    body: UnlockRequestSchema,
    response: UnlockResultSchema,
    idempotent: true,
    rateLimit: 'money',
    legalGate: true,
    errors: [
      'PRICE_CHANGED',
      'INSUFFICIENT_COINS',
      'UNLOCK_METHOD_UNAVAILABLE',
      'WALLET_FROZEN',
      'NOT_PUBLISHED',
      'GEO_BLOCKED',
      'RATING_RESTRICTED',
      'ACCOUNT_RESTRICTED',
      'IDEMPOTENCY_CONFLICT',
    ],
  },
  listUnlockedSeries: {
    method: 'GET',
    path: '/me/unlocks',
    auth: 'user',
    description: 'Series with unlocked episodes (V19)',
    query: localizedPage,
    response: UnlockSeriesPageSchema,
  },
  listUnlockedEpisodes: {
    method: 'GET',
    path: '/me/unlocks/:seriesId',
    auth: 'user',
    description: 'Unlocked episodes of one series and how each was unlocked',
    params: idParams('seriesId'),
    query: localizedPage,
    response: UnlockedEpisodePageSchema,
  },

  // ---- rewards ----
  getRewardSummary: {
    method: 'GET',
    path: '/rewards/summary',
    auth: 'guest',
    description: 'Check-in, ad and task state of the rewards page; a preview for guests (V13, RWD-004)',
    query: CatalogLocaleQuerySchema,
    response: RewardSummarySchema,
  },
  claimDailyReward: {
    method: 'POST',
    path: '/rewards/daily/claim',
    auth: 'user',
    description: 'Claim the daily bonus, once per reward day and device (BR-450..457)',
    body: RewardDailyClaimRequestSchema,
    response: RewardDailyClaimResultSchema,
    idempotent: true,
    rateLimit: 'money',
    legalGate: true,
    errors: ['CLAIM_NOT_OPEN', 'DEVICE_ALREADY_CLAIMED', 'EARN_CAP_REACHED', 'REWARDS_UNAVAILABLE'],
  },
  listTasks: {
    method: 'GET',
    path: '/rewards/tasks',
    auth: 'guest',
    description: 'Tasks with progress; without progress for guests (V14)',
    query: TaskListQuerySchema,
    response: TaskListSchema,
  },
  claimTask: {
    method: 'POST',
    path: '/rewards/tasks/:taskId/claim',
    auth: 'user',
    description: 'Claim the reward of a completed task, once per period (BR-462..464)',
    params: idParams('taskId'),
    response: RewardClaimResultSchema,
    idempotent: true,
    rateLimit: 'money',
    legalGate: true,
    errors: ['TASK_NOT_COMPLETED', 'TASK_CLAIM_CLOSED', 'EARN_CAP_REACHED', 'REWARDS_UNAVAILABLE'],
  },

  // ---- promo codes and referrals ----
  redeemPromoCode: {
    method: 'POST',
    path: '/promo-codes/redeem',
    auth: 'user',
    description: 'Redeem a code for coins, unlocks or Premium days (BR-220..225)',
    body: PromoRedeemRequestSchema,
    response: PromoRedeemResultSchema,
    idempotent: true,
    rateLimit: 'money',
    legalGate: true,
    errors: [
      'PROMO_CODE_INVALID',
      'PROMO_ALREADY_REDEEMED',
      'PROMO_NOT_ELIGIBLE',
      'PROMO_EXHAUSTED',
      'PROMO_RATE_LIMIT',
      'REWARDS_UNAVAILABLE',
    ],
  },
  getReferral: {
    method: 'GET',
    path: '/me/referral',
    auth: 'user',
    description: 'Own referral code, rewards and limits (RWD-003)',
    response: ReferralOverviewSchema,
    errors: ['FEATURE_DISABLED'],
  },
  applyReferralCode: {
    method: 'POST',
    path: '/referrals/apply',
    auth: 'user',
    description: "Attach a friend's code to this account, once and for good (BR-470..475)",
    body: ReferralApplyRequestSchema,
    response: ReferralApplyResultSchema,
    idempotent: true,
    rateLimit: 'money',
    legalGate: true,
    errors: ['FEATURE_DISABLED', 'REFERRAL_CODE_INVALID', 'REFERRAL_NOT_ELIGIBLE'],
  },

  // ---- advertising ----
  getAdConfig: {
    method: 'GET',
    path: '/ads/config',
    auth: 'guest',
    description: 'Ad units and frequency rules for this person and platform (BR-530..535)',
    response: AdConfigSchema,
  },
  getAdEligibility: {
    method: 'GET',
    path: '/ads/rewarded/eligibility',
    // Guests too, only while `guest.rewarded_unlocks_enabled` is on (BR-757); off, a guest gets FEATURE_DISABLED.
    auth: 'guest',
    description:
      'May this person start a rewarded ad now, if not why, and how many unlocks are left (BR-216, BR-217)',
    query: AdEligibilityQuerySchema,
    response: AdEligibilitySchema,
  },
  createAdSession: {
    method: 'POST',
    path: '/ads/rewarded/sessions',
    // Guests too, only while `guest.rewarded_unlocks_enabled` is on (BR-757); off, a guest gets FEATURE_DISABLED.
    auth: 'guest',
    description:
      'Start one rewarded ad after an explicit tap. Checks limits and eligibility and creates the pending unlock (BR-214..217, BR-502)',
    body: AdSessionRequestSchema,
    response: AdSessionCreatedSchema,
    status: 201,
    idempotent: true,
    rateLimit: 'money',
    legalGate: true,
    errors: [
      'AD_NOT_ELIGIBLE',
      'REWARD_LIMIT_REACHED',
      'ALREADY_ENTITLED',
      'EMAIL_NOT_VERIFIED',
      'AD_CAP_HOURLY',
      'AD_CAP_DAILY',
      'AD_COOLDOWN',
      'SESSION_IN_PROGRESS',
      'EARN_CAP_REACHED',
      'UNLOCK_METHOD_UNAVAILABLE',
      'REWARDS_UNAVAILABLE',
      'INTEGRATION_AWAITING_CONFIGURATION',
    ],
  },
  getAdSession: {
    method: 'GET',
    path: '/ads/rewarded/sessions/:adSessionId',
    // Guests too, only while `guest.rewarded_unlocks_enabled` is on (BR-757); off, a guest gets FEATURE_DISABLED.
    auth: 'guest',
    description: 'Reward or unlock status, polled every 2 s for 30 s after the ad closed (BR-506)',
    params: idParams('adSessionId'),
    response: AdSessionSchema,
  },
  reportAdSession: {
    method: 'POST',
    path: '/ads/rewarded/sessions/:adSessionId/report',
    // Guests too, only while `guest.rewarded_unlocks_enabled` is on (BR-757); off, a guest gets FEATURE_DISABLED.
    auth: 'guest',
    description:
      'What the ad SDK reported: shown, finished, closed early or no ad. Never unlocks or credits (BR-506)',
    params: idParams('adSessionId'),
    body: AdSessionReportRequestSchema,
    response: AdSessionSchema,
    errors: ['INVALID_STATE'],
  },
});
