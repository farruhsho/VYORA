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
    policyNotes: 'No server proof was seen yet, so this network unlocks no content (BR-503, BR-521)',
  },
  {
    platform: 'WEB',
    network: 'YANDEX_WEB',
    verificationMethod: 'NONE',
    priority: 30,
    policyNotes:
      'Browser event only, no server proof: unlocks no content unless the owner accepts that risk (BR-521)',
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
    adapterKey: 'freedompay',
    methods: ['VISA', 'MASTERCARD', 'ELCARD'],
    supportsThreeDs: true,
    supportsRefunds: true,
    supportsPartialRefunds: true,
    supportsRecurring: true,
    currencies: ['KGS'],
    countries: ['KG'],
    docsUrl: 'https://freedompay.kg/docs-en/merchant-api/pay',
    notes:
      'First choice for cards. Its callback is signed with MD5 only, so a payment counts after the status request shows our order, amount and currency (BR-416).',
  },
  {
    key: 'finik',
    displayName: 'Finik',
    store: 'GATEWAY',
    adapterKey: 'finik',
    methods: ['BANK_QR', 'VISA'],
    currencies: ['KGS'],
    countries: ['KG'],
    docsUrl: 'https://www.finik.kg/documentation/web-sdk/integration/',
    notes:
      'Second choice, for QR payments from bank apps. No refund request and no status request were found in its public documentation: ask before the contract.',
  },
  {
    key: 'kicb',
    displayName: 'KICB',
    store: 'GATEWAY',
    adapterKey: 'kicb',
    methods: ['VISA', 'MASTERCARD', 'ELCARD'],
    supportsThreeDs: true,
    currencies: ['KGS'],
    countries: ['KG'],
    docsUrl: 'https://kicb.net/en/corporate/acquiring/internet-acquiring/',
    notes: 'Reserve bank, if Freedom Pay refuses or is blocked. Refunds only by a written request.',
  },
  {
    key: 'stripe',
    displayName: 'Stripe',
    store: 'STRIPE',
    adapterKey: 'stripe',
    docsUrl: 'https://stripe.com/global',
    notes:
      'Waits. Stripe opens no accounts for companies in Kyrgyzstan (checked in December 2026). It needs a company in another country.',
  },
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
    docsUrl: 'https://support.google.com/googleplay/android-developer/answer/9306917',
    notes:
      'Waits. Google Play publishes apps of companies in Kyrgyzstan, but does not let them sell in the app (checked in December 2026).',
  },
];

/**
 * Where each provider would be offered, in order of preference. Every row is off: the owner switches a country, a platform
 * and a product on after the contract is signed and the connection test has passed (BR-417).
 */
export const PAYMENT_ROUTES = [
  { providerKey: 'freedom-pay', countryCode: 'KG', platform: 'WEB', priority: 10 },
  { providerKey: 'finik', countryCode: 'KG', platform: 'WEB', priority: 20 },
  { providerKey: 'kicb', countryCode: 'KG', platform: 'WEB', priority: 30 },
  { providerKey: 'apple-app-store', countryCode: 'ZZ', platform: 'IOS', priority: 10 },
  { providerKey: 'google-play', countryCode: 'ZZ', platform: 'ANDROID', priority: 10 },
] as const satisfies readonly (Omit<Prisma.PaymentRouteCreateManyInput, 'providerId' | 'productType'> & {
  providerKey: string;
})[];
