import { Injectable, Logger } from '@nestjs/common';
import type { CheckoutSession } from '@prisma/client';
import { PrismaService, type Tx } from '../../../prisma/prisma.service';
import { Clock } from '../../../kernel/clock/clock';
import { CryptoService } from '../../../kernel/crypto/crypto.service';
import { JobsService } from '../../../kernel/jobs/jobs.service';
import { MetricsService } from '../../../kernel/metrics/metrics.service';
import { SettingsService } from '../../../kernel/settings/settings.service';
import { contentHash } from '../../../kernel/util/canonical-json';
import { DAY, MINUTE, addMs, isoOrNull } from '../../../kernel/util/time';
import { BillingMails } from '../billing.mails';
import { BillingService } from '../billing.service';
import type { PurchaseTruth } from '../billing.types';
import { CheckoutService } from '../checkout.service';
import { GatewayRefusedError, GatewayUnreachableError } from '../gateway-http';
import { PaymentProvidersService } from '../payment-providers.service';
import { SubscriptionsService, renewalKey } from './subscriptions.service';

const WEEK = 7 * DAY;
/** An unanswered renewal order is asked at the bank for this long, then it counts as declined (never charged twice). */
const ORDER_TTL_MS = DAY;

/**
 * BR-623, BR-626: this server charges the saved card of a gateway plan. One order per attempt, keyed
 * `renewal:{subscription}:{period start}#{attempt}`; an order without an answer is only ever asked about, never sent again.
 */
@Injectable()
export class RenewalsService {
  private readonly logger = new Logger(RenewalsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly subscriptions: SubscriptionsService,
    private readonly providers: PaymentProvidersService,
    private readonly checkouts: CheckoutService,
    private readonly billing: BillingService,
    private readonly mails: BillingMails,
    private readonly settings: SettingsService,
    private readonly crypto: CryptoService,
    private readonly jobs: JobsService,
    private readonly metrics: MetricsService,
    private readonly clock: Clock,
  ) {}

  /** Cron `billing.renew-due`: queues the charges that are due and moves plans whose time ran out. */
  async due(limit: number): Promise<number> {
    const now = this.clock.now();
    const due = await this.prisma.subscription.findMany({
      where: { provider: 'GATEWAY', autoRenew: true, nextChargeAt: { lte: now }, status: { in: ['ACTIVE', 'IN_GRACE', 'ON_HOLD'] } },
      select: { id: true },
      orderBy: { nextChargeAt: 'asc' },
      take: limit,
    });
    for (const { id } of due) await this.jobs.enqueue('billing.renew', { subscriptionId: id }, { singletonKey: id });
    await this.lapse(now, limit);
    return due.length;
  }

  /** Job `billing.renew`. */
  async renew(subscriptionId: string): Promise<void> {
    const prepared = await this.prisma.inTransaction((tx) => this.prepare(tx, subscriptionId));
    if (!prepared) return;
    const { order, created } = prepared;
    if (!created) {
      if (['CREATED', 'REDIRECTED'].includes(order.status)) {
        const outcome = await this.checkouts.confirm(order.merchantReference);
        if (outcome === 'FAILED') await this.declined(subscriptionId, order.id);
      } else if (order.status !== 'COMPLETED') {
        await this.declined(subscriptionId, order.id);
      }
      return;
    }
    let truth: PurchaseTruth;
    try {
      truth = await this.charge(order, prepared.token);
    } catch (error) {
      if (error instanceof GatewayUnreachableError) {
        // The bank may have charged: `billing.sync` and the next run ask for this order and never send it again.
        this.logger.warn(`Renewal ${order.id}: no answer of ${order.providerKey}`);
        this.metrics.count('payments.errors', { provider: order.providerKey, step: 'renewal' });
        await this.jobs.enqueue(
          'billing.sync',
          { store: order.providerKey, transactionId: order.merchantReference },
          { startAfter: addMs(this.clock.now(), MINUTE), singletonKey: `${order.providerKey}:${order.merchantReference}` },
        );
        return;
      }
      if (!(error instanceof GatewayRefusedError)) throw error;
      await this.failOrder(order.id, 'DECLINED');
      await this.declined(subscriptionId, order.id);
      return;
    }
    if (truth.state === 'CAPTURED' || truth.state === 'AUTHORIZED') {
      await this.billing.applyPurchase({ ...truth, merchantReference: order.merchantReference }, order.userId);
    } else if (truth.state === 'FAILED' || truth.state === 'CANCELLED') {
      await this.failOrder(order.id, truth.failureCode ?? 'DECLINED');
      await this.declined(subscriptionId, order.id);
    }
  }

  // ---- internals --------------------------------------------------------------------------------

  /** Under the lock of the subscription: is a charge due, and which order carries it. */
  private async prepare(tx: Tx, subscriptionId: string): Promise<{ order: CheckoutSession; created: boolean; token: string } | null> {
    const subscription = await this.subscriptions.lock(tx, subscriptionId);
    const now = this.clock.now();
    const due =
      subscription.provider === 'GATEWAY' &&
      subscription.autoRenew &&
      subscription.nextChargeAt !== null &&
      subscription.nextChargeAt <= now &&
      ['ACTIVE', 'IN_GRACE', 'ON_HOLD'].includes(subscription.status);
    if (!due || !subscription.savedPaymentMethodId || subscription.renewalAmountMinor === null || !subscription.renewalCurrency) return null;
    const method = await tx.savedPaymentMethod.findUniqueOrThrow({ where: { id: subscription.savedPaymentMethodId } });
    if (method.revokedAt) return null;
    const token = this.crypto.open(
      {
        ciphertext: Buffer.from(method.tokenCiphertext),
        iv: Buffer.from(method.tokenIv),
        authTag: Buffer.from(method.tokenAuthTag),
        keyVersion: method.keyVersion,
      },
      `saved-method:${method.id}`,
    );
    const key = `${renewalKey(subscription.id, subscription.currentPeriodEnd)}#${subscription.chargeAttempts}`;
    const existing = await tx.checkoutSession.findUnique({
      where: { userId_idempotencyKey: { userId: subscription.userId, idempotencyKey: key } },
    });
    if (existing) return { order: existing, created: false, token };
    const product = await tx.product.findFirst({
      where: { planId: subscription.nextPlanId ?? subscription.planId, type: 'SUBSCRIPTION' },
      orderBy: { isActive: 'desc' },
    });
    if (!product) {
      this.logger.error(`Subscription ${subscription.id}: its plan has no product, so it cannot renew`);
      return null;
    }
    const id = this.crypto.newId();
    const order = await tx.checkoutSession.create({
      data: {
        id,
        userId: subscription.userId,
        productId: product.id,
        purpose: 'SUBSCRIPTION_RENEWAL',
        provider: 'GATEWAY',
        providerKey: subscription.providerKey,
        merchantReference: id,
        status: 'CREATED',
        platform: 'WEB',
        amountMinor: subscription.renewalAmountMinor,
        currency: subscription.renewalCurrency,
        idempotencyKey: key,
        requestHash: contentHash({ key, amountMinor: subscription.renewalAmountMinor, currency: subscription.renewalCurrency }),
        expiresAt: addMs(now, ORDER_TTL_MS),
        isTest: subscription.isTest,
      },
    });
    return { order, created: true, token };
  }

  /** The amount the buyer accepted, never today's list price (BR-626, TV-52). */
  private async charge(order: CheckoutSession, token: string): Promise<PurchaseTruth> {
    const provider = await this.providers.byKey(order.providerKey);
    const adapter = this.providers.hostedAdapterOf(provider);
    if (!adapter.chargeSavedMethod) throw new GatewayRefusedError(null, `${provider.key} cannot charge a saved card`);
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: order.userId }, select: { billingUuid: true } });
    return adapter.chargeSavedMethod(provider, {
      token,
      buyerRef: user.billingUuid,
      merchantReference: order.merchantReference,
      amount: { amountMinor: order.amountMinor, currency: order.currency },
      description: 'Plan renewal',
    });
  }

  private failOrder(orderId: string, failureCode: string) {
    return this.prisma.checkoutSession.updateMany({
      where: { id: orderId, status: { in: ['CREATED', 'REDIRECTED'] } },
      data: { status: 'FAILED', failureCode },
    });
  }

  /**
   * BR-623: GRACE with the retries of `payments.gateway.retry_days`, then ON_HOLD with weekly retries until
   * `premium.web_hold_until_day`, then EXPIRED. One attempt counts once, whoever reports it.
   */
  private async declined(subscriptionId: string, orderId: string): Promise<void> {
    await this.prisma.inTransaction(async (tx) => {
      const subscription = await this.subscriptions.lock(tx, subscriptionId);
      const order = await tx.checkoutSession.findUniqueOrThrow({ where: { id: orderId } });
      if (order.idempotencyKey !== `${renewalKey(subscription.id, subscription.currentPeriodEnd)}#${subscription.chargeAttempts}`) return;
      if (!['ACTIVE', 'IN_GRACE', 'ON_HOLD'].includes(subscription.status)) return;
      const now = this.clock.now();
      const end = subscription.currentPeriodEnd;
      const attempts = subscription.chargeAttempts + 1;
      const [retryDays, holdDay] = await Promise.all([
        this.settings.getInTx(tx, 'payments.gateway.retry_days'),
        this.settings.getInTx(tx, 'premium.web_hold_until_day'),
      ]);
      const graceUntil = subscription.graceUntil ?? addMs(end, subscription.plan.graceDays * DAY);
      const holdUntil = addMs(end, holdDay * DAY);
      const retry = retryDays.map((day) => addMs(end, day * DAY)).find((at) => at > now && at < graceUntil);
      const weekly = addMs(now, WEEK);
      const nextChargeAt = retry ?? (now < graceUntil ? graceUntil : weekly < holdUntil ? weekly : null);
      const toGrace = subscription.status === 'ACTIVE';
      const saved = await tx.subscription.update({
        where: { id: subscription.id },
        data: {
          chargeAttempts: attempts,
          nextChargeAt,
          ...(toGrace ? { status: 'IN_GRACE' as const, graceUntil } : {}),
          version: { increment: 1 },
        },
        include: { plan: { include: { translations: true } } },
      });
      if (toGrace) {
        await this.subscriptions.entitle(tx, saved, 'GRACE', 'RENEWAL_FAILED_GRACE', null, { type: 'SYSTEM', id: null });
      }
      await this.mails.queue(tx, subscription.userId, 'billing.renewal-failed', { subscriptionId: subscription.id, nextTryAt: isoOrNull(nextChargeAt) });
    });
  }

  /** Periods that ended: not renewing → EXPIRED, GRACE over → ON_HOLD without access, hold over → EXPIRED. */
  private async lapse(now: Date, limit: number): Promise<void> {
    const ending = await this.prisma.subscription.findMany({
      where: {
        provider: 'GATEWAY',
        OR: [
          { status: 'ACTIVE', autoRenew: false, currentPeriodEnd: { lte: now } },
          { status: 'IN_GRACE', graceUntil: { lte: now } },
          { status: 'ON_HOLD', holdUntil: { lte: now } },
        ],
      },
      select: { id: true },
      take: limit,
    });
    const holdDay = await this.settings.get('premium.web_hold_until_day');
    for (const { id } of ending) {
      await this.prisma.inTransaction(async (tx) => {
        const subscription = await this.subscriptions.lock(tx, id);
        const hold = subscription.status === 'IN_GRACE' && subscription.graceUntil !== null && subscription.graceUntil <= now;
        const holdUntil = addMs(subscription.currentPeriodEnd, holdDay * DAY);
        const expire =
          (subscription.status === 'ACTIVE' && !subscription.autoRenew && subscription.currentPeriodEnd <= now) ||
          (subscription.status === 'ON_HOLD' && subscription.holdUntil !== null && subscription.holdUntil <= now) ||
          (hold && holdUntil <= now);
        if (!hold && !expire) return;
        const saved = await tx.subscription.update({
          where: { id },
          data: expire
            ? { status: 'EXPIRED', autoRenew: false, nextChargeAt: null, nextPlanId: null, graceUntil: null, holdUntil: null, version: { increment: 1 } }
            : { status: 'ON_HOLD', holdUntil, graceUntil: null, version: { increment: 1 } },
          include: { plan: { include: { translations: true } } },
        });
        await this.subscriptions.entitle(tx, saved, expire ? 'EXPIRED' : 'ON_HOLD', expire ? 'EXPIRED' : 'GRACE_EXPIRED', null, {
          type: 'SYSTEM',
          id: null,
        });
        if (expire) await this.mails.queue(tx, subscription.userId, 'billing.plan-ended', { subscriptionId: id });
      });
    }
  }
}
