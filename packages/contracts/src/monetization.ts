/**
 * Coin store, plans, checkout, store purchases, subscriptions, purchase history.
 * Schemas for routes/monetization.routes.ts. Name prefixes: Product*, Plan*, Checkout*, Purchase*, Subscription*, Premium*. Conventions: README.md.
 *
 * Apps sell through Apple and Google, the web through the payment providers that are configured for the country: Stripe or
 * the hosted page of a bank (BR-400, BR-417). Card data never reaches this API. Coins and plans appear after
 * the server verified the purchase itself (BR-401); what a client reports only starts that check. The platform of a call
 * is the X-Client-Platform header, the region is decided by the server.
 */
import { z } from 'zod';
import {
  CoinsSchema,
  IdSchema,
  InternalPathSchema,
  IsoDateTimeSchema,
  MoneySchema,
  UrlSchema,
  pageOf,
  text,
} from './common';
import {
  BillingStoreSchema,
  CheckoutStatusSchema,
  EntitlementSourceSchema,
  EntitlementStateSchema,
  PaymentKindSchema,
  PaymentMethodKindSchema,
  PaymentStatusSchema,
  PlanAdExperienceSchema,
  PlanContentAccessSchema,
  PlanPeriodSchema,
  PlanTierSchema,
  RefundStatusSchema,
} from './generated/enums';
import { WalletSchema } from './wallet';

// ---- products ----------------------------------------------------------------------------------

/**
 * Can this person buy here now? Everything but AVAILABLE comes with an empty list.
 *   AWAITING_CONFIGURATION  the store or the payment provider is not connected yet
 *   SWITCHED_OFF            payment kill switch
 *   NOT_IN_REGION           "Coins aren't available in your region yet"
 *   ADULT_REQUIRED          web purchases need an adult account (BR-409)
 *   WALLET_FROZEN           the wallet is under review (coin packs only)
 *   BLOCKED                 web purchases are blocked on this account (BR-713, BR-720)
 */
export const ProductAvailabilitySchema = z.enum([
  'AVAILABLE',
  'AWAITING_CONFIGURATION',
  'SWITCHED_OFF',
  'NOT_IN_REGION',
  'ADULT_REQUIRED',
  'WALLET_FROZEN',
  'BLOCKED',
]);
export type ProductAvailability = z.infer<typeof ProductAvailabilitySchema>;

/** How to buy on the caller's platform. In apps the price text comes from the store itself (BR-411). */
export const ProductOfferSchema = z.discriminatedUnion('store', [
  z.object({ store: z.literal('APPLE'), storeProductId: z.string() }),
  z.object({
    store: z.literal('GOOGLE'),
    storeProductId: z.string(),
    /** Subscriptions only. */
    basePlanId: z.string().nullable(),
    offerId: z.string().nullable(),
  }),
  z.object({
    store: z.literal('WEB'),
    price: MoneySchema,
    /** Crossed-out earlier price of a discount. */
    compareAt: MoneySchema.nullable(),
    taxInclusive: z.boolean(),
  }),
]);
export type ProductOffer = z.infer<typeof ProductOfferSchema>;

/**
 * Ids the app attaches to a store purchase, so that it is credited to the right account even when the app dies in between
 * (BR-404). They identify the caller only to DASTOVIA and hold no personal data.
 */
export const ProductAccountBindingSchema = z.discriminatedUnion('store', [
  z.object({ store: z.literal('APPLE'), appAccountToken: IdSchema }),
  z.object({ store: z.literal('GOOGLE'), obfuscatedAccountId: z.string().max(64) }),
]);
export type ProductAccountBinding = z.infer<typeof ProductAccountBindingSchema>;

/** One way to pay on the web, best first. `key` goes back with the checkout. */
export const ProductPaymentOptionSchema = z.object({
  key: z.string(),
  name: z.string(),
  /** Logos to show, for example VISA, MASTERCARD, ELCARD. */
  methods: z.array(PaymentMethodKindSchema),
  /** False = cannot be used for a plan that renews. */
  supportsRenewal: z.boolean(),
  /** Sandbox: pays with test cards and credits test coins only. */
  isTestMode: z.boolean(),
});
export type ProductPaymentOption = z.infer<typeof ProductPaymentOptionSchema>;

/**
 * Price, period, date of the first charge and how to cancel, shown before a plan that renews is bought. `version` goes
 * back with the checkout as the consent (BR-626).
 */
export const ProductRenewalTermsSchema = z.object({ version: z.string(), text: z.string() });
export type ProductRenewalTerms = z.infer<typeof ProductRenewalTermsSchema>;

/** Unticked checkbox for EU web customers (BR-410). `version` goes back with the checkout. */
export const ProductWithdrawalTextSchema = z.object({ version: z.string(), text: z.string() });
export type ProductWithdrawalText = z.infer<typeof ProductWithdrawalTextSchema>;

const STORE_SHAPE = {
  availability: ProductAvailabilitySchema,
  /** Null on the web and for guests. */
  accountBinding: ProductAccountBindingSchema.nullable(),
  /** Web only; empty in apps. */
  paymentOptions: z.array(ProductPaymentOptionSchema),
  /** Null = no acknowledgement is needed. */
  withdrawalText: ProductWithdrawalTextSchema.nullable(),
} as const;

export const ProductCoinPackSchema = z.object({
  id: IdSchema,
  /** Everything that is credited, always as purchased coins (BR-303). */
  coins: z.int().min(1),
  /** Part of `coins` shown as "+50 bonus"; 0 = no such label. */
  bonusCoins: CoinsSchema,
  /** Listed only while the account is eligible (BR-408). */
  isFirstPurchaseOffer: z.boolean(),
  offer: ProductOfferSchema,
});
export type ProductCoinPack = z.infer<typeof ProductCoinPackSchema>;

export const ProductCoinPackListSchema = z.object({ ...STORE_SHAPE, items: z.array(ProductCoinPackSchema) });
export type ProductCoinPackList = z.infer<typeof ProductCoinPackListSchema>;

// ---- plans -------------------------------------------------------------------------------------

export const PlanBenefitsSchema = z.object({
  /** FREE_ONLY, the SELECTED titles of the plan, STANDARD (all but premium-only titles) or ALL (BR-601). */
  contentAccess: PlanContentAccessSchema,
  adExperience: PlanAdExperienceSchema,
  earlyAccess: z.boolean(),
  maxQualityHeight: z.int(),
  /** Streams at the same time. */
  maxStreams: z.int().min(1),
  maxDevices: z.int().min(1),
  /** The plan includes downloads. Offer them only where the app has the feature. */
  downloadsAllowed: z.boolean(),
});
export type PlanBenefits = z.infer<typeof PlanBenefitsSchema>;

export const PlanSchema = z.object({
  id: IdSchema,
  tier: PlanTierSchema,
  name: z.string(),
  description: z.string().nullable(),
  /** Additional benefits in words, one line each. */
  extraBenefits: z.array(z.string()),
  period: PlanPeriodSchema,
  /** Length of a CUSTOM period or a pass. */
  periodDays: z.int().min(1).nullable(),
  /** False = a pass that ends by itself. */
  isAutoRenewing: z.boolean(),
  /** Always 0 on the web (BR-607). In apps the store decides who gets one. */
  trialDays: z.int().min(0),
  /** Days of access while a failed renewal is tried again. */
  graceDays: z.int().min(0),
  benefits: PlanBenefitsSchema,
  /** Coins per paid period (BR-601). */
  monthlyBonusCoins: CoinsSchema,
  /** Null for the FREE plan, which everybody has. */
  offer: ProductOfferSchema.nullable(),
});
export type Plan = z.infer<typeof PlanSchema>;

export const PlanListSchema = z.object({
  ...STORE_SHAPE,
  renewalTerms: ProductRenewalTermsSchema.nullable(),
  items: z.array(PlanSchema),
});
export type PlanList = z.infer<typeof PlanListSchema>;

// ---- premium state -----------------------------------------------------------------------------

export const PremiumEntitlementSchema = z.object({
  id: IdSchema,
  source: EntitlementSourceSchema,
  /** Access only in ACTIVE and GRACE (BR-603). Cancelled = ACTIVE with `autoRenew` false. */
  state: EntitlementStateSchema,
  tier: PlanTierSchema,
  /** The plan of this entitlement, to match it against /store/plans; null for promotions and gifts without a plan. */
  planId: IdSchema.nullable(),
  planName: z.string().nullable(),
  /** Where it was bought; null for promotions and gifts from support. */
  store: BillingStoreSchema.nullable(),
  /**
   * The bank gateway of a web subscription: equals the `key` of a ProductPaymentOption, so the client preselects it when the
   * viewer pays again in GRACE or ON_HOLD (another gateway cannot take over the subscription). Null for the stores, Stripe,
   * promotions and gifts.
   */
  providerKey: z.string().max(48).nullable(),
  autoRenew: z.boolean(),
  isTrial: z.boolean(),
  startsAt: IsoDateTimeSchema,
  periodEnd: IsoDateTimeSchema,
  graceEndsAt: IsoDateTimeSchema.nullable(),
  pausedUntil: IsoDateTimeSchema.nullable(),
  accessUntil: IsoDateTimeSchema.nullable(),
  /** Set for subscriptions; those bought on the web are managed with the /subscriptions/web routes. */
  subscriptionId: IdSchema.nullable(),
  /** Plan that starts at `periodEnd` after a downgrade (BR-613). */
  nextPlanName: z.string().nullable(),
  /** Subscription page of the store; null = manage it on the web or in the StoreKit sheet. */
  manageUrl: UrlSchema.nullable(),
});
export type PremiumEntitlement = z.infer<typeof PremiumEntitlementSchema>;

/**
 * All sources together (BR-610). Before any purchase the client warns when an item with `autoRenew` is ACTIVE or in GRACE
 * and names its store (BR-611).
 */
export const PremiumOverviewSchema = z.object({
  isActive: z.boolean(),
  accessUntil: IsoDateTimeSchema.nullable(),
  /** The best active plan; FREE without one. */
  tier: PlanTierSchema,
  /** What applies now: the union of the active plans, or the benefits of the FREE plan. */
  benefits: PlanBenefitsSchema,
  items: z.array(PremiumEntitlementSchema),
});
export type PremiumOverview = z.infer<typeof PremiumOverviewSchema>;

// ---- payments ----------------------------------------------------------------------------------

/** A payment as its owner sees it. Store fees and net amounts are never sent to viewers. */
export const PurchaseSchema = z.object({
  id: IdSchema,
  store: BillingStoreSchema,
  kind: PaymentKindSchema,
  /** PENDING until the provider confirmed the money (BR-407); coins and Premium come with COMPLETED. */
  status: PaymentStatusSchema,
  coins: CoinsSchema,
  planName: z.string().nullable(),
  gross: MoneySchema,
  /** Included in `gross`. */
  tax: MoneySchema,
  /** Sandbox purchase: credits test coins only. */
  isTest: z.boolean(),
  purchasedAt: IsoDateTimeSchema,
  refundStatus: RefundStatusSchema.nullable(),
  /** End of the automatic web refund (BR-723); null when it is not or no longer possible. */
  refundableUntil: IsoDateTimeSchema.nullable(),
  /** Refund page of Apple or Google, who decide about their own sales (BR-724). */
  storeRefundUrl: UrlSchema.nullable(),
});
export type Purchase = z.infer<typeof PurchaseSchema>;

export const PurchasePageSchema = pageOf(PurchaseSchema);
export type PurchasePage = z.infer<typeof PurchasePageSchema>;

/** Full lot only, therefore no amount. */
export const PurchaseRefundRequestSchema = z.strictObject({ reason: text(1, 1000).optional() });
export type PurchaseRefundRequest = z.infer<typeof PurchaseRefundRequestSchema>;

export const PurchaseRefundResultSchema = z.object({ payment: PurchaseSchema, wallet: WalletSchema });
export type PurchaseRefundResult = z.infer<typeof PurchaseRefundResultSchema>;

// ---- web checkout ------------------------------------------------------------------------------

const WEB_CHECKOUT_SHAPE = {
  /** `key` of a payment option. Absent = the gateway of the plan when paying it again in GRACE or ON_HOLD, otherwise the first one. */
  paymentOption: z.string().min(1).max(48).optional(),
  /** `version` of the ticked withdrawal text. Missing although needed: WITHDRAWAL_ACK_REQUIRED. */
  withdrawalTextVersion: z.string().min(1).max(16).optional(),
  /** Page to return to, with `?checkout={id}` added. */
  returnPath: InternalPathSchema.optional(),
} as const;

export const CheckoutCoinPackRequestSchema = z.strictObject({ productId: IdSchema, ...WEB_CHECKOUT_SHAPE });
export type CheckoutCoinPackRequest = z.infer<typeof CheckoutCoinPackRequestSchema>;

export const CheckoutSubscriptionRequestSchema = z.strictObject({
  planId: IdSchema,
  ...WEB_CHECKOUT_SHAPE,
  /** `version` of the accepted renewal terms. Missing for a plan that renews: RENEWAL_CONSENT_REQUIRED. */
  renewalTermsVersion: z.string().min(1).max(16).optional(),
  /**
   * `quotedAt` of `previewPlanChange`. Needed when the purchase replaces a running web plan of this account; without it, or
   * when the quote is too old, the answer is CONFLICT. Nobody can hold two renewing web plans (BR-611).
   */
  planChangeQuotedAt: IsoDateTimeSchema.optional(),
  /** "Buy anyway" although a subscription of an app store still renews. Without it the answer is CONFLICT (BR-611). */
  acceptDoubleBilling: z.boolean().default(false),
});
export type CheckoutSubscriptionRequest = z.infer<typeof CheckoutSubscriptionRequestSchema>;

/**
 * Page of the payment provider; DASTOVIA never sees card data. Coming back proves nothing: poll `monetization.getCheckout`
 * until it is COMPLETED.
 */
export const CheckoutSessionSchema = z.object({
  id: IdSchema,
  url: UrlSchema,
  /** Null = open `url`. Some banks expect a form: POST these hidden fields to `url`. */
  formFields: z.record(z.string(), z.string()).nullable(),
  expiresAt: IsoDateTimeSchema,
});
export type CheckoutSession = z.infer<typeof CheckoutSessionSchema>;

/** COMPLETED only after the server verified the payment at the provider (BR-401). */
export const CheckoutStateSchema = z.object({
  id: IdSchema,
  status: CheckoutStatusSchema,
  /** Set when COMPLETED. */
  payment: PurchaseSchema.nullable(),
  /** Reason in a form that can be shown: `DECLINED`, `THREE_DS_FAILED`, `TIMEOUT`, `PROVIDER_ERROR`. */
  failureCode: z.enum(['DECLINED', 'THREE_DS_FAILED', 'TIMEOUT', 'PROVIDER_ERROR']).nullable(),
  expiresAt: IsoDateTimeSchema,
});
export type CheckoutState = z.infer<typeof CheckoutStateSchema>;

// ---- store purchases ---------------------------------------------------------------------------

/** JWS of a StoreKit 2 transaction, exactly as the device received it. */
const signedTransaction = z
  .string()
  .max(20_000)
  .regex(/^[\w-]+\.[\w-]+\.[\w-]+$/);

const googlePurchase = z.strictObject({
  storeProductId: z.string().min(1).max(200),
  purchaseToken: z.string().min(1).max(512),
});

export const PurchaseAppleRequestSchema = z.strictObject({ signedTransaction });
export type PurchaseAppleRequest = z.infer<typeof PurchaseAppleRequestSchema>;

export const PurchaseGoogleRequestSchema = googlePurchase;
export type PurchaseGoogleRequest = z.infer<typeof PurchaseGoogleRequestSchema>;

/**
 * COMPLETED               verified and credited, now or by an earlier call for the same transaction (BR-403)
 * PENDING                 the store has not got the money yet; a notification finishes it later (BR-407, BR-602)
 * CREDITED_OTHER_ACCOUNT  the purchase belongs to another DASTOVIA account and went there (BR-404)
 * The app finishes an Apple transaction on every answer but PENDING. Google purchases are acknowledged or consumed by the
 * server (BR-406).
 */
export const PurchaseVerificationSchema = z.object({
  status: z.enum(['COMPLETED', 'PENDING', 'CREDITED_OTHER_ACCOUNT']),
  /** Null for CREDITED_OTHER_ACCOUNT. */
  payment: PurchaseSchema.nullable(),
  wallet: WalletSchema,
  premium: PremiumOverviewSchema,
});
export type PurchaseVerification = z.infer<typeof PurchaseVerificationSchema>;

/** What the store on this device still knows. On the web the server asks the payment provider itself. */
export const PurchaseRestoreRequestSchema = z.discriminatedUnion('store', [
  z.strictObject({
    store: z.literal('APPLE'),
    signedTransactions: z.array(signedTransaction).max(100),
  }),
  z.strictObject({ store: z.literal('GOOGLE'), purchases: z.array(googlePurchase).max(100) }),
  z.strictObject({ store: z.literal('WEB') }),
]);
export type PurchaseRestoreRequest = z.infer<typeof PurchaseRestoreRequestSchema>;

export const PurchaseRestoreResultSchema = z.object({
  restoredCount: z.int().min(0),
  /** A subscription moved here from another account (BR-624). */
  wasTransferred: z.boolean(),
  wallet: WalletSchema,
  premium: PremiumOverviewSchema,
});
export type PurchaseRestoreResult = z.infer<typeof PurchaseRestoreResultSchema>;

// ---- web subscriptions -------------------------------------------------------------------------

export const SubscriptionPlanChangeQuerySchema = z.object({ planId: IdSchema });
export type SubscriptionPlanChangeQuery = z.infer<typeof SubscriptionPlanChangeQuerySchema>;

/**
 * What a change costs, shown before the person confirms (BR-613).
 *
 * NOW: a higher plan, or a longer period of the same one. Buy it with `createSubscriptionCheckout`: the full price is due,
 * and the unused part of the old period comes back as extra days of the new plan, converted by value and not day by day.
 * PERIOD_END: everything else, also a plan in another currency. Confirm with `changePlan`; nothing is due now.
 */
export const SubscriptionPlanChangePreviewSchema = z.object({
  starts: z.enum(['NOW', 'PERIOD_END']),
  effectiveAt: IsoDateTimeSchema,
  /** Full price of the new plan, or 0 with PERIOD_END. */
  dueNow: MoneySchema,
  /** Unused part of what the old period cost, or 0 with PERIOD_END. */
  credit: MoneySchema,
  /** Days that `credit` buys at the price of the new plan, rounded down. */
  extraDays: z.int().min(0),
  /** Amount and time of the first renewal of the new plan. */
  renewalPrice: MoneySchema,
  renewsAt: IsoDateTimeSchema,
  /** The credit was computed for this instant. Send it along, so that the result is the one shown. */
  quotedAt: IsoDateTimeSchema,
});
export type SubscriptionPlanChangePreview = z.infer<typeof SubscriptionPlanChangePreviewSchema>;

/** Only for a preview that says PERIOD_END. */
export const SubscriptionPlanChangeRequestSchema = z.strictObject({
  planId: IdSchema,
  quotedAt: IsoDateTimeSchema,
  /** `version` of the accepted renewal terms: the next charges have another amount (BR-626). */
  renewalTermsVersion: z.string().min(1).max(16),
});
export type SubscriptionPlanChangeRequest = z.infer<typeof SubscriptionPlanChangeRequestSchema>;

/** Page of the payment provider to change the card and see invoices. */
export const SubscriptionPortalSchema = z.object({ url: UrlSchema });
export type SubscriptionPortal = z.infer<typeof SubscriptionPortalSchema>;
