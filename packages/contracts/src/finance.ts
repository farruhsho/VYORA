/**
 * Payments, refunds, settlements, bank lines, expenses, reconciliation, wallet overrides and the owner's reports.
 * Schemas for routes/finance.routes.ts. Name prefixes: Finance*. Conventions: README.md.
 *
 * - Staff never send a price, a balance or a refund amount: the server computes them (BR-355). Coins of a grant are the
 *   only amount a person chooses.
 * - There is no route that takes coins from a wallet freely. Coins leave by refund clawback, or by the reversal of one
 *   ledger row (BR-359).
 * - `executedOrPending` answers tell whether the action ran or waits for a second person (BR-853). The owner may decide
 *   alone; that is flagged (BR-859).
 * - Finance works with lists and records (`finance.operations.*`). The full reports - revenue, cash flow, expenses as a
 *   whole, profit - are for the owner, after a fresh re-authentication (BR-858).
 * - CONFIRMED is money that a provider settled, a network finalized or a bank booked. ESTIMATED is everything else. The
 *   two are separate fields and are never added up (BR-890).
 * - Report amounts are USD in micros at the rate of the transaction day (BR-415). Estimates are separate fields.
 * - CSV, XLSX and PDF files: admin.createExport. Marketing spend: marketing domain.
 */
import { z } from 'zod';
import { AdminEpisodeRefSchema, AdminStaffRefSchema, AdminUserRefSchema } from './admin';
import {
  ANALYTICS_FILTER_SHAPE,
  AnalyticsGranularitySchema,
  AnalyticsMetaSchema,
  AnalyticsTitleRevenueSchema,
  MetricStatusSchema,
  MetricUsdEstimateSchema,
} from './analytics';
import {
  CoinCurrencySchema,
  CoinDeltaSchema,
  CoinsSchema,
  CountryCodeSchema,
  CurrencyCodeSchema,
  DATE_RANGE_SHAPE,
  IdSchema,
  IsoDateSchema,
  IsoDateTimeSchema,
  LanguageCodeSchema,
  MoneySchema,
  OVERRIDE_REASON_SHAPE,
  UsdMicrosSchema,
  pageOf,
  pageQuery,
  queryBoolean,
  queryInt,
  queryList,
  sortBy,
  text,
} from './common';
import {
  ActorTypeSchema,
  AdNetworkSchema,
  AdminReasonCodeSchema,
  BillingEventTypeSchema,
  BillingStoreSchema,
  CashFlowCategorySchema,
  ClientPlatformSchema,
  CoinBucketSchema,
  CoinOperationTypeSchema,
  CoinSourceSchema,
  CoinTxnTypeSchema,
  DebtEntryTypeSchema,
  EntitlementSourceSchema,
  EntitlementStateSchema,
  ExpenseCategorySchema,
  ExpenseSourceSchema,
  FinanceImportKindSchema,
  FinanceImportStatusSchema,
  FinanceSourceTypeSchema,
  MatchStatusSchema,
  MetricBasisSchema,
  PaymentEventTypeSchema,
  PaymentKindSchema,
  PaymentMethodKindSchema,
  PaymentStatusSchema,
  ProviderSettlementStatusSchema,
  ReconciliationIssueSchema,
  ReconciliationItemStatusSchema,
  ReconciliationKindSchema,
  RefundInitiatorSchema,
  RefundKindSchema,
  RefundStatusSchema,
  RewardFailureCodeSchema,
  RewardedUnlockStatusSchema,
  RunStatusSchema,
  SettlementLineTypeSchema,
  SettlementStatusSchema,
  StoreEnvironmentSchema,
  SubscriptionStatusSchema,
  TaxKindSchema,
  ThreeDsStatusSchema,
  UnlockScopeSchema,
  UnlockSourceSchema,
  VerificationStateSchema,
} from './generated/enums';
import { WalletSchema } from './wallet';

const count = z.int().min(0);
/** Support ticket or moderation case behind an action. */
const CaseRefSchema = text(1, 64);

// ---- wallet of one user (A02) ------------------------------------------------------------------

/** One credit. It is spent in the order of BR-310. */
export const FinanceCoinLotSchema = z.object({
  id: IdSchema,
  bucket: CoinBucketSchema,
  source: CoinSourceSchema,
  originalAmount: CoinsSchema,
  remaining: CoinsSchema,
  /** Value of one coin in micros of `unitCurrency` (BR-304). 0 for bonus and test coins. */
  unitValueMicros: z.int().min(0),
  unitCurrency: CurrencyCodeSchema.nullable(),
  /** Bonus coins only. */
  expiresAt: IsoDateTimeSchema.nullable(),
  paymentId: IdSchema.nullable(),
  createdAt: IsoDateTimeSchema,
});
export type FinanceCoinLot = z.infer<typeof FinanceCoinLotSchema>;

export const FinanceWalletSchema = WalletSchema.extend({
  user: AdminUserRefSchema,
  frozenReason: z.string().nullable(),
  frozenAt: IsoDateTimeSchema.nullable(),
  /** Lots with coins left, in spend order. */
  lots: z.array(FinanceCoinLotSchema),
});
export type FinanceWallet = z.infer<typeof FinanceWalletSchema>;

export const FinanceLedgerQuerySchema = pageQuery(
  {
    type: queryList(CoinTxnTypeSchema).optional(),
    bucket: CoinBucketSchema.optional(),
    operationId: IdSchema.optional(),
    ...DATE_RANGE_SHAPE,
    sort: sortBy(['seq'], '-seq'),
  },
  { defaultLimit: 50 },
);
/** One raw ledger row per lot (BR-312, BR-351). People see rows of one operation added up (wallet.listLedger). */
export const FinanceLedgerRowSchema = z.object({
  id: IdSchema,
  seq: z.int().min(1),
  operationId: IdSchema,
  operationType: CoinOperationTypeSchema,
  type: CoinTxnTypeSchema,
  bucket: CoinBucketSchema,
  lotId: IdSchema,
  amount: CoinDeltaSchema,
  currency: CoinCurrencySchema,
  balanceBefore: CoinsSchema,
  balanceAfter: CoinsSchema,
  bucketBalanceAfter: CoinsSchema,
  source: CoinSourceSchema,
  sourceRef: z.string().nullable(),
  verificationState: VerificationStateSchema,
  actorType: ActorTypeSchema,
  staff: AdminStaffRefSchema.nullable(),
  reasonCode: AdminReasonCodeSchema.nullable(),
  reversedEntryId: IdSchema.nullable(),
  paymentId: IdSchema.nullable(),
  episodeUnlockId: IdSchema.nullable(),
  isTest: z.boolean(),
  createdAt: IsoDateTimeSchema,
});
export type FinanceLedgerRow = z.infer<typeof FinanceLedgerRowSchema>;
export const FinanceLedgerPageSchema = pageOf(FinanceLedgerRowSchema);

/** Everything one operation did, for the link from a payment, refund or unlock. */
export const FinanceOperationSchema = z.object({
  id: IdSchema,
  user: AdminUserRefSchema,
  type: CoinOperationTypeSchema,
  resultCode: z.string(),
  netAmount: CoinDeltaSchema,
  actorType: ActorTypeSchema,
  staff: AdminStaffRefSchema.nullable(),
  reasonCode: AdminReasonCodeSchema.nullable(),
  reasonText: z.string().nullable(),
  approvalId: IdSchema.nullable(),
  isTest: z.boolean(),
  createdAt: IsoDateTimeSchema,
  rows: z.array(FinanceLedgerRowSchema),
});
export type FinanceOperation = z.infer<typeof FinanceOperationSchema>;

export const FinanceDebtEntrySchema = z.object({
  id: IdSchema,
  type: DebtEntryTypeSchema,
  amount: CoinsSchema,
  debtBefore: CoinsSchema,
  debtAfter: CoinsSchema,
  causeRef: z.string(),
  refundId: IdSchema.nullable(),
  isTest: z.boolean(),
  createdAt: IsoDateTimeSchema,
});
export type FinanceDebtEntry = z.infer<typeof FinanceDebtEntrySchema>;
export const FinanceDebtEntryPageSchema = pageOf(FinanceDebtEntrySchema);

const COIN_GRANT_SHAPE = {
  /** More than `admin.four_eyes.coin_grant_threshold` waits for a second person. The maximum is a sanity bound. */
  coins: z.int().min(1).max(1_000_000),
  source: CoinSourceSchema.extract(['ADMIN_GRANT', 'COMPENSATION']),
  /** BR-855. Absent = the default of the source. */
  expiresInDays: z.int().min(7).max(365).optional(),
  caseRef: CaseRefSchema.optional(),
  ...OVERRIDE_REASON_SHAPE,
} as const;
/** Staff can only give bonus coins (BR-855). */
export const FinanceGrantCoinsRequestSchema = z.strictObject(COIN_GRANT_SHAPE);
export type FinanceGrantCoinsRequest = z.infer<typeof FinanceGrantCoinsRequestSchema>;
export const FinanceGrantCoinsResultSchema = z.object({
  operationId: IdSchema,
  credited: CoinsSchema,
  /** Part that repaid coin debt at once (BR-710). */
  debtRepaid: CoinsSchema,
  wallet: FinanceWalletSchema,
});
export type FinanceGrantCoinsResult = z.infer<typeof FinanceGrantCoinsResultSchema>;

/** The same grant for many people, as one operation per person. */
export const FinanceBulkGrantRequestSchema = z.strictObject({
  userIds: z
    .array(IdSchema)
    .min(1)
    .max(1000)
    .refine((ids) => new Set(ids).size === ids.length, { error: 'A user can appear only once' }),
  ...COIN_GRANT_SHAPE,
  dryRun: z.boolean(),
});
export type FinanceBulkGrantRequest = z.infer<typeof FinanceBulkGrantRequestSchema>;
export const FinanceBulkGrantResultSchema = z.object({
  applied: z.boolean(),
  users: count,
  totalCoins: CoinsSchema,
  /** `code` is an error code such as NOT_FOUND or SELF_TARGET_FORBIDDEN. */
  refused: z.array(z.object({ userId: IdSchema, code: z.string() })),
});
export type FinanceBulkGrantResult = z.infer<typeof FinanceBulkGrantResultSchema>;

/** Always needs a second person, and never makes a bucket negative (BR-359). */
export const FinanceReverseLedgerRowRequestSchema = z.strictObject({
  caseRef: CaseRefSchema.optional(),
  ...OVERRIDE_REASON_SHAPE,
});
export type FinanceReverseLedgerRowRequest = z.infer<typeof FinanceReverseLedgerRowRequestSchema>;

/** Only after the mismatch that froze the wallet is resolved (BR-358). */
export const FinanceUnfreezeWalletRequestSchema = z.strictObject({
  reconciliationItemId: IdSchema,
  ...OVERRIDE_REASON_SHAPE,
});
export type FinanceUnfreezeWalletRequest = z.infer<typeof FinanceUnfreezeWalletRequestSchema>;

// ---- unlocks and access grants (A02) -----------------------------------------------------------

export const FinanceUnlockListQuerySchema = pageQuery({
  seriesId: IdSchema.optional(),
  source: UnlockSourceSchema.optional(),
  isRevoked: queryBoolean().optional(),
  sort: sortBy(['createdAt'], '-createdAt'),
});
export const FinanceUnlockSchema = z.object({
  id: IdSchema,
  episode: AdminEpisodeRefSchema,
  source: UnlockSourceSchema,
  coinsSpent: CoinsSchema,
  operationId: IdSchema.nullable(),
  grantedBy: AdminStaffRefSchema.nullable(),
  isTest: z.boolean(),
  createdAt: IsoDateTimeSchema,
  revokedAt: IsoDateTimeSchema.nullable(),
  revokeReason: AdminReasonCodeSchema.nullable(),
  revokeCaseRef: z.string().nullable(),
});
export type FinanceUnlock = z.infer<typeof FinanceUnlockSchema>;
export const FinanceUnlockPageSchema = pageOf(FinanceUnlockSchema);

/** An unlock is only taken away for fraud or a legal reason. The person is told (BR-253, BR-856). */
const REVOKE_UNLOCK_SHAPE = {
  reasonCode: AdminReasonCodeSchema.extract(['FRAUD', 'LEGAL']),
  reasonText: OVERRIDE_REASON_SHAPE.reasonText,
  caseRef: CaseRefSchema,
} as const;
export const FinanceRevokeUnlockRequestSchema = z.strictObject(REVOKE_UNLOCK_SHAPE);
export type FinanceRevokeUnlockRequest = z.infer<typeof FinanceRevokeUnlockRequestSchema>;

/** Access given by staff to one episode or a whole series, without coins. */
export const FinanceAccessGrantSchema = z.object({
  id: IdSchema,
  target: z.discriminatedUnion('scope', [
    z.object({ scope: z.literal('SERIES'), seriesId: IdSchema, title: z.string() }),
    z.object({ scope: z.literal('EPISODE'), episode: AdminEpisodeRefSchema }),
  ]),
  /** Null = for good. */
  expiresAt: IsoDateTimeSchema.nullable(),
  reasonCode: AdminReasonCodeSchema,
  reasonText: z.string(),
  grantedBy: AdminStaffRefSchema,
  createdAt: IsoDateTimeSchema,
  revokedAt: IsoDateTimeSchema.nullable(),
  revokedBy: AdminStaffRefSchema.nullable(),
});
export type FinanceAccessGrant = z.infer<typeof FinanceAccessGrantSchema>;
export const FinanceAccessGrantPageSchema = pageOf(FinanceAccessGrantSchema);

const ACCESS_GRANT_SHAPE = {
  expiresAt: IsoDateTimeSchema.nullable().optional(),
  ...OVERRIDE_REASON_SHAPE,
} as const;
export const FinanceCreateAccessGrantRequestSchema = z.discriminatedUnion('scope', [
  z.strictObject({ scope: z.literal('SERIES'), seriesId: IdSchema, ...ACCESS_GRANT_SHAPE }),
  z.strictObject({ scope: z.literal('EPISODE'), episodeId: IdSchema, ...ACCESS_GRANT_SHAPE }),
]);
export type FinanceCreateAccessGrantRequest = z.infer<typeof FinanceCreateAccessGrantRequestSchema>;

// ---- rewarded unlocks (BR-214..219) ------------------------------------------------------------

/** Every attempt with its proof. Coin unlocks are in listUnlocks. */
export const FinanceRewardedUnlockSchema = z.object({
  id: IdSchema,
  user: AdminUserRefSchema,
  scope: UnlockScopeSchema,
  target: z.object({ id: IdSchema, title: z.string() }),
  requestedEpisode: AdminEpisodeRefSchema.nullable(),
  status: RewardedUnlockStatusSchema,
  failureCode: RewardFailureCodeSchema.nullable(),
  platform: ClientPlatformSchema,
  network: AdNetworkSchema,
  countryCode: CountryCodeSchema.nullable(),
  adSessionId: IdSchema.nullable(),
  /** Event id of the network. Each one can unlock at most once. */
  providerEventId: z.string().nullable(),
  verificationState: VerificationStateSchema.nullable(),
  policyVersion: z.int(),
  /** Counter of the person before and after, `14 -> 15`. Null until UNLOCKED. */
  rewardDay: IsoDateSchema.nullable(),
  counterBefore: count.nullable(),
  counterAfter: count.nullable(),
  dailyLimit: count,
  riskScore: z.int(),
  createdAt: IsoDateTimeSchema,
  verifiedAt: IsoDateTimeSchema.nullable(),
  unlockedAt: IsoDateTimeSchema.nullable(),
  accessExpiresAt: IsoDateTimeSchema.nullable(),
  reversedAt: IsoDateTimeSchema.nullable(),
  reverseReason: AdminReasonCodeSchema.nullable(),
  isTest: z.boolean(),
});
export type FinanceRewardedUnlock = z.infer<typeof FinanceRewardedUnlockSchema>;
export const FinanceRewardedUnlockPageSchema = pageOf(FinanceRewardedUnlockSchema);
export const FinanceRewardedUnlockListQuerySchema = pageQuery({
  userId: IdSchema.optional(),
  seriesId: IdSchema.optional(),
  status: queryList(RewardedUnlockStatusSchema).optional(),
  failureCode: queryList(RewardFailureCodeSchema).optional(),
  platform: ClientPlatformSchema.optional(),
  network: AdNetworkSchema.optional(),
  countryCode: CountryCodeSchema.optional(),
  minRiskScore: queryInt(0, 100).optional(),
  includeTest: queryBoolean().default(false),
  ...DATE_RANGE_SHAPE,
  sort: sortBy(['createdAt', 'riskScore'], '-createdAt'),
});

// ---- premium (A02, A21) ------------------------------------------------------------------------

/** One step in the life of an entitlement, normalized over all stores. */
export const FinanceBillingEventSchema = z.object({
  id: IdSchema,
  entitlementId: IdSchema,
  subscriptionId: IdSchema.nullable(),
  user: AdminUserRefSchema,
  event: BillingEventTypeSchema,
  fromState: EntitlementStateSchema.nullable(),
  toState: EntitlementStateSchema,
  actorType: ActorTypeSchema,
  /** The notification behind it: security.listWebhookEvents. */
  webhookEventId: IdSchema.nullable(),
  occurredAt: IsoDateTimeSchema,
});
export type FinanceBillingEvent = z.infer<typeof FinanceBillingEventSchema>;
export const FinanceBillingEventPageSchema = pageOf(FinanceBillingEventSchema);
export const FinanceBillingEventListQuerySchema = pageQuery({
  userId: IdSchema.optional(),
  subscriptionId: IdSchema.optional(),
  event: queryList(BillingEventTypeSchema).optional(),
  includeTest: queryBoolean().default(false),
  ...DATE_RANGE_SHAPE,
  sort: sortBy(['occurredAt'], '-occurredAt'),
});

const PlanRefSchema = z.object({ id: IdSchema, code: z.string() });

export const FinanceEntitlementSchema = z.object({
  id: IdSchema,
  source: EntitlementSourceSchema,
  state: EntitlementStateSchema,
  plan: PlanRefSchema.nullable(),
  subscriptionId: IdSchema.nullable(),
  startsAt: IsoDateTimeSchema,
  periodEnd: IsoDateTimeSchema,
  graceEndsAt: IsoDateTimeSchema.nullable(),
  /** Null = no access now. */
  accessUntil: IsoDateTimeSchema.nullable(),
  autoRenew: z.boolean(),
  reasonCode: AdminReasonCodeSchema.nullable(),
  reasonText: z.string().nullable(),
  grantedBy: AdminStaffRefSchema.nullable(),
  isTest: z.boolean(),
  createdAt: IsoDateTimeSchema,
});
export type FinanceEntitlement = z.infer<typeof FinanceEntitlementSchema>;

export const FinancePremiumSchema = z.object({
  isActive: z.boolean(),
  /** Latest end over all entitlements (BR-610). */
  accessUntil: IsoDateTimeSchema.nullable(),
  entitlements: z.array(FinanceEntitlementSchema),
  /** The newest 50. All of them: listBillingEvents. */
  events: z.array(FinanceBillingEventSchema),
});
export type FinancePremium = z.infer<typeof FinancePremiumSchema>;

/** Starts now or after the latest complimentary period (BR-612). More than 90 days waits for the owner. */
export const FinanceCompPremiumRequestSchema = z.strictObject({
  planId: IdSchema,
  days: z.int().min(1).max(365),
  ...OVERRIDE_REASON_SHAPE,
});
export type FinanceCompPremiumRequest = z.infer<typeof FinanceCompPremiumRequestSchema>;

// ---- subscribers (A21) -------------------------------------------------------------------------

export const FinanceSubscriptionListQuerySchema = pageQuery({
  userId: IdSchema.optional(),
  status: queryList(SubscriptionStatusSchema).optional(),
  provider: BillingStoreSchema.optional(),
  planId: IdSchema.optional(),
  autoRenew: queryBoolean().optional(),
  includeTest: queryBoolean().default(false),
  sort: sortBy(['createdAt', 'currentPeriodEnd'], '-createdAt'),
});
export const FinanceSubscriptionSchema = z.object({
  id: IdSchema,
  user: AdminUserRefSchema,
  plan: PlanRefSchema,
  provider: BillingStoreSchema,
  /** Which gateway; empty for Stripe and the stores. */
  providerKey: z.string(),
  storeProductId: z.string(),
  /** Gateways only: this server charges the saved card then (BR-626). */
  nextChargeAt: IsoDateTimeSchema.nullable(),
  status: SubscriptionStatusSchema,
  autoRenew: z.boolean(),
  currentPeriodStart: IsoDateTimeSchema,
  currentPeriodEnd: IsoDateTimeSchema,
  graceUntil: IsoDateTimeSchema.nullable(),
  holdUntil: IsoDateTimeSchema.nullable(),
  pausedUntil: IsoDateTimeSchema.nullable(),
  trialEndsAt: IsoDateTimeSchema.nullable(),
  isTrial: z.boolean(),
  cancelReason: z.string().nullable(),
  environment: StoreEnvironmentSchema,
  isTest: z.boolean(),
  lastSyncedAt: IsoDateTimeSchema.nullable(),
  createdAt: IsoDateTimeSchema,
});
export type FinanceSubscription = z.infer<typeof FinanceSubscriptionSchema>;
export const FinanceSubscriptionPageSchema = pageOf(FinanceSubscriptionSchema);

export const FinanceSubscriptionDetailSchema = FinanceSubscriptionSchema.extend({
  lastTransferAt: IsoDateTimeSchema.nullable(),
  events: z.array(FinanceBillingEventSchema),
});
export type FinanceSubscriptionDetail = z.infer<typeof FinanceSubscriptionDetailSchema>;

/** For a store subscription that restore may not move, for example a second time in 90 days (BR-624). */
export const FinanceTransferSubscriptionRequestSchema = z.strictObject({
  toUserId: IdSchema,
  ...OVERRIDE_REASON_SHAPE,
});
export type FinanceTransferSubscriptionRequest = z.infer<typeof FinanceTransferSubscriptionRequestSchema>;

// ---- payments (A22) ----------------------------------------------------------------------------

/** Alert strip: not verified, product without a catalog entry (BR-402), not acknowledged for 24 h (BR-406). */
export const FinancePaymentIssueSchema = z.enum([
  'NOT_VERIFIED',
  'UNKNOWN_PRODUCT',
  'NOT_ACKNOWLEDGED',
  'BOUND_TO_OTHER_ACCOUNT',
]);
export type FinancePaymentIssue = z.infer<typeof FinancePaymentIssueSchema>;

export const FinancePaymentListQuerySchema = pageQuery({
  /** Payment id or transaction id of the store. */
  q: z.string().trim().min(4).max(200).optional(),
  userId: IdSchema.optional(),
  provider: BillingStoreSchema.optional(),
  providerKey: z.string().max(48).optional(),
  kind: queryList(PaymentKindSchema).optional(),
  status: queryList(PaymentStatusSchema).optional(),
  settlementStatus: queryList(SettlementStatusSchema).optional(),
  issue: FinancePaymentIssueSchema.optional(),
  includeTest: queryBoolean().default(false),
  /** Window of `purchasedAt`. */
  ...DATE_RANGE_SHAPE,
  sort: sortBy(['purchasedAt', 'usdGrossMicros'], '-purchasedAt'),
});

export const FinancePaymentSchema = z.object({
  id: IdSchema,
  user: AdminUserRefSchema,
  provider: BillingStoreSchema,
  /** Which gateway; empty for Stripe and the stores. */
  providerKey: z.string(),
  methodKind: PaymentMethodKindSchema.nullable(),
  kind: PaymentKindSchema,
  /** Null for a product that is not in the catalog. */
  product: z.object({ id: IdSchema, sku: z.string() }).nullable(),
  storeProductId: z.string().nullable(),
  providerTransactionId: z.string(),
  /** Authorized, captured or failed. Whether the money reached the bank is `settlementStatus`. */
  status: PaymentStatusSchema,
  authorizedAt: IsoDateTimeSchema.nullable(),
  capturedAt: IsoDateTimeSchema.nullable(),
  /** PENDING = the provider still holds the money; SETTLED = paid out (BR-891). */
  settlementStatus: SettlementStatusSchema,
  settledAt: IsoDateTimeSchema.nullable(),
  /** BR-414. All in the currency of `gross`. */
  gross: MoneySchema,
  taxMinor: z.int().min(0),
  /** ESTIMATED until a report of the provider names the real value. */
  taxBasis: MetricBasisSchema.exclude(['PROJECTED']),
  feeMinor: z.int().min(0),
  feeBasis: MetricBasisSchema.exclude(['PROJECTED']),
  netMinor: z.int(),
  /** Null until the rate of the day is known. */
  usdGrossMicros: UsdMicrosSchema.nullable(),
  usdNetMicros: UsdMicrosSchema.nullable(),
  quantity: z.int().min(1),
  coinsCredited: CoinsSchema,
  issues: z.array(FinancePaymentIssueSchema),
  environment: StoreEnvironmentSchema,
  isTest: z.boolean(),
  purchasedAt: IsoDateTimeSchema,
});
export type FinancePayment = z.infer<typeof FinancePaymentSchema>;
export const FinancePaymentPageSchema = pageOf(FinancePaymentSchema);

// ---- refunds and disputes (A23) ----------------------------------------------------------------

/** `payment` is enough to recognize it. Details: getPayment. */
const PaymentRefSchema = FinancePaymentSchema.pick({
  id: true,
  provider: true,
  kind: true,
  product: true,
  gross: true,
  purchasedAt: true,
});

export const FinanceRefundSchema = z.object({
  id: IdSchema,
  payment: PaymentRefSchema,
  user: AdminUserRefSchema,
  providerRefundId: z.string(),
  kind: RefundKindSchema,
  status: RefundStatusSchema,
  initiator: RefundInitiatorSchema,
  initiatedBy: AdminStaffRefSchema.nullable(),
  reason: z.string().nullable(),
  amount: MoneySchema,
  /** Dispute or processing fee (BR-722). */
  feeMinor: z.int().min(0),
  usdMicros: UsdMicrosSchema.nullable(),
  coinsClawedBack: CoinsSchema,
  debtCreated: CoinsSchema,
  clawbackOperationId: IdSchema.nullable(),
  approvalId: IdSchema.nullable(),
  isTest: z.boolean(),
  occurredAt: IsoDateTimeSchema,
});
export type FinanceRefund = z.infer<typeof FinanceRefundSchema>;
export const FinanceRefundPageSchema = pageOf(FinanceRefundSchema);
export const FinanceRefundListQuerySchema = pageQuery({
  userId: IdSchema.optional(),
  provider: BillingStoreSchema.optional(),
  kind: queryList(RefundKindSchema).optional(),
  status: queryList(RefundStatusSchema).optional(),
  initiator: RefundInitiatorSchema.optional(),
  includeTest: queryBoolean().default(false),
  ...DATE_RANGE_SHAPE,
  sort: sortBy(['occurredAt'], '-occurredAt'),
});

export const FinancePaymentDetailSchema = FinancePaymentSchema.extend({
  verifiedAt: IsoDateTimeSchema.nullable(),
  /** Google Play (BR-406). */
  acknowledgedAt: IsoDateTimeSchema.nullable(),
  consumedAt: IsoDateTimeSchema.nullable(),
  storefrontCountry: CountryCodeSchema.nullable(),
  /** Decimal text: USD for one unit of the currency. */
  fxRateUsd: z.string().nullable(),
  fxRateDate: IsoDateSchema.nullable(),
  /** EU withdrawal waiver of a web purchase (BR-410). */
  withdrawalWaiverAt: IsoDateTimeSchema.nullable(),
  subscriptionId: IdSchema.nullable(),
  /** The credit: getOperation. */
  creditOperationId: IdSchema.nullable(),
  lot: FinanceCoinLotSchema.nullable(),
  refunds: z.array(FinanceRefundSchema),
  threeDsStatus: ThreeDsStatusSchema.nullable(),
  settlementId: IdSchema.nullable(),
  /** Everything that happened to the payment, oldest first. Append-only. */
  events: z.array(
    z.object({
      type: PaymentEventTypeSchema,
      providerStatus: z.string().nullable(),
      amount: MoneySchema.nullable(),
      actorType: ActorTypeSchema,
      occurredAt: IsoDateTimeSchema,
    }),
  ),
});
export type FinancePaymentDetail = z.infer<typeof FinancePaymentDetailSchema>;

/**
 * What a refund would do now: "Refund $4.99. Claw back 550 coins: 120 from this purchase, 430 become coin debt." Always
 * the whole purchase (BR-723). `previewToken` binds the confirmation to exactly this result.
 */
export const FinanceRefundPreviewSchema = z.object({
  payment: PaymentRefSchema,
  /**
   * AUTOMATIC     within 14 days and no coin spent: the person has a right to it
   * DISCRETIONARY finance decides
   * MANUAL        finance decides and then asks the bank in writing, because the gateway has no refund call. The refund
   *               stays PENDING until a settlement report or the bank statement shows it
   * STORE         Apple or Google decides about its own sales (BR-724)
   * CLOSED        already refunded, disputed or never completed
   */
  eligibility: z.enum(['AUTOMATIC', 'DISCRETIONARY', 'MANUAL', 'STORE', 'CLOSED']),
  amount: MoneySchema,
  /** Above USD 100 the owner decides (BR-853). */
  needsApproval: z.boolean(),
  clawback: z.object({
    total: CoinsSchema,
    fromPurchase: CoinsSchema,
    fromOtherCoins: CoinsSchema,
    becomesDebt: CoinsSchema,
  }),
  /** Premium that ends at once (BR-715): the plan of this payment still runs, or only the extra days it bought for an upgrade are left. */
  endsPremium: z.boolean(),
  /** Earlier refunds and disputes within 180 days. Two of them block web purchases (BR-713). */
  recentRefunds: count,
  /** Null when no refund is possible here. */
  previewToken: z.string().nullable(),
  expiresAt: IsoDateTimeSchema,
});
export type FinanceRefundPreview = z.infer<typeof FinanceRefundPreviewSchema>;

export const FinanceRefundPaymentRequestSchema = z.strictObject({
  previewToken: z.string().min(1).max(2048),
  /** Refund request that this answers. */
  ticketId: IdSchema.optional(),
  ...OVERRIDE_REASON_SHAPE,
});
export type FinanceRefundPaymentRequest = z.infer<typeof FinanceRefundPaymentRequestSchema>;

/** A web refund that a person asked for and that was not granted automatically. `id` is the support ticket. */
export const FinanceRefundRequestItemSchema = z.object({
  id: IdSchema,
  reference: z.string(),
  user: AdminUserRefSchema,
  payment: PaymentRefSchema,
  reason: z.string().nullable(),
  requestedAt: IsoDateTimeSchema,
  coinsLeft: CoinsSchema,
  eligibility: FinanceRefundPreviewSchema.shape.eligibility,
});
export type FinanceRefundRequestItem = z.infer<typeof FinanceRefundRequestItemSchema>;
export const FinanceRefundRequestPageSchema = pageOf(FinanceRefundRequestItemSchema);

export const FinanceDeclineRefundRequestSchema = z.strictObject({
  /** Sent to the person. */
  message: text(10, 2000),
  ...OVERRIDE_REASON_SHAPE,
});
export type FinanceDeclineRefundRequest = z.infer<typeof FinanceDeclineRefundRequestSchema>;

/** Unlocks that were paid with coins of a refunded purchase (BR-713). */
export const FinanceTracedUnlockListSchema = z.object({
  items: z.array(
    FinanceUnlockSchema.extend({
      /** Part of the price that came from the refunded coins. */
      refundedCoins: CoinsSchema,
    }),
  ),
});
export type FinanceTracedUnlockList = z.infer<typeof FinanceTracedUnlockListSchema>;
export const FinanceRevokeTracedUnlocksRequestSchema = z.strictObject({
  unlockIds: z.array(IdSchema).min(1).max(500),
  ...REVOKE_UNLOCK_SHAPE,
});
export type FinanceRevokeTracedUnlocksRequest = z.infer<typeof FinanceRevokeTracedUnlocksRequestSchema>;
export const FinanceRevokedUnlocksSchema = z.object({ revoked: z.array(FinanceUnlockSchema) });

/** A web payment dispute. `id` is the refund record of kind CHARGEBACK. */
export const FinanceDisputeSchema = z.object({
  id: IdSchema,
  payment: PaymentRefSchema,
  user: AdminUserRefSchema,
  providerDisputeId: z.string(),
  state: z.enum(['OPEN', 'WON', 'LOST']),
  reason: z.string().nullable(),
  amount: MoneySchema,
  feeMinor: z.int().min(0),
  /** As the payment provider reports it. Null when unknown. */
  evidenceDueAt: IsoDateTimeSchema.nullable(),
  evidenceSubmittedAt: IsoDateTimeSchema.nullable(),
  isTest: z.boolean(),
  openedAt: IsoDateTimeSchema,
  closedAt: IsoDateTimeSchema.nullable(),
});
export type FinanceDispute = z.infer<typeof FinanceDisputeSchema>;
export const FinanceDisputePageSchema = pageOf(FinanceDisputeSchema);
export const FinanceDisputeListQuerySchema = pageQuery({
  state: FinanceDisputeSchema.shape.state.optional(),
  userId: IdSchema.optional(),
  includeTest: queryBoolean().default(false),
  ...DATE_RANGE_SHAPE,
  sort: sortBy(['openedAt'], '-openedAt'),
});

const FeeMinorSchema = z.int().min(0).max(100_000_000);
/** For a dispute whose notification never arrived. The disputed amount is the payment. */
export const FinanceRecordDisputeRequestSchema = z.strictObject({
  providerDisputeId: text(1, 200),
  openedAt: IsoDateTimeSchema,
  reason: text(0, 200).optional(),
  feeMinor: FeeMinorSchema.default(0),
});
export type FinanceRecordDisputeRequest = z.infer<typeof FinanceRecordDisputeRequestSchema>;

/** WON restores the coins (BR-712). LOST makes the clawback final and books the fee (BR-722). */
export const FinanceCloseDisputeRequestSchema = z.strictObject({
  outcome: z.enum(['WON', 'LOST']),
  feeMinor: FeeMinorSchema.optional(),
  closedAt: IsoDateTimeSchema,
  ...OVERRIDE_REASON_SHAPE,
});
export type FinanceCloseDisputeRequest = z.infer<typeof FinanceCloseDisputeRequestSchema>;

/** Sent to the payment provider once; it cannot be changed afterwards. */
export const FinanceSubmitEvidenceRequestSchema = z.strictObject({
  statement: text(20, 20_000),
  /** Uploaded documents. */
  assetIds: z.array(IdSchema).max(10).default([]),
  confirmIrreversible: z.literal(true),
});
export type FinanceSubmitEvidenceRequest = z.infer<typeof FinanceSubmitEvidenceRequestSchema>;

// ---- wallet health (A18, BR-358) ---------------------------------------------------------------

export const FinanceReconciliationRunSchema = z.object({
  id: IdSchema,
  kind: ReconciliationKindSchema,
  periodStart: IsoDateTimeSchema.nullable(),
  periodEnd: IsoDateTimeSchema.nullable(),
  status: RunStatusSchema,
  checkedCount: count,
  mismatchCount: count,
  startedAt: IsoDateTimeSchema,
  finishedAt: IsoDateTimeSchema.nullable(),
});
export type FinanceReconciliationRun = z.infer<typeof FinanceReconciliationRunSchema>;
export const FinanceReconciliationRunPageSchema = pageOf(FinanceReconciliationRunSchema);

export const FinanceWalletHealthSchema = z.object({
  asOf: IsoDateTimeSchema,
  purchasedOutstanding: CoinsSchema,
  /** Unspent purchased coins x the value they were bought at: what the platform owes. */
  purchasedLiabilityMicrosUsd: UsdMicrosSchema,
  bonusOutstanding: CoinsSchema,
  /** Bonus coins that expire within 30 days. */
  bonusExpiringSoon: CoinsSchema,
  totalDebt: CoinsSchema,
  lastRun: FinanceReconciliationRunSchema.nullable(),
  openMismatches: count,
  frozenWallets: z.array(
    z.object({ user: AdminUserRefSchema, reason: z.string().nullable(), frozenAt: IsoDateTimeSchema }),
  ),
});
export type FinanceWalletHealth = z.infer<typeof FinanceWalletHealthSchema>;

// ---- reconciliation ----------------------------------------------------------------------------

export const FinanceReconciliationRunListQuerySchema = pageQuery({
  kind: queryList(ReconciliationKindSchema).optional(),
  status: RunStatusSchema.optional(),
  sort: sortBy(['startedAt'], '-startedAt'),
});
/** The audit chain has its own route (admin.verifyAuditChain). */
export const FinanceStartReconciliationRequestSchema = z.strictObject({
  kind: ReconciliationKindSchema.exclude(['AUDIT_CHAIN']),
  /** Absent = the usual window of the kind. */
  period: z.strictObject({ from: IsoDateTimeSchema, to: IsoDateTimeSchema }).optional(),
});
export type FinanceStartReconciliationRequest = z.infer<typeof FinanceStartReconciliationRequestSchema>;

export const FinanceReconciliationItemListQuerySchema = pageQuery({
  runId: IdSchema.optional(),
  kind: queryList(ReconciliationKindSchema).optional(),
  issue: queryList(ReconciliationIssueSchema).optional(),
  status: ReconciliationItemStatusSchema.default('OPEN'),
  sort: sortBy(['lastSeenAt'], '-lastSeenAt'),
});
export const FinanceReconciliationItemSchema = z.object({
  id: IdSchema,
  runId: IdSchema,
  kind: ReconciliationKindSchema,
  issue: ReconciliationIssueSchema,
  status: ReconciliationItemStatusSchema,
  /** `payment`, `refund`, `subscription`, `entitlement`, `wallet`, `provider_settlement` or `bank_statement_line`. */
  entityType: z.string(),
  entityId: IdSchema.nullable(),
  /** Id at the provider. A Google purchase token is shortened, because it works like a key. */
  providerReference: z.string().nullable(),
  expected: z.record(z.string(), z.unknown()).nullable(),
  actual: z.record(z.string(), z.unknown()).nullable(),
  /** In minor units of `currency`, or in coins when `currency` is null. */
  differenceMinor: z.int().nullable(),
  currency: CurrencyCodeSchema.nullable(),
  lastSeenAt: IsoDateTimeSchema,
  resolvedAt: IsoDateTimeSchema.nullable(),
  /** Null when a later run closed it. */
  resolvedBy: AdminStaffRefSchema.nullable(),
  resolution: z.string().nullable(),
});
export type FinanceReconciliationItem = z.infer<typeof FinanceReconciliationItemSchema>;
export const FinanceReconciliationItemPageSchema = pageOf(FinanceReconciliationItemSchema);

/** RESOLVED = corrected; ACCEPTED = the difference stays and is explained. Neither changes a balance. */
export const FinanceResolveReconciliationItemRequestSchema = z.strictObject({
  status: ReconciliationItemStatusSchema.exclude(['OPEN']),
  resolution: text(10, 1000),
});
export type FinanceResolveReconciliationItemRequest = z.infer<
  typeof FinanceResolveReconciliationItemRequestSchema
>;

// ---- settlements of providers, stores and ad networks (BR-891, BR-892) --------------------------

const MinorSchema = z.int();
/** One payout. gross - refunds - chargebacks - fees - withheld tax + adjustments = net, checked by the database. */
export const FinanceSettlementSchema = z.object({
  id: IdSchema,
  sourceType: FinanceSourceTypeSchema,
  /** Provider key, `apple-app-store`, `google-play` or the ad network. */
  sourceKey: z.string(),
  settlementRef: z.string(),
  /** EXPECTED = computed from payments, no report yet. MATCHED = found on the bank statement. */
  status: ProviderSettlementStatusSchema,
  periodStart: IsoDateSchema,
  periodEnd: IsoDateSchema,
  currency: CurrencyCodeSchema,
  grossMinor: MinorSchema,
  refundsMinor: MinorSchema,
  chargebacksMinor: MinorSchema,
  feesMinor: MinorSchema,
  taxWithheldMinor: MinorSchema,
  adjustmentsMinor: MinorSchema,
  netMinor: MinorSchema,
  payoutExpectedOn: IsoDateSchema.nullable(),
  paidOutOn: IsoDateSchema.nullable(),
  /** Lines without a payment or refund here, or with another amount. */
  unmatchedLines: count,
  isOverdue: z.boolean(),
  isTest: z.boolean(),
});
export type FinanceSettlement = z.infer<typeof FinanceSettlementSchema>;
export const FinanceSettlementPageSchema = pageOf(FinanceSettlementSchema);
export const FinanceSettlementListQuerySchema = pageQuery({
  sourceType: FinanceSourceTypeSchema.optional(),
  sourceKey: z.string().max(64).optional(),
  status: queryList(ProviderSettlementStatusSchema).optional(),
  isOverdue: queryBoolean().optional(),
  includeTest: queryBoolean().default(false),
  ...DATE_RANGE_SHAPE,
  sort: sortBy(['periodEnd', 'netMinor'], '-periodEnd'),
});
export const FinanceSettlementDetailSchema = FinanceSettlementSchema.extend({
  /** At most 1000; all of them: export SETTLEMENTS. Lines with a difference first. */
  lines: z.array(
    z.object({
      id: IdSchema,
      type: SettlementLineTypeSchema,
      providerTransactionId: z.string().nullable(),
      paymentId: IdSchema.nullable(),
      refundId: IdSchema.nullable(),
      grossMinor: MinorSchema,
      feeMinor: MinorSchema,
      netMinor: MinorSchema,
      /** What this platform expected. Null when nothing matches. */
      expectedNetMinor: MinorSchema.nullable(),
      occurredOn: IsoDateSchema.nullable(),
      matchStatus: MatchStatusSchema,
    }),
  ),
  bankLines: z.array(z.object({ id: IdSchema, bookedOn: IsoDateSchema, amountMinor: MinorSchema })),
});
export type FinanceSettlementDetail = z.infer<typeof FinanceSettlementDetailSchema>;

// ---- imports and bank statement (BR-892, BR-893) -----------------------------------------------

const ColumnSchema = text(1, 100);
/** Header names of a CSV statement. Either one signed `amount` column, or `credit` and `debit`. */
export const FinanceBankColumnsSchema = z
  .strictObject({
    bookedOn: ColumnSchema,
    dateFormat: z.enum(['YYYY-MM-DD', 'DD.MM.YYYY', 'DD/MM/YYYY', 'MM/DD/YYYY']),
    amount: ColumnSchema.optional(),
    credit: ColumnSchema.optional(),
    debit: ColumnSchema.optional(),
    decimalSeparator: z.enum(['.', ',']),
    reference: ColumnSchema.optional(),
    counterparty: ColumnSchema.optional(),
    description: ColumnSchema.optional(),
    balance: ColumnSchema.optional(),
  })
  .refine((c) => (c.amount !== undefined) !== (c.credit !== undefined && c.debit !== undefined), {
    path: ['amount'],
    error: 'Name either the amount column, or the credit and the debit column',
  });
export type FinanceBankColumns = z.infer<typeof FinanceBankColumnsSchema>;

/**
 * A file that was uploaded before, or the API of the provider when `assetId` is absent. The same file twice changes nothing.
 * A bank statement stores a label of the account, never its number.
 */
export const FinanceCreateImportRequestSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('PROVIDER_SETTLEMENT'),
    sourceType: FinanceSourceTypeSchema,
    sourceKey: text(1, 64),
    assetId: IdSchema.optional(),
    period: z.strictObject({ from: IsoDateSchema, to: IsoDateSchema }).optional(),
  }),
  z.strictObject({
    kind: z.literal('AD_REPORT'),
    sourceKey: AdNetworkSchema,
    assetId: IdSchema.optional(),
    period: z.strictObject({ from: IsoDateSchema, to: IsoDateSchema }).optional(),
  }),
  z.strictObject({
    kind: z.literal('BANK_STATEMENT'),
    accountLabel: text(1, 64),
    currency: CurrencyCodeSchema,
    assetId: IdSchema,
    columns: FinanceBankColumnsSchema,
  }),
]);
export type FinanceCreateImportRequest = z.infer<typeof FinanceCreateImportRequestSchema>;
export const FinanceImportSchema = z.object({
  id: IdSchema,
  kind: FinanceImportKindSchema,
  status: FinanceImportStatusSchema,
  sourceType: FinanceSourceTypeSchema.nullable(),
  sourceKey: z.string(),
  fileAssetId: IdSchema.nullable(),
  periodStart: IsoDateSchema.nullable(),
  periodEnd: IsoDateSchema.nullable(),
  rowCount: count,
  acceptedCount: count,
  rowErrors: z.array(z.object({ row: count, code: z.string(), message: z.string() })),
  createdBy: AdminStaffRefSchema.nullable(),
  createdAt: IsoDateTimeSchema,
  finishedAt: IsoDateTimeSchema.nullable(),
});
export type FinanceImport = z.infer<typeof FinanceImportSchema>;
export const FinanceImportPageSchema = pageOf(FinanceImportSchema);
export const FinanceImportListQuerySchema = pageQuery({
  kind: FinanceImportKindSchema.optional(),
  sort: sortBy(['createdAt'], '-createdAt'),
});

export const FinanceBankLineSchema = z.object({
  id: IdSchema,
  accountLabel: z.string(),
  bankReference: z.string(),
  bookedOn: IsoDateSchema,
  /** Positive = money came in. */
  amountMinor: MinorSchema,
  currency: CurrencyCodeSchema,
  balanceAfterMinor: MinorSchema.nullable(),
  counterparty: z.string().nullable(),
  description: z.string().nullable(),
  category: CashFlowCategorySchema,
  matchStatus: MatchStatusSchema,
  settlementId: IdSchema.nullable(),
  expenseId: IdSchema.nullable(),
  matchedBy: AdminStaffRefSchema.nullable(),
  matchedAt: IsoDateTimeSchema.nullable(),
  isTest: z.boolean(),
});
export type FinanceBankLine = z.infer<typeof FinanceBankLineSchema>;
export const FinanceBankLinePageSchema = pageOf(FinanceBankLineSchema);
export const FinanceBankLineListQuerySchema = pageQuery({
  accountLabel: z.string().max(64).optional(),
  matchStatus: queryList(MatchStatusSchema).optional(),
  category: queryList(CashFlowCategorySchema).optional(),
  includeTest: queryBoolean().default(false),
  ...DATE_RANGE_SHAPE,
  sort: sortBy(['bookedOn', 'amountMinor'], '-bookedOn'),
});
/** Connects a line with a payout or a booked cost, or explains why it has none. The amount never changes. */
export const FinanceMatchBankLineRequestSchema = z
  .strictObject({
    category: CashFlowCategorySchema,
    settlementId: IdSchema.nullable(),
    expenseId: IdSchema.nullable(),
    /** Needed without a settlement or an expense. */
    note: text(3, 500).optional(),
  })
  .refine((m) => m.settlementId === null || m.expenseId === null, {
    path: ['expenseId'],
    error: 'A line belongs to a settlement or to an expense',
  })
  .refine((m) => m.settlementId !== null || m.expenseId !== null || m.note !== undefined, {
    path: ['note'],
    error: 'Explain a line without settlement and expense',
  });
export type FinanceMatchBankLineRequest = z.infer<typeof FinanceMatchBankLineRequestSchema>;

// ---- tax rates for the estimate (BR-894) -------------------------------------------------------

/** Entered by a person with the source. Without a rate the estimate is null, never a guess. */
export const FinanceTaxRateSchema = z.object({
  id: IdSchema,
  countryCode: CountryCodeSchema,
  kind: TaxKindSchema,
  /** 1200 = 12 %. */
  rateBps: z.int().min(0).max(10_000),
  effectiveFrom: IsoDateSchema,
  effectiveTo: IsoDateSchema.nullable(),
  source: z.string(),
  createdBy: AdminStaffRefSchema.nullable(),
  createdAt: IsoDateTimeSchema,
});
export type FinanceTaxRate = z.infer<typeof FinanceTaxRateSchema>;
export const FinanceTaxRateListSchema = z.object({ items: z.array(FinanceTaxRateSchema) });
/** The rate before it ends on the day before. */
export const FinanceCreateTaxRateRequestSchema = z.strictObject({
  countryCode: CountryCodeSchema,
  kind: TaxKindSchema,
  rateBps: z.int().min(0).max(10_000),
  effectiveFrom: IsoDateSchema,
  /** Law, article or adviser. */
  source: text(5, 500),
});
export type FinanceCreateTaxRateRequest = z.infer<typeof FinanceCreateTaxRateRequestSchema>;

// ---- exchange rates (BR-415) -------------------------------------------------------------------

export const FinanceFxRateListQuerySchema = pageQuery({
  currency: CurrencyCodeSchema.optional(),
  ...DATE_RANGE_SHAPE,
  sort: sortBy(['rateDate'], '-rateDate'),
});
/** Decimal text with up to 10 places, so no precision is lost. */
const FxRateValueSchema = z
  .string()
  .regex(/^\d{1,10}(\.\d{1,10})?$/)
  .refine((value) => Number(value) > 0, { error: 'The rate must be above zero' });
export const FinanceFxRateSchema = z.object({
  id: IdSchema,
  rateDate: IsoDateSchema,
  currency: CurrencyCodeSchema,
  usdPerUnit: z.string(),
  source: z.string(),
  createdAt: IsoDateTimeSchema,
});
export type FinanceFxRate = z.infer<typeof FinanceFxRateSchema>;
export const FinanceFxRatePageSchema = pageOf(FinanceFxRateSchema);
/** For days without an import. A stored rate never changes, because payments were converted with it. */
export const FinanceCreateFxRateRequestSchema = z.strictObject({
  rateDate: IsoDateSchema,
  currency: CurrencyCodeSchema,
  usdPerUnit: FxRateValueSchema,
  /** Where the number comes from, for example a central bank. */
  source: text(2, 64),
});
export type FinanceCreateFxRateRequest = z.infer<typeof FinanceCreateFxRateRequestSchema>;

// ---- owner overview and cash flow (BR-890) -----------------------------------------------------

/** Sources of income. They are exclusive, so they add up to the total. */
export const FinanceRevenueSourceSchema = z.enum([
  'COINS',
  'SUBSCRIPTIONS',
  'REWARDED_ADS',
  'OTHER_ADS',
  'OTHER',
]);
export type FinanceRevenueSource = z.infer<typeof FinanceRevenueSourceSchema>;

const REPORT_QUERY_SHAPE = {
  ...ANALYTICS_FILTER_SHAPE,
  store: queryList(BillingStoreSchema).optional(),
  providerKey: z.string().max(48).optional(),
  /** Currency of the payment. Amounts stay in USD. */
  currency: queryList(CurrencyCodeSchema).optional(),
  source: queryList(FinanceRevenueSourceSchema).optional(),
} as const;

/** Verified payments of the period. net = gross - taxes - fees - refunds - chargebacks. */
export const FinanceSalesSchema = z.object({
  grossMicrosUsd: UsdMicrosSchema,
  taxesMicrosUsd: UsdMicrosSchema,
  feesMicrosUsd: UsdMicrosSchema,
  refundsMicrosUsd: UsdMicrosSchema,
  chargebacksMicrosUsd: UsdMicrosSchema,
  netMicrosUsd: UsdMicrosSchema,
});
export type FinanceSales = z.infer<typeof FinanceSalesSchema>;

/** Confirmed income of one period. Payments count when they were captured, advertising when the network finalized it. */
const ConfirmedIncomeSchema = z.object({
  grossMicrosUsd: UsdMicrosSchema,
  netMicrosUsd: UsdMicrosSchema,
});
export const FinanceOwnerOverviewQuerySchema = z.object(REPORT_QUERY_SHAPE);

/**
 * First page of the owner. `confirmed` and `estimated` never share a number. A null means that the source is missing or
 * not connected, as `status` says; it is never shown as zero.
 */
export const FinanceOwnerOverviewSchema = z.object({
  meta: AnalyticsMetaSchema,
  /** Today, yesterday, this week, month and year in `meta.timeZone`, whatever the filter dates are. */
  confirmedByPeriod: z.object({
    today: ConfirmedIncomeSchema,
    yesterday: ConfirmedIncomeSchema,
    thisWeek: ConfirmedIncomeSchema,
    thisMonth: ConfirmedIncomeSchema,
    thisYear: ConfirmedIncomeSchema,
  }),
  /** The filtered period. */
  confirmed: z.object({
    sales: FinanceSalesSchema,
    sources: z.array(
      z.object({
        source: FinanceRevenueSourceSchema,
        netMicrosUsd: UsdMicrosSchema.nullable(),
        status: MetricStatusSchema,
      }),
    ),
    /** Captured payments that the providers still hold. */
    pendingSettlementMicrosUsd: UsdMicrosSchema,
    settledMicrosUsd: UsdMicrosSchema,
    expenses: z.object({
      aiProduction: UsdMicrosSchema,
      storageAndDelivery: UsdMicrosSchema,
      marketing: UsdMicrosSchema,
      operating: UsdMicrosSchema,
    }),
    /** Net income - booked expenses. Null while a cost of the period has no invoice; see `estimated`. */
    operatingProfitMicrosUsd: UsdMicrosSchema.nullable(),
    /** From the bank statement. Null without an import for the period. */
    cashIn: UsdMicrosSchema.nullable(),
    cashOut: UsdMicrosSchema.nullable(),
  }),
  estimated: z.object({
    /** Earnings that the networks have not finalized yet. */
    advertising: MetricUsdEstimateSchema.nullable(),
    /** Part of it from rewarded ads. */
    rewardedAdvertising: MetricUsdEstimateSchema.nullable(),
    advertisingStatus: MetricStatusSchema,
    /** Costs without an invoice. */
    openExpenses: MetricUsdEstimateSchema.nullable(),
    /** Null without tax rates (listTaxRates). Not a tax return. */
    taxLiability: MetricUsdEstimateSchema.nullable(),
    operatingProfit: MetricUsdEstimateSchema.nullable(),
  }),
  /** Work that waits: differences, overdue payouts, unmatched bank lines, open disputes. */
  attention: z.array(z.object({ kind: z.string(), count, path: z.string() })),
});
export type FinanceOwnerOverview = z.infer<typeof FinanceOwnerOverviewSchema>;

export const FinanceCashFlowQuerySchema = z.object({
  ...DATE_RANGE_SHAPE,
  timeZone: ANALYTICS_FILTER_SHAPE.timeZone,
  granularity: AnalyticsGranularitySchema.default('MONTH'),
  accountLabel: z.string().max(64).optional(),
  includeTest: queryBoolean().default(false),
});
/** Money that moved on the bank accounts, from imported statements only. Payouts that are due are a forecast next to it. */
export const FinanceCashFlowReportSchema = z.object({
  meta: AnalyticsMetaSchema,
  status: MetricStatusSchema,
  points: z.array(
    z.object({
      date: IsoDateSchema,
      inMicrosUsd: UsdMicrosSchema,
      outMicrosUsd: UsdMicrosSchema,
      categories: z.array(z.object({ category: CashFlowCategorySchema, amountMicrosUsd: UsdMicrosSchema })),
      isPartial: z.boolean(),
    }),
  ),
  /** Last balance on a statement, per account. */
  balances: z.array(z.object({ accountLabel: z.string(), balance: MoneySchema, bookedOn: IsoDateSchema })),
  expectedPayouts: z.array(
    z.object({ sourceKey: z.string(), expectedOn: IsoDateSchema.nullable(), estimate: MoneySchema }),
  ),
});
export type FinanceCashFlowReport = z.infer<typeof FinanceCashFlowReportSchema>;
// ---- revenue (A24) -----------------------------------------------------------------------------

export const FinanceRevenueQuerySchema = z.object({
  ...REPORT_QUERY_SHAPE,
  granularity: AnalyticsGranularitySchema.default('DAY'),
});

export const FinanceRevenueReportSchema = z.object({
  meta: AnalyticsMetaSchema,
  /** Cash that came in. */
  measured: z.object({
    total: FinanceSalesSchema,
    coins: FinanceSalesSchema,
    subscriptions: FinanceSalesSchema,
    /** Finalized earnings of the networks. Not a part of `total`. Null = nothing finalized for the period. */
    adsConfirmedMicrosUsd: UsdMicrosSchema.nullable(),
    /** Purchased coins that were spent: the recognized coin revenue (BR-311). Not a part of `total`. */
    recognizedCoinsMicrosUsd: UsdMicrosSchema,
  }),
  estimated: z.object({
    /** Earnings of days that are not finalized. Never added to a measured value (BR-890). */
    ads: MetricUsdEstimateSchema.nullable(),
    adsStatus: MetricStatusSchema,
  }),
  points: z.array(
    z.object({
      date: IsoDateSchema,
      coinsNetMicrosUsd: UsdMicrosSchema,
      subscriptionsNetMicrosUsd: UsdMicrosSchema,
      refundsMicrosUsd: UsdMicrosSchema,
      recognizedCoinsMicrosUsd: UsdMicrosSchema,
      confirmedAdsMicrosUsd: UsdMicrosSchema.nullable(),
      /** Estimate. Null without a report of the networks. */
      estimatedAdsMicrosUsd: UsdMicrosSchema.nullable(),
      isPartial: z.boolean(),
    }),
  ),
  /** Payments without a rate of the day. They are missing in the totals until a rate exists. */
  unconvertedPayments: count,
});
export type FinanceRevenueReport = z.infer<typeof FinanceRevenueReportSchema>;

export const FinanceRevenueBreakdownQuerySchema = z.object({
  ...REPORT_QUERY_SHAPE,
  /** SERIES, EPISODE and LANGUAGE split the revenue that is attributed to titles (BR-315), the others payments. */
  dimension: z.enum([
    'STORE',
    'PROVIDER',
    'PAYMENT_METHOD',
    'CURRENCY',
    'PLATFORM',
    'COUNTRY',
    'PRODUCT',
    'SERIES',
    'EPISODE',
    'LANGUAGE',
  ]),
  limit: queryInt(1, 250).default(50),
});
/** Largest first. */
export const FinanceRevenueBreakdownSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('SALES'),
    meta: AnalyticsMetaSchema,
    rows: z.array(z.object({ key: z.string(), label: z.string(), sales: FinanceSalesSchema })),
  }),
  z.object({
    kind: z.literal('ATTRIBUTED'),
    meta: AnalyticsMetaSchema,
    rows: z.array(z.object({ key: z.string(), label: z.string(), revenue: AnalyticsTitleRevenueSchema })),
  }),
]);
export type FinanceRevenueBreakdown = z.infer<typeof FinanceRevenueBreakdownSchema>;

// ---- expenses (A25) ----------------------------------------------------------------------------

export const FinanceExpenseReportQuerySchema = z.object({
  ...DATE_RANGE_SHAPE,
  timeZone: ANALYTICS_FILTER_SHAPE.timeZone,
  granularity: AnalyticsGranularitySchema.default('MONTH'),
  seriesId: IdSchema.optional(),
  includeTest: queryBoolean().default(false),
});
const ExpenseTotalSchema = z.object({ category: ExpenseCategorySchema, amountMicrosUsd: UsdMicrosSchema });
/** AI cost by provider, model, task, title or language: analytics.getProductionReport. */
export const FinanceExpenseReportSchema = z.object({
  meta: AnalyticsMetaSchema,
  /** Invoices and settled AI cost lines. */
  measured: z.array(ExpenseTotalSchema),
  /** Costs without an invoice yet: usage x list price, or a recorded estimate. Never added to `measured`. */
  estimated: z.array(z.object({ category: ExpenseCategorySchema, estimate: MetricUsdEstimateSchema })),
  points: z.array(
    z.object({
      date: IsoDateSchema,
      measured: z.array(ExpenseTotalSchema),
      estimated: z.array(ExpenseTotalSchema),
      /** BR-1208, for episodes published in the interval. */
      costPerFinishedMinuteMicrosUsd: UsdMicrosSchema.nullable(),
      isPartial: z.boolean(),
    }),
  ),
});
export type FinanceExpenseReport = z.infer<typeof FinanceExpenseReportSchema>;

export const FinanceExpenseRecordListQuerySchema = pageQuery({
  category: queryList(ExpenseCategorySchema).optional(),
  source: ExpenseSourceSchema.optional(),
  basis: MetricBasisSchema.optional(),
  seriesId: IdSchema.optional(),
  projectId: IdSchema.optional(),
  includeTest: queryBoolean().default(false),
  /** Window of `incurredOn`. */
  ...DATE_RANGE_SHAPE,
  sort: sortBy(['incurredOn', 'usdMicros'], '-incurredOn'),
});
/** Append-only. A mistake is corrected with a reversal and a new record. */
export const FinanceExpenseRecordSchema = z.object({
  id: IdSchema,
  category: ExpenseCategorySchema,
  source: ExpenseSourceSchema,
  vendor: z.string(),
  description: z.string().nullable(),
  incurredOn: IsoDateSchema,
  periodStart: IsoDateSchema.nullable(),
  periodEnd: IsoDateSchema.nullable(),
  /** Negative for a reversal. */
  amount: MoneySchema,
  usdMicros: UsdMicrosSchema,
  basis: MetricBasisSchema,
  projectId: IdSchema.nullable(),
  seriesId: IdSchema.nullable(),
  episodeId: IdSchema.nullable(),
  countryCode: CountryCodeSchema.nullable(),
  languageCode: LanguageCodeSchema.nullable(),
  invoiceRef: z.string().nullable(),
  documentAssetId: IdSchema.nullable(),
  reversesId: IdSchema.nullable(),
  reversedById: IdSchema.nullable(),
  createdBy: AdminStaffRefSchema.nullable(),
  isTest: z.boolean(),
  createdAt: IsoDateTimeSchema,
});
export type FinanceExpenseRecord = z.infer<typeof FinanceExpenseRecordSchema>;
export const FinanceExpenseRecordPageSchema = pageOf(FinanceExpenseRecordSchema);

/** The server converts to USD with the rate of `incurredOn`. Marketing spend is recorded in the marketing domain. */
export const FinanceCreateExpenseRequestSchema = z
  .strictObject({
    category: ExpenseCategorySchema.exclude(['MARKETING_ADS', 'MARKETING_OTHER']),
    vendor: text(1, 100),
    description: text(0, 500).nullable().optional(),
    incurredOn: IsoDateSchema,
    /** Service period of the invoice. */
    periodStart: IsoDateSchema.nullable().optional(),
    periodEnd: IsoDateSchema.nullable().optional(),
    amountMinor: z.int().min(1).max(100_000_000_000),
    currency: CurrencyCodeSchema,
    /** ESTIMATED until the invoice arrives; then reverse it and record the invoice as MEASURED. */
    basis: MetricBasisSchema.exclude(['PROJECTED']),
    projectId: IdSchema.nullable().optional(),
    seriesId: IdSchema.nullable().optional(),
    episodeId: IdSchema.nullable().optional(),
    countryCode: CountryCodeSchema.nullable().optional(),
    languageCode: LanguageCodeSchema.nullable().optional(),
    invoiceRef: text(1, 200).nullable().optional(),
    /** Uploaded invoice. */
    documentAssetId: IdSchema.nullable().optional(),
  })
  .refine((r) => !r.periodStart || !r.periodEnd || r.periodEnd >= r.periodStart, {
    path: ['periodEnd'],
    error: 'The period must not end before it starts',
  });
export type FinanceCreateExpenseRequest = z.infer<typeof FinanceCreateExpenseRequestSchema>;

export const FinanceReverseExpenseRequestSchema = z.strictObject({ reasonText: text(10, 500) });
export type FinanceReverseExpenseRequest = z.infer<typeof FinanceReverseExpenseRequestSchema>;

// ---- profitability (A26) -----------------------------------------------------------------------

export const FinanceProfitabilityQuerySchema = z.object(ANALYTICS_FILTER_SHAPE);

/**
 * Every figure of this report is an estimate: it allocates plans, advertising and shared costs to titles. Revenue is
 * confirmed revenue only; advertising that the networks have not finalized is not in it.
 */
export const FinanceProfitabilityReportSchema = z.object({
  meta: AnalyticsMetaSchema,
  basis: z.literal('ESTIMATED'),
  netRevenueMicrosUsd: UsdMicrosSchema,
  costs: z.array(ExpenseTotalSchema),
  grossMarginMicrosUsd: UsdMicrosSchema,
  /** Null while there is no revenue. */
  grossMarginRatio: z.number().nullable(),
  operatingProfitMicrosUsd: UsdMicrosSchema,
  series: z.array(
    z.object({
      seriesId: IdSchema,
      title: z.string(),
      revenueMicrosUsd: UsdMicrosSchema,
      productionCostMicrosUsd: UsdMicrosSchema,
      deliveryCostMicrosUsd: UsdMicrosSchema,
      marginMicrosUsd: UsdMicrosSchema,
      /** Episodes at the current revenue per episode until production is paid back. Null = not foreseeable. */
      episodesToPayback: z.number().nullable(),
    }),
  ),
  languages: z.array(
    z.object({
      languageCode: LanguageCodeSchema,
      revenueMicrosUsd: UsdMicrosSchema,
      localizationCostMicrosUsd: UsdMicrosSchema,
    }),
  ),
  /** Allocation rules, exchange rate source, breakage policy and sources that are missing. */
  assumptions: z.array(z.object({ key: z.string(), text: z.string(), isPending: z.boolean() })),
});
export type FinanceProfitabilityReport = z.infer<typeof FinanceProfitabilityReportSchema>;
