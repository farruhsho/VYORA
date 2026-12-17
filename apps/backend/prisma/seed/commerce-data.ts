import type { Prisma } from '@prisma/client';

/** The paid plans without a period, in the order of the plan page. */
const PAID_PLANS = [
  {
    tier: 'BASIC',
    contentAccess: 'STANDARD',
    adExperience: 'REDUCED_ADS',
    maxQualityHeight: 720,
    maxStreams: 1,
    maxDevices: 5,
  },
  {
    tier: 'STANDARD',
    contentAccess: 'STANDARD',
    adExperience: 'AD_FREE',
    maxQualityHeight: 1080,
    maxStreams: 2,
    maxDevices: 5,
  },
  {
    tier: 'PREMIUM',
    contentAccess: 'ALL',
    adExperience: 'AD_FREE',
    earlyAccess: true,
    maxQualityHeight: 1080,
    maxStreams: 4,
    maxDevices: 5,
    downloadsAllowed: true,
  },
] as const satisfies readonly Omit<Prisma.SubscriptionPlanCreateManyInput, 'code' | 'period'>[];

/** Start values of BR-601. Paid plans are off and have no price: both are the founder's decision. */
export const PLANS: readonly Prisma.SubscriptionPlanCreateManyInput[] = [
  {
    code: 'free',
    tier: 'FREE',
    period: 'NONE',
    isAutoRenewing: false,
    graceDays: 0,
    contentAccess: 'FREE_ONLY',
    adExperience: 'FULL_ADS',
    maxQualityHeight: 720,
    maxStreams: 1,
    maxDevices: 5,
    isActive: true,
    sortOrder: 0,
  },
  ...(['MONTHLY', 'ANNUAL'] as const).flatMap((period, offset) =>
    PAID_PLANS.map((plan, index) => ({
      ...plan,
      code: `${plan.tier}_${period}`.toLowerCase(),
      period,
      isActive: false,
      sortOrder: offset * PAID_PLANS.length + index + 1,
    })),
  ),
];

/** docs/research/ads-providers-2026-12.md. No network may unlock content before the owner approves its policy. */
export const AD_PROVIDERS = [
  { platform: 'ANDROID', network: 'ADMOB', verificationMethod: 'SIGNED_CALLBACK', priority: 10 },
  { platform: 'IOS', network: 'ADMOB', verificationMethod: 'SIGNED_CALLBACK', priority: 10 },
  {
    platform: 'WEB',
    network: 'APPLIXIR_WEB',
    verificationMethod: 'SIGNED_CALLBACK',
    priority: 10,
    policyNotes: 'The signed callback is documented, but was not checked with an account yet',
  },
  {
    platform: 'WEB',
    network: 'GAM_WEB',
    verificationMethod: 'NONE',
    priority: 20,
    policyNotes: 'No server proof was seen yet, so this network cannot unlock content',
  },
  {
    platform: 'WEB',
    network: 'YANDEX_WEB',
    verificationMethod: 'NONE',
    priority: 30,
    policyNotes: 'Browser event only, no server proof: never unlocks content (BR-503)',
  },
] as const satisfies readonly Prisma.AdProviderCreateManyInput[];

/**
 * docs/research/payments-kyrgyzstan-2026-12.md. Capabilities are what the public documentation promises. The owner checks
 * them against the contract before a provider goes live.
 */
export const PAYMENT_PROVIDERS: readonly Prisma.PaymentProviderCreateManyInput[] = [
  {
    key: 'freedom-pay',
    displayName: 'Freedom Pay',
    store: 'GATEWAY',
    adapterKey: 'freedom-pay',
    methods: ['VISA', 'MASTERCARD', 'ELCARD'],
    supportsThreeDs: true,
    supportsRefunds: true,
    supportsPartialRefunds: true,
    supportsRecurring: true,
    currencies: ['KGS'],
    countries: ['KG'],
    docsUrl: 'https://freedompay.kg/docs-en/merchant-api/pay',
  },
  {
    key: 'finik',
    displayName: 'Finik',
    store: 'GATEWAY',
    adapterKey: 'finik',
    methods: ['BANK_QR', 'VISA'],
    currencies: ['KGS'],
    countries: ['KG'],
  },
  {
    key: 'kicb',
    displayName: 'KICB',
    store: 'GATEWAY',
    adapterKey: 'kicb',
    currencies: ['KGS'],
    countries: ['KG'],
  },
  { key: 'stripe', displayName: 'Stripe', store: 'STRIPE', adapterKey: 'stripe' },
  {
    key: 'apple-app-store',
    displayName: 'App Store',
    store: 'APPLE',
    adapterKey: 'apple-app-store',
    methods: ['STORE_ACCOUNT'],
    supportsRecurring: true,
  },
  {
    key: 'google-play',
    displayName: 'Google Play',
    store: 'GOOGLE',
    adapterKey: 'google-play',
    methods: ['STORE_ACCOUNT'],
    supportsRecurring: true,
  },
];
