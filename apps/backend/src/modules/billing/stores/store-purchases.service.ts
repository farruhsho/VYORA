import type { PurchaseVerification } from '@platform/contracts';
import { Injectable, Logger } from '@nestjs/common';
import type { BillingStore, CheckoutSession, Product } from '@prisma/client';
import { createHash } from 'node:crypto';
import { AppError, isAppError } from '../../../common/errors/app-error';
import { PrismaService } from '../../../prisma/prisma.service';
import type { UserActor } from '../../../kernel/context/actor';
import { Clock } from '../../../kernel/clock/clock';
import { CryptoService } from '../../../kernel/crypto/crypto.service';
import { contentHash } from '../../../kernel/util/canonical-json';
import { BillingService } from '../billing.service';
import { BillingWallet, type PurchaseTruth } from '../billing.types';
import { PaymentProvidersService } from '../payment-providers.service';
import { PaymentsService } from '../payments.service';
import { SubscriptionsService } from '../subscriptions/subscriptions.service';
import { AppleStoreClient, APPLE_VAULT_KEY, type AppleTransaction } from './apple-store.client';
import { GooglePlayClient, GOOGLE_VAULT_KEY, type ProductPurchase } from './google-play.client';

const DAY_MS = 86_400_000;

/** The provider row of each store, which is also the owner's switch for its sales. */
export const STORE_PROVIDER = { APPLE: APPLE_VAULT_KEY, GOOGLE: GOOGLE_VAULT_KEY } as const;
type Store = keyof typeof STORE_PROVIDER;

export interface StoreClaim {
  store: Store;
  /** Our order number: one per store transaction, so every repeat lands on the same order (BR-403). */
  merchantReference: string;
  /** Payment id at the store: Apple transactionId, Google orderId. */
  transactionId: string;
  storeProductId: string;
  state: PurchaseTruth['state'];
  /** Price the store charged, when it says so (Apple); else the price point of the store in our catalog. */
  amount: { amountMinor: number; currency: string } | null;
  countryCode: string | null;
  isTest: boolean;
  /** The account the app named at purchase time (Apple appAccountToken = billing_uuid, Google obfuscated id). */
  accountHint: { kind: 'billing-uuid' | 'play-account'; value: string } | null;
  purchasedAt: Date | null;
  /** Units bought in one transaction (Apple purchase option quantity, Play multi-quantity). Only 1 is taken. */
  quantity: number;
  /** Google promo-code (purchaseType 1) or rewarded (2) purchase: no money was charged. */
  unpaid: boolean;
  facts: Record<string, string | number | boolean | null>;
}

export interface ClaimOutcome {
  ownerId: string;
  paymentId: string | null;
  state: PurchaseTruth['state'];
}

/**
 * In-app purchases of the stores (BR-401..407): verify, then hand a PurchaseTruth to BillingService.applyPurchase, which
 * writes payment, ledger credit (idempotency key = the payment) and receipt mail in one transaction. Coin packs only;
 * store subscriptions answer AWAITING_CONFIGURATION until the plans module takes store truths.
 *
 * Built but off: each store's provider row must be ACTIVE (or SANDBOX outside production), which needs the vault
 * credentials, and stays off by default. A Kyrgyz company has no Google Play merchant profile; Apple needs the Paid Apps
 * agreement (docs/STORE_SUBMISSION.md).
 */
@Injectable()
export class StorePurchasesService {
  private readonly logger = new Logger(StorePurchasesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly billing: BillingService,
    private readonly providers: PaymentProvidersService,
    private readonly payments: PaymentsService,
    private readonly wallet: BillingWallet,
    private readonly subscriptions: SubscriptionsService,
    private readonly apple: AppleStoreClient,
    private readonly google: GooglePlayClient,
    private readonly crypto: CryptoService,
    private readonly clock: Clock,
  ) {}

  // ---- routes ------------------------------------------------------------------------------------

  /** POST /payments/apple/transactions */
  async submitApple(user: UserActor, signedTransaction: string, locale: string): Promise<PurchaseVerification> {
    await this.requireSales('APPLE');
    const transaction = await this.apple.verifyTransaction(signedTransaction);
    const outcome = await this.claim(this.appleClaim(transaction), user.userId);
    return this.answer(user, outcome, locale);
  }

  /** POST /payments/google/purchases */
  async submitGoogle(
    user: UserActor,
    body: { storeProductId: string; purchaseToken: string },
    locale: string,
  ): Promise<PurchaseVerification> {
    await this.requireSales('GOOGLE');
    const purchase = await this.google.productPurchase(body.storeProductId, body.purchaseToken);
    if (!purchase) throw new AppError('PURCHASE_NOT_VERIFIED');
    const outcome = await this.claim(this.googleClaim(body.storeProductId, body.purchaseToken, purchase), user.userId);
    await this.consumeAfterCredit(body.storeProductId, body.purchaseToken, purchase, outcome);
    return this.answer(user, outcome, locale);
  }

  // ---- shared with the notifications -------------------------------------------------------------

  /** Whether the owner switched sales on for this store. Throws INTEGRATION_AWAITING_CONFIGURATION. */
  async requireSales(store: Store): Promise<void> {
    const key = STORE_PROVIDER[store];
    const provider = await this.providers.byKey(key).catch(() => null);
    const status = provider ? await this.providers.effectiveStatus(provider) : 'AWAITING_CONFIGURATION';
    if (status !== 'ACTIVE' && status !== 'SANDBOX') {
      throw new AppError('INTEGRATION_AWAITING_CONFIGURATION', { integration: key });
    }
  }

  appleClaim(transaction: AppleTransaction): StoreClaim {
    const revoked = typeof transaction.revocationDate === 'number';
    const token = typeof transaction.appAccountToken === 'string' ? transaction.appAccountToken.toLowerCase() : null;
    return {
      store: 'APPLE',
      merchantReference: `as:${transaction.transactionId}`.slice(0, 64),
      transactionId: transaction.transactionId,
      storeProductId: transaction.productId,
      state: revoked ? 'REFUNDED' : 'CAPTURED',
      amount:
        typeof transaction.price === 'number' && typeof transaction.currency === 'string'
          ? { amountMinor: fromMilliunits(transaction.price, transaction.currency), currency: transaction.currency }
          : null,
      countryCode: alpha2(transaction.storefront),
      isTest: transaction.isSandbox,
      accountHint: token ? { kind: 'billing-uuid', value: token } : null,
      purchasedAt: typeof transaction.purchaseDate === 'number' ? new Date(transaction.purchaseDate) : null,
      quantity: typeof transaction.quantity === 'number' ? transaction.quantity : 1,
      unpaid: false,
      facts: {
        store: 'APPLE',
        environment: transaction.isSandbox ? 'Sandbox' : 'Production',
        originalTransactionId: transaction.originalTransactionId ?? null,
        productId: transaction.productId,
        storefront: transaction.storefront ?? null,
        quantity: transaction.quantity ?? 1,
      },
    };
  }

  googleClaim(storeProductId: string, purchaseToken: string, purchase: ProductPurchase): StoreClaim {
    const tokenHash = tokenSha256(purchaseToken);
    const state: PurchaseTruth['state'] =
      purchase.purchaseState === 0 ? 'CAPTURED' : purchase.purchaseState === 2 ? 'PENDING' : 'CANCELLED';
    return {
      store: 'GOOGLE',
      // Idempotent by purchase token: Google gives an order id only to some purchases.
      merchantReference: `gp:${tokenHash.slice(0, 60)}`,
      transactionId: purchase.orderId ?? googleTokenTransactionId(purchaseToken),
      storeProductId,
      state,
      amount: null,
      countryCode: alpha2(purchase.regionCode),
      // purchaseType 0 = a license tester's purchase: never real money.
      isTest: purchase.purchaseType === 0,
      accountHint: purchase.obfuscatedExternalAccountId
        ? { kind: 'play-account', value: purchase.obfuscatedExternalAccountId.toLowerCase() }
        : null,
      purchasedAt: purchase.purchaseTimeMillis ? new Date(Number(purchase.purchaseTimeMillis)) : null,
      quantity: typeof purchase.quantity === 'number' ? purchase.quantity : 1,
      unpaid: purchase.purchaseType === 1 || purchase.purchaseType === 2,
      facts: {
        store: 'GOOGLE',
        productId: storeProductId,
        purchaseState: purchase.purchaseState ?? null,
        purchaseType: purchase.purchaseType ?? null,
        regionCode: purchase.regionCode ?? null,
        tokenSha256: tokenHash,
      },
    };
  }

  /**
   * Binds the purchase to an account and applies it. The owner is, in this order: the account of an order that already
   * exists for the transaction, the account the app named at purchase time, the caller. Null caller (a notification)
   * with nobody named: nothing happens, the app reports it later.
   */
  async claim(claim: StoreClaim, callerId: string | null): Promise<ClaimOutcome> {
    const refused = refusalOf(claim);
    if (refused) throw refused;
    // Store rows have no provider key; the contract row is found by the store (billing.service STORE_PROVIDER_ROWS).
    const providerKey = '';
    const sku = await this.prisma.productStoreSku.findFirst({
      where: { store: claim.store, storeProductId: claim.storeProductId, isActive: true, product: { isActive: true } },
      include: { product: true },
    });
    if (!sku) throw new AppError('PRODUCT_NOT_AVAILABLE');
    if (sku.product.type !== 'COIN_PACK' || !sku.product.coins) {
      throw new AppError('INTEGRATION_AWAITING_CONFIGURATION', { integration: 'store-subscriptions' });
    }
    const existing = await this.prisma.checkoutSession.findUnique({ where: { merchantReference: claim.merchantReference } });
    const ownerId = existing?.userId ?? (await this.namedOwner(claim)) ?? callerId;
    if (!ownerId) throw new AppError('PURCHASE_NOT_VERIFIED');
    const amount = claim.amount ?? (await this.catalogPrice(sku.product, claim));
    const order = existing ?? (await this.openOrder(claim, ownerId, sku.product, amount, providerKey));

    const now = this.clock.now();
    const truth: PurchaseTruth = {
      store: claim.store,
      providerKey,
      transactionId: claim.transactionId,
      merchantReference: order.merchantReference,
      // A revoked transaction is a purchase that happened: record it, then reverse it through the refund path.
      state: claim.state === 'REFUNDED' ? 'CAPTURED' : claim.state,
      providerStatus: claim.state,
      amount: { amountMinor: order.amountMinor, currency: order.currency },
      refundedMinor: 0,
      authorizedAt: claim.purchasedAt,
      capturedAt: claim.state === 'PENDING' ? null : (claim.purchasedAt ?? now),
      environment: claim.isTest ? 'SANDBOX' : 'PRODUCTION',
      isTest: claim.isTest,
      methodKind: 'STORE_ACCOUNT',
      threeDs: null,
      failureCode: null,
      savedMethod: null,
      facts: claim.facts,
    };
    const result = await this.billing.applyPurchase(truth, ownerId);
    if (!result.paymentId) throw new AppError('PURCHASE_NOT_VERIFIED');
    if (claim.state === 'REFUNDED') await this.refund(claim.store, claim.transactionId, appleRefundId(claim.transactionId), 'REFUND', now);
    return { ownerId, paymentId: result.paymentId, state: truth.state };
  }

  /** The credited payment of a store transaction; several ids name the same one (Google: order id or token hash). */
  async paymentOf(store: Store, transactionIds: string | readonly string[]) {
    const ids = (typeof transactionIds === 'string' ? [transactionIds] : [...transactionIds]).filter(Boolean);
    if (ids.length === 0) return null;
    return this.prisma.payment.findFirst({
      where: { provider: store as BillingStore, providerKey: '', providerTransactionId: { in: ids } },
    });
  }

  /**
   * A refund or revocation the store reports. Unknown payments are ignored: nothing was credited for them. The refund id
   * must be the same on every path that reports the same refund (appleRefundId), or the second report counts twice.
   */
  async refund(
    store: Store,
    transactionIds: string | readonly string[],
    providerRefundId: string,
    kind: 'REFUND' | 'VOIDED_PURCHASE',
    occurredAt: Date,
  ): Promise<'PROCESSED' | 'IGNORED'> {
    const payment = await this.paymentOf(store, transactionIds);
    if (!payment?.providerTransactionId) return 'IGNORED';
    await this.billing.applyRefund({
      store: store as BillingStore,
      providerKey: '',
      transactionId: payment.providerTransactionId,
      kind,
      providerRefundId: providerRefundId.slice(0, 200),
      amount: { amountMinor: payment.grossMinor, currency: payment.currency },
      occurredAt,
      isTest: payment.isTest,
    });
    return 'PROCESSED';
  }

  /** Google: a credited coin pack is consumed, so it can be bought again. A failure is retried by the next report. */
  async consumeAfterCredit(storeProductId: string, purchaseToken: string, purchase: ProductPurchase, outcome: ClaimOutcome) {
    if (outcome.state !== 'CAPTURED' || purchase.consumptionState === 1) return;
    try {
      await this.google.consume(storeProductId, purchaseToken);
    } catch (error) {
      this.logger.warn(`Consuming a Google Play purchase failed; the next report retries: ${String(error)}`);
    }
  }

  // ---- internals ---------------------------------------------------------------------------------

  private async answer(user: UserActor, outcome: ClaimOutcome, locale: string): Promise<PurchaseVerification> {
    const own = outcome.ownerId === user.userId;
    const [payment, wallet, premium] = await Promise.all([
      own && outcome.paymentId ? this.payments.purchaseById(outcome.paymentId, locale) : Promise.resolve(null),
      this.wallet.balance(user.userId),
      this.subscriptions.overview(user.userId, locale),
    ]);
    return {
      status: !own ? 'CREDITED_OTHER_ACCOUNT' : outcome.state === 'PENDING' ? 'PENDING' : 'COMPLETED',
      payment,
      wallet,
      premium,
    };
  }

  private async namedOwner(claim: StoreClaim): Promise<string | null> {
    if (!claim.accountHint) return null;
    const user =
      claim.accountHint.kind === 'billing-uuid'
        ? /^[0-9a-f-]{36}$/.test(claim.accountHint.value)
          ? await this.prisma.user.findUnique({ where: { billingUuid: claim.accountHint.value }, select: { id: true } })
          : null
        : await this.prisma.user.findUnique({
            where: { playObfuscatedAccountId: claim.accountHint.value },
            select: { id: true },
          });
    // The app named an account that does not exist (deleted, or a forged token): it belongs to nobody we can credit.
    if (!user) throw new AppError('PURCHASE_NOT_VERIFIED');
    return user.id;
  }

  /** The store price that the owner entered for the product (Google does not tell the price of a purchase). */
  private async catalogPrice(product: Product, claim: StoreClaim): Promise<{ amountMinor: number; currency: string }> {
    const now = this.clock.now();
    const prices = await this.prisma.pricePoint.findMany({
      where: {
        productId: product.id,
        store: claim.store as BillingStore,
        isActive: true,
        countryCode: { in: [claim.countryCode ?? 'ZZ', 'ZZ'] },
        effectiveFrom: { lte: now },
        OR: [{ effectiveTo: null }, { effectiveTo: { gt: now } }],
      },
      orderBy: { effectiveFrom: 'desc' },
    });
    const price = prices.find((row) => row.countryCode === claim.countryCode) ?? prices[0];
    if (!price) throw new AppError('INTEGRATION_AWAITING_CONFIGURATION', { integration: `${STORE_PROVIDER[claim.store]}-prices` });
    return { amountMinor: price.amountMinor, currency: price.currency };
  }

  private async openOrder(
    claim: StoreClaim,
    userId: string,
    product: Product,
    amount: { amountMinor: number; currency: string },
    providerKey: string,
  ): Promise<CheckoutSession> {
    const now = this.clock.now();
    const idempotencyKey = `store:${claim.merchantReference}`;
    await this.prisma.checkoutSession.createMany({
      data: [
        {
          id: this.crypto.newId(),
          userId,
          productId: product.id,
          purpose: 'COIN_PACK',
          provider: claim.store as BillingStore,
          providerKey,
          merchantReference: claim.merchantReference,
          status: 'CREATED',
          platform: claim.store === 'APPLE' ? 'IOS' : 'ANDROID',
          countryCode: claim.countryCode,
          amountMinor: amount.amountMinor,
          currency: amount.currency,
          coins: product.coins,
          methodKind: 'STORE_ACCOUNT',
          idempotencyKey,
          requestHash: contentHash({ merchantReference: claim.merchantReference, productId: product.id }),
          expiresAt: new Date(now.getTime() + DAY_MS),
          isTest: claim.isTest,
        },
      ],
      skipDuplicates: true,
    });
    return this.prisma.checkoutSession.findUniqueOrThrow({ where: { merchantReference: claim.merchantReference } });
  }
}

/** One refund id per Apple transaction, whichever path reports it (ASSN REFUND or REVOKE, or a revoked transaction). */
export const appleRefundId = (transactionId: string) => `apple-refund:${transactionId}`;

export const tokenSha256 = (purchaseToken: string) => createHash('sha256').update(purchaseToken).digest('hex');

/** The payment id of a Play purchase that came without an order id. */
export const googleTokenTransactionId = (purchaseToken: string) => `token:${tokenSha256(purchaseToken).slice(0, 58)}`;

/**
 * Why a verified store purchase is not taken, or null. Promo and rewarded Play purchases charged nothing: recording them
 * as payments would invent revenue, so they wait until a non-revenue grant exists. More than one unit per transaction:
 * the order credits one pack and the stores disagree on what the price covers, so it is refused, not under-credited.
 */
export function refusalOf(claim: StoreClaim): AppError | null {
  if (claim.state === 'CANCELLED' || claim.state === 'FAILED') return new AppError('PURCHASE_NOT_VERIFIED');
  if (claim.unpaid) return new AppError('INTEGRATION_AWAITING_CONFIGURATION', { integration: 'google-play-promo' });
  if (claim.quantity !== 1) return new AppError('PURCHASE_NOT_VERIFIED');
  return null;
}

/** ISO 4217 minor units from Apple's milliunits (price 990 = 0.99). */
export function fromMilliunits(milliunits: number, currency: string): number {
  let digits = 2;
  try {
    digits = new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2;
  } catch {
    digits = 2;
  }
  return Math.round((milliunits * 10 ** digits) / 1000);
}

/** Apple storefronts are alpha-3 ("KGZ"); Google region codes are alpha-2. Only alpha-2 is kept. */
function alpha2(value: string | undefined | null): string | null {
  if (!value) return null;
  const upper = value.toUpperCase();
  if (/^[A-Z]{2}$/.test(upper)) return upper;
  return ALPHA3[upper] ?? null;
}

const ALPHA3: Record<string, string> = {
  KGZ: 'KG', KAZ: 'KZ', UZB: 'UZ', RUS: 'RU', USA: 'US', GBR: 'GB', DEU: 'DE', FRA: 'FR', ITA: 'IT', ESP: 'ES',
  TUR: 'TR', ARE: 'AE', SAU: 'SA', IND: 'IN', CHN: 'CN', JPN: 'JP', KOR: 'KR', TJK: 'TJ', ARM: 'AM', AZE: 'AZ',
  GEO: 'GE', BLR: 'BY', UKR: 'UA', CAN: 'CA', AUS: 'AU',
};

export const isAwaiting = (error: unknown) => isAppError(error) && error.code === 'INTEGRATION_AWAITING_CONFIGURATION';
