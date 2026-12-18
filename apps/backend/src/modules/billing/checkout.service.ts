import {
  API_PREFIX,
  type CheckoutCoinPackRequest,
  type CheckoutSession as CheckoutSessionView,
  type CheckoutState,
  type ClientPlatform,
  type Money,
  type PaymentKind,
} from '@platform/contracts';
import { Injectable, Logger } from '@nestjs/common';
import { Prisma, type CheckoutSession, type Product } from '@prisma/client';
import { AppError, isAppError, notFound } from '../../common/errors/app-error';
import { AppConfig } from '../../config/app-config.service';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import type { UserActor } from '../../kernel/context/actor';
import { Clock } from '../../kernel/clock/clock';
import { ContextService } from '../../kernel/context/request-context';
import { CryptoService } from '../../kernel/crypto/crypto.service';
import { JobsService } from '../../kernel/jobs/jobs.service';
import { MetricsService } from '../../kernel/metrics/metrics.service';
import { SettingsService } from '../../kernel/settings/settings.service';
import { isConsentRequired } from '../../kernel/util/regions';
import { HOUR, MINUTE, addMs, iso } from '../../kernel/util/time';
import { WITHDRAWAL_TEXT } from './billing.texts';
import type { CheckoutFailureCode, PaymentOption } from './billing.types';
import { BillingService } from './billing.service';
import { GatewayRefusedError, GatewayUnreachableError } from './gateway-http';
import { PaymentProvidersService } from './payment-providers.service';
import { ProductsService, type Where } from './products.service';
import { PurchaseRules } from './purchase-rules.service';

const OPEN = ['CREATED', 'REDIRECTED'] as const;
const POLL_EVERY_MS = MINUTE;
/** How long past its time an order is asked about at the bank by `billing.checkout-due` before it expires anyway. */
const LAST_CHECK_MS = HOUR;
const FAILURE_CODES: readonly CheckoutFailureCode[] = ['DECLINED', 'THREE_DS_FAILED', 'TIMEOUT', 'PROVIDER_ERROR'];

/** An order before it is stored: everything the bank and `applyPurchase` need later. */
export interface OrderDraft {
  product: Product;
  purpose: PaymentKind;
  amount: Money;
  coins: number | null;
  isFirstPurchaseOffer: boolean;
  option: PaymentOption;
  where: Where;
  description: string;
  returnPath: string | undefined;
  withdrawalWaiverVersion: string | null;
  /** Renewing plans (BR-626): accepted terms and the price of every renewal. */
  renewal: { termsVersion: string; amountMinor: number } | null;
  replacesSubscriptionId: string | null;
  extraDays: number;
  /** Rules that must hold under the purchase lock of the buyer, for example one renewing web plan (BR-611). */
  check?: (tx: Tx) => Promise<void>;
}

export type ConfirmOutcome = 'COMPLETED' | 'OPEN' | 'FAILED' | 'UNKNOWN';

/**
 * Hosted checkout (BR-416, ARCHITECTURE 11.1): the order is stored before the buyer leaves, the bank is called outside
 * the transaction with our merchant reference, and the callback, the buyer's return and the poll all end in `confirm`,
 * which reads the state from the bank and lets `applyPurchase` decide.
 */
@Injectable()
export class CheckoutService {
  private readonly logger = new Logger(CheckoutService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly billing: BillingService,
    private readonly providers: PaymentProvidersService,
    private readonly products: ProductsService,
    private readonly rules: PurchaseRules,
    private readonly settings: SettingsService,
    private readonly jobs: JobsService,
    private readonly metrics: MetricsService,
    private readonly context: ContextService,
    private readonly crypto: CryptoService,
    private readonly config: AppConfig,
    private readonly clock: Clock,
  ) {}

  /** BR-405, BR-408..410: a coin pack at the price of the country, with the first way to pay unless one is named. */
  async coinCheckout(user: UserActor, where: Where, body: CheckoutCoinPackRequest): Promise<CheckoutSessionView> {
    const product = await this.prisma.product.findUnique({ where: { id: body.productId } });
    if (!product || product.type !== 'COIN_PACK' || !product.isActive || !product.coins) throw new AppError('PRODUCT_NOT_AVAILABLE');
    if (product.countryCodes.length > 0 && (!where.countryCode || !product.countryCodes.includes(where.countryCode))) {
      throw new AppError('PRODUCT_NOT_AVAILABLE');
    }
    if (product.isFirstPurchaseOffer && !(await this.rules.mayHaveFirstOffer(this.prisma, user.userId))) {
      throw new AppError('PRODUCT_NOT_AVAILABLE');
    }
    const price = await this.products.webPrice(this.prisma, product.id, where.countryCode);
    if (!price) throw new AppError('PRODUCT_NOT_AVAILABLE');
    const option = await this.optionFor(user, where, 'COIN_PACK', price.currency, body.paymentOption);
    return this.open(user, {
      product,
      purpose: 'COIN_PACK',
      amount: { amountMinor: price.amountMinor, currency: price.currency },
      coins: product.coins,
      isFirstPurchaseOffer: product.isFirstPurchaseOffer,
      option,
      where,
      description: `${product.coins} coins`,
      returnPath: body.returnPath,
      withdrawalWaiverVersion: this.withdrawalVersion(where, body.withdrawalTextVersion),
      renewal: null,
      replacesSubscriptionId: null,
      extraDays: 0,
    });
  }

  /** The named way to pay, or the first. Throws the error of the rule that refuses the buyer. */
  async optionFor(
    user: UserActor,
    where: Where,
    productType: 'COIN_PACK' | 'SUBSCRIPTION',
    currency: string,
    key: string | undefined,
  ): Promise<PaymentOption> {
    const options = await this.rules.requireMayBuy(user, where, productType, currency);
    const option = key ? options.find((candidate) => candidate.key === key) : options[0];
    if (!option) throw new AppError('PRODUCT_NOT_AVAILABLE');
    return option;
  }

  /** BR-410: an EU buyer must tick the current text. */
  withdrawalVersion(where: Where, version: string | undefined): string | null {
    if (where.platform !== 'WEB' || !isConsentRequired(where.countryCode)) return version === WITHDRAWAL_TEXT.version ? version : null;
    if (version !== WITHDRAWAL_TEXT.version) throw new AppError('WITHDRAWAL_ACK_REQUIRED');
    return version;
  }

  /**
   * Stores the order under the purchase lock of the buyer, then asks the bank for the page. The same Idempotency-Key gives
   * the same order; if our server stopped before the bank answered, the bank is asked again with the same reference.
   */
  async open(user: UserActor, draft: OrderDraft): Promise<CheckoutSessionView> {
    const idempotency = this.context.idempotency();
    const order = await this.prisma.inTransaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`purchase:${user.userId}`}, 0))`;
      const existing = await tx.checkoutSession.findUnique({
        where: { userId_idempotencyKey: { userId: user.userId, idempotencyKey: idempotency.key } },
      });
      if (existing) {
        if (existing.requestHash !== idempotency.requestHash) throw new AppError('IDEMPOTENCY_CONFLICT');
        return existing;
      }
      await draft.check?.(tx);
      if (!draft.option.isTestMode) await this.rules.requireWithinDailyLimit(tx, user.userId, draft.amount);
      if (draft.isFirstPurchaseOffer) {
        const open = await tx.checkoutSession.count({
          where: { userId: user.userId, isFirstPurchaseOffer: true, status: { in: [...OPEN] }, expiresAt: { gt: this.clock.now() } },
        });
        if (open > 0) throw new AppError('PRODUCT_NOT_AVAILABLE');
        await this.closeStaleFirstOffers(tx, user.userId);
      }
      return this.insert(tx, user, draft, idempotency.key, idempotency.requestHash);
    });
    return this.page(order, draft.returnPath);
  }

  /** Buyer's return or polling screen. An open order is checked with the bank first; that changes nothing on its own. */
  async state(user: UserActor, checkoutId: string, locale: string, purchase: (paymentId: string, locale: string) => Promise<CheckoutState['payment']>): Promise<CheckoutState> {
    let order = await this.prisma.checkoutSession.findFirst({ where: { id: checkoutId, userId: user.userId } });
    if (!order) throw notFound('checkout');
    if (OPEN.includes(order.status as (typeof OPEN)[number]) && order.redirectUrl) {
      try {
        await this.confirm(order.merchantReference);
      } catch (error) {
        // The bank may be slow; the poll and the callback finish it.
        this.logger.warn(`Checkout ${order.id}: no answer from the bank (${error instanceof Error ? error.message : String(error)})`);
      }
      order = await this.prisma.checkoutSession.findUniqueOrThrow({ where: { id: order.id } });
    }
    return {
      id: order.id,
      status: order.status,
      payment: order.paymentId ? await purchase(order.paymentId, locale) : null,
      failureCode: failureOf(order),
      expiresAt: iso(order.expiresAt),
    };
  }

  /**
   * The one way to a paid order: read the payment from the bank by our reference, then apply it. Callback, return and
   * poll may call it at the same moment; `applyPurchase` makes that one credit.
   */
  async confirm(merchantReference: string): Promise<ConfirmOutcome> {
    const order = await this.prisma.checkoutSession.findUnique({ where: { merchantReference } });
    if (!order || order.provider !== 'GATEWAY') return 'UNKNOWN';
    if (order.status === 'COMPLETED') return 'COMPLETED';
    const provider = await this.providers.byKey(order.providerKey);
    const adapter = this.providers.hostedAdapterOf(provider);
    const truth = await adapter.fetchPurchase(provider, { merchantReference });
    if (!truth) return 'OPEN';
    if (truth.state === 'AUTHORIZED' || truth.state === 'CAPTURED') {
      const result = await this.billing.applyPurchase(truth, order.userId);
      return result.paymentId && truth.state === 'CAPTURED' ? 'COMPLETED' : 'OPEN';
    }
    if (truth.state === 'FAILED' || truth.state === 'CANCELLED') {
      await this.prisma.checkoutSession.updateMany({
        where: { id: order.id, status: { in: [...OPEN] } },
        data: { status: 'FAILED', failureCode: truth.failureCode ?? 'DECLINED', redirectUrl: null, formFields: Prisma.DbNull },
      });
      return 'FAILED';
    }
    return 'OPEN';
  }

  /** Job `billing.checkout-poll`: gateways stop repeating callbacks, so open orders are asked until they expire. */
  async poll(checkoutSessionId: string): Promise<void> {
    const order = await this.prisma.checkoutSession.findUnique({ where: { id: checkoutSessionId } });
    if (!order || !OPEN.includes(order.status as (typeof OPEN)[number])) return;
    if (order.redirectUrl) await this.confirm(order.merchantReference);
    const now = this.clock.now();
    const next = addMs(now, POLL_EVERY_MS);
    if (next < order.expiresAt) {
      await this.jobs.enqueue('billing.checkout-poll', { checkoutSessionId }, { startAfter: next, singletonKey: checkoutSessionId });
    }
  }

  /**
   * Cron `billing.checkout-due`: an order that reached the bank is asked once more when its time is up, then EXPIRED.
   * Money that still arrives later completes it all the same (BR-416). Every due order is looked at once per run, in
   * pages of `limit`; one the bank cannot be asked about is tried again next run, and after an hour it expires anyway,
   * because `billing.reconcile` asks about it for another week. Returns how many orders it closed.
   */
  async expireDue(limit = 50, signal?: AbortSignal): Promise<number> {
    const now = this.clock.now();
    let closed = 0;
    let after: Pick<CheckoutSession, 'expiresAt' | 'id'> | null = null;
    for (;;) {
      const due: CheckoutSession[] = await this.prisma.checkoutSession.findMany({
        where: {
          status: { in: [...OPEN] },
          expiresAt: { lte: now },
          ...(after ? { OR: [{ expiresAt: { gt: after.expiresAt } }, { expiresAt: after.expiresAt, id: { gt: after.id } }] } : {}),
        },
        orderBy: [{ expiresAt: 'asc' }, { id: 'asc' }],
        take: limit,
      });
      for (const order of due) {
        if (signal?.aborted) return closed;
        if (await this.closeDue(order, now)) closed++;
      }
      if (due.length < limit) return closed;
      after = due[due.length - 1]!;
    }
  }

  // ---- internals ---------------------------------------------------------------------------------

  private async closeDue(order: CheckoutSession, now: Date): Promise<boolean> {
    if (order.redirectUrl !== null || order.purpose === 'SUBSCRIPTION_RENEWAL') {
      try {
        const outcome = await this.confirm(order.merchantReference);
        if (outcome !== 'OPEN') return outcome !== 'UNKNOWN';
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (order.expiresAt > addMs(now, -LAST_CHECK_MS)) {
          this.logger.warn(`Checkout ${order.id}: last check failed, asked again next minute (${message})`);
          return false;
        }
        this.logger.warn(`Checkout ${order.id}: the bank could not be asked for an hour; expired, late money is still taken (${message})`);
      }
    }
    const saved = await this.prisma.checkoutSession.updateMany({
      where: { id: order.id, status: { in: [...OPEN] } },
      data: { status: 'EXPIRED', failureCode: 'TIMEOUT', redirectUrl: null, formFields: Prisma.DbNull },
    });
    return saved.count > 0;
  }

  private async insert(tx: Tx, user: UserActor, draft: OrderDraft, key: string, requestHash: string): Promise<CheckoutSession> {
    const now = this.clock.now();
    const ttl = await this.settings.getInTx(tx, 'payments.checkout_ttl_min');
    const id = this.crypto.newId();
    const order = await tx.checkoutSession.create({
      data: {
        id,
        userId: user.userId,
        productId: draft.product.id,
        purpose: draft.purpose,
        provider: 'GATEWAY',
        providerKey: draft.option.provider.key,
        merchantReference: id,
        status: 'CREATED',
        platform: draft.where.platform as ClientPlatform,
        countryCode: draft.where.countryCode,
        amountMinor: draft.amount.amountMinor,
        currency: draft.amount.currency,
        coins: draft.coins,
        isFirstPurchaseOffer: draft.isFirstPurchaseOffer,
        recurringConsentAt: draft.renewal ? now : null,
        recurringConsentVersion: draft.renewal?.termsVersion ?? null,
        renewalAmountMinor: draft.renewal?.amountMinor ?? null,
        withdrawalWaiverAt: draft.withdrawalWaiverVersion ? now : null,
        withdrawalWaiverVersion: draft.withdrawalWaiverVersion,
        replacesSubscriptionId: draft.replacesSubscriptionId,
        extraDays: draft.extraDays,
        idempotencyKey: key,
        requestHash,
        expiresAt: addMs(now, ttl * MINUTE),
        isTest: draft.option.isTestMode,
      },
    });
    await this.jobs.enqueue(
      'billing.checkout-poll',
      { checkoutSessionId: order.id },
      { tx, startAfter: addMs(now, POLL_EVERY_MS), singletonKey: order.id },
    );
    return order;
  }

  /** An older first-offer order past its time no longer holds the one open place (index of BR-408). */
  private async closeStaleFirstOffers(tx: Tx, userId: string): Promise<void> {
    await tx.checkoutSession.updateMany({
      where: { userId, isFirstPurchaseOffer: true, status: { in: [...OPEN] }, expiresAt: { lte: this.clock.now() } },
      data: { status: 'EXPIRED', failureCode: 'TIMEOUT', redirectUrl: null, formFields: Prisma.DbNull },
    });
  }

  /** The payment page of an order: stored, or asked from the bank now with the same reference. */
  private async page(order: CheckoutSession, returnPath: string | undefined): Promise<CheckoutSessionView> {
    const returnUrl = this.returnUrl(order.id, returnPath);
    if (order.redirectUrl) return view(order, order.redirectUrl);
    if (!OPEN.includes(order.status as (typeof OPEN)[number])) return view(order, returnUrl);
    const provider = await this.providers.byKey(order.providerKey);
    const adapter = this.providers.hostedAdapterOf(provider);
    let page;
    try {
      page = await adapter.createCheckout(provider, {
        merchantReference: order.merchantReference,
        amount: { amountMinor: order.amountMinor, currency: order.currency },
        description: await this.description(order),
        buyerRef: (await this.prisma.user.findUniqueOrThrow({ where: { id: order.userId }, select: { billingUuid: true } })).billingUuid,
        buyerEmail: null,
        language: this.context.get().locale,
        returnUrl,
        resultUrl: `${this.config.get('PUBLIC_API_URL')}${API_PREFIX}/webhooks/payments/${provider.key}`,
        expiresAt: order.expiresAt,
        saveMethod: order.renewalAmountMinor !== null,
      });
    } catch (error) {
      if (isAppError(error)) throw error;
      this.metrics.count('payments.errors', { provider: provider.key, step: 'checkout' });
      if (error instanceof GatewayRefusedError) {
        this.logger.error(`Checkout ${order.id}: ${provider.key} refused the order (${error.providerCode ?? '-'}: ${error.message})`);
        await this.prisma.checkoutSession.updateMany({
          where: { id: order.id, status: { in: [...OPEN] } },
          data: { status: 'FAILED', failureCode: 'PROVIDER_ERROR' },
        });
      } else if (!(error instanceof GatewayUnreachableError)) {
        throw error;
      }
      throw new AppError('SERVICE_UNAVAILABLE', { retryAfterSeconds: 5 });
    }
    const saved = await this.prisma.checkoutSession.updateMany({
      where: { id: order.id, status: { in: [...OPEN] } },
      data: {
        status: 'REDIRECTED',
        providerSessionId: page.providerSessionId,
        redirectUrl: page.url,
        formFields: page.formFields ?? Prisma.DbNull,
      },
    });
    if (saved.count === 0) return view(order, returnUrl);
    return { id: order.id, url: page.url, formFields: page.formFields, expiresAt: iso(order.expiresAt) };
  }

  private async description(order: CheckoutSession): Promise<string> {
    if (order.coins) return `${order.coins} coins`;
    const product = await this.prisma.product.findUniqueOrThrow({ where: { id: order.productId }, include: { plan: true } });
    return `Plan ${product.plan?.code ?? product.sku}`;
  }

  private returnUrl(checkoutId: string, returnPath: string | undefined): string {
    const url = new URL(returnPath ?? '/wallet', this.config.get('PUBLIC_WEB_URL'));
    url.searchParams.set('checkout', checkoutId);
    return url.toString();
  }
}

function view(order: CheckoutSession, url: string) {
  return {
    id: order.id,
    url,
    formFields: (order.formFields as Record<string, string> | null) ?? null,
    expiresAt: iso(order.expiresAt),
  };
}

function failureOf(order: CheckoutSession): CheckoutState['failureCode'] {
  if (order.status === 'EXPIRED') return 'TIMEOUT';
  if (order.status !== 'FAILED' && order.status !== 'CANCELLED') return null;
  return FAILURE_CODES.includes(order.failureCode as CheckoutFailureCode) ? (order.failureCode as CheckoutFailureCode) : 'PROVIDER_ERROR';
}
