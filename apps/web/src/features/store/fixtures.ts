import type {
  CheckoutState,
  Plan,
  PlanList,
  PremiumEntitlement,
  PremiumOverview,
  ProductCoinPack,
  ProductCoinPackList,
  ProductPaymentOption,
  Purchase,
  Wallet,
} from '@platform/contracts';

/** Answers of the money routes for the tests of these folders. No page imports this file. */
const uuid = (n: number) => `0192f0c1-0000-7000-8000-${String(n).padStart(12, '0')}`;
const som = (amount: number) => ({ amountMinor: amount * 100, currency: 'KGS' });

export const wallet = (balance: number, change: Partial<Wallet> = {}): Wallet => ({
  status: 'ACTIVE',
  balance,
  purchased: balance,
  bonus: 0,
  test: 0,
  debt: 0,
  nextExpiry: null,
  ...change,
});

export const pack = (n: number, coins: number, price: number, change: Partial<ProductCoinPack> = {}) => ({
  id: uuid(100 + n),
  coins,
  bonusCoins: 0,
  isFirstPurchaseOffer: false,
  offer: { store: 'WEB' as const, price: som(price), compareAt: null, taxInclusive: true },
  ...change,
});

export const option = (change: Partial<ProductPaymentOption> = {}): ProductPaymentOption => ({
  key: 'freedom',
  name: 'Freedom Pay',
  methods: ['VISA', 'MASTERCARD', 'ELCARD'],
  supportsRenewal: true,
  isTestMode: false,
  ...change,
});

export const PACKS = [pack(1, 100, 99), pack(2, 550, 449, { bonusCoins: 50 }), pack(3, 1200, 899)];

export const packList = (change: Partial<ProductCoinPackList> = {}): ProductCoinPackList => ({
  availability: 'AVAILABLE',
  accountBinding: null,
  paymentOptions: [option()],
  withdrawalText: { version: '1', text: 'I want the coins now and lose my right of withdrawal.' },
  items: PACKS,
  ...change,
});

/** What the API answers while no payment provider is connected. */
export const noProvider = (): Pick<ProductCoinPackList, 'availability' | 'paymentOptions'> => ({
  availability: 'AWAITING_CONFIGURATION',
  paymentOptions: [],
});

export const plan = (n: number, name: string, price: number, change: Partial<Plan> = {}): Plan => ({
  id: uuid(200 + n),
  tier: 'STANDARD',
  name,
  description: null,
  extraBenefits: [],
  period: 'MONTHLY',
  periodDays: 30,
  isAutoRenewing: true,
  trialDays: 0,
  graceDays: 3,
  benefits: {
    contentAccess: 'ALL',
    adExperience: 'AD_FREE',
    earlyAccess: false,
    maxQualityHeight: 1080,
    maxStreams: 2,
    maxDevices: 4,
    downloadsAllowed: false,
  },
  monthlyBonusCoins: 0,
  offer: { store: 'WEB', price: som(price), compareAt: null, taxInclusive: true },
  ...change,
});

export const PLANS = [plan(1, 'Basic', 199, { tier: 'BASIC' }), plan(2, 'Premium', 399, { tier: 'PREMIUM' })];

export const planList = (change: Partial<PlanList> = {}): PlanList => ({
  availability: 'AVAILABLE',
  accountBinding: null,
  paymentOptions: [option()],
  withdrawalText: null,
  renewalTerms: { version: '3', text: 'Charged every month on the day you subscribed.' },
  items: PLANS,
  ...change,
});

export const entitlement = (change: Partial<PremiumEntitlement> = {}): PremiumEntitlement => ({
  id: uuid(300),
  source: 'SUBSCRIPTION',
  state: 'ACTIVE',
  tier: 'BASIC',
  planId: PLANS[0]!.id,
  providerKey: 'freedom',
  planName: 'Basic',
  store: 'GATEWAY',
  autoRenew: true,
  isTrial: false,
  startsAt: '2026-12-01T09:00:00.000Z',
  periodEnd: '2026-12-31T09:00:00.000Z',
  graceEndsAt: null,
  pausedUntil: null,
  accessUntil: '2026-12-31T09:00:00.000Z',
  subscriptionId: uuid(400),
  nextPlanName: null,
  manageUrl: null,
  ...change,
});

export const overview = (items: PremiumEntitlement[] = []): PremiumOverview => ({
  isActive: items.some((item) => item.state === 'ACTIVE' || item.state === 'GRACE'),
  accessUntil: items[0]?.accessUntil ?? null,
  tier: items[0]?.tier ?? 'FREE',
  benefits: PLANS[0]!.benefits,
  items,
});

export const purchase = (change: Partial<Purchase> = {}): Purchase => ({
  id: uuid(500),
  store: 'GATEWAY',
  kind: 'COIN_PACK',
  status: 'COMPLETED',
  coins: 550,
  planName: null,
  gross: som(449),
  tax: som(54),
  isTest: true,
  purchasedAt: '2026-12-17T18:30:00.000Z',
  refundStatus: null,
  refundableUntil: null,
  storeRefundUrl: null,
  ...change,
});

export const CHECKOUT_ID = uuid(600);

export const checkout = (change: Partial<CheckoutState> = {}): CheckoutState => ({
  id: CHECKOUT_ID,
  status: 'REDIRECTED',
  payment: null,
  failureCode: null,
  expiresAt: '2026-12-17T19:00:00.000Z',
  ...change,
});
