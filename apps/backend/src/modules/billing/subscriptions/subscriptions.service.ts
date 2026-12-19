import type {
  CheckoutSession as CheckoutSessionView,
  CheckoutSubscriptionRequest,
  PremiumEntitlement,
  PremiumOverview,
  SubscriptionPlanChangePreview,
  SubscriptionPlanChangeRequest,
} from '@platform/contracts';
import { Injectable, type OnModuleInit } from '@nestjs/common';
import type {
  CheckoutSession,
  Payment,
  PricePoint,
  Prisma,
  Subscription,
  SubscriptionPlan,
  SubscriptionPlanTranslation,
} from '@prisma/client';
import { AppError, notFound } from '../../../common/errors/app-error';
import { PrismaService, type Tx } from '../../../prisma/prisma.service';
import { AuditService } from '../../../kernel/audit/audit.service';
import { Clock } from '../../../kernel/clock/clock';
import type { UserActor } from '../../../kernel/context/actor';
import { ContextService } from '../../../kernel/context/request-context';
import { CryptoService } from '../../../kernel/crypto/crypto.service';
import { DAY, MINUTE, addMs, iso, isoOrNull } from '../../../kernel/util/time';
import type { EntitlementTransition } from '../../access/access.types';
import { EntitlementsService } from '../../access/entitlements.service';
import { BillingService } from '../billing.service';
import { RENEWAL_TERMS_VERSION } from '../billing.texts';
import {
  PlanFulfilments,
  type ApplySubscriptionResult,
  type PlanFulfilment,
  type PurchaseTruth,
  type SubscriptionTruth,
} from '../billing.types';
import { CheckoutService } from '../checkout.service';
import { ProductsService, benefitsOf, planName, type Where } from '../products.service';
import { PurchaseRules } from '../purchase-rules.service';
import { isUpgrade, periodDaysOf, upgradeCredit } from './plan-math';

export const LIVE_SUBSCRIPTION: readonly Subscription['status'][] = [
  'PENDING',
  'ACTIVE',
  'IN_GRACE',
  'ON_HOLD',
  'PAUSED',
];
const QUOTE_TTL_MS = 10 * MINUTE;
/** BR-626: one charge per period, keyed `renewal:{subscription_id}:{period_start}`. */
export const renewalKey = (subscriptionId: string, periodStart: Date) =>
  `renewal:${subscriptionId}:${iso(periodStart)}`;
const RENEWAL_KEY = /^renewal:([0-9a-f-]{36}):/;

type PlanRow = SubscriptionPlan & { translations: SubscriptionPlanTranslation[] };
type SubscriptionRow = Subscription & { plan: PlanRow };
type Event = EntitlementTransition['event'];
interface Quote {
  preview: SubscriptionPlanChangePreview;
  plan: PlanRow;
  productId: string;
  price: PricePoint;
}
/** The extra days of an upgrade (BR-613), kept in the facts of the payment that started the new plan. */
interface UpgradeCredit {
  payment: Payment;
  successorId: string;
  extraDays: number;
  /** Time that a refund or dispute of the old payment took away; a failed refund or a won dispute gives it back. */
  takenMs: number;
}

/**
 * Plans bought on a bank gateway (W2-3 part b): this server owns the subscription, charges the saved card and moves the
 * entitlement in the same transaction (BR-611 to BR-626). Registered as the PlanFulfilment of BillingService.
 */
@Injectable()
export class SubscriptionsService implements PlanFulfilment, OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly registry: PlanFulfilments,
    private readonly billing: BillingService,
    private readonly entitlements: EntitlementsService,
    private readonly products: ProductsService,
    private readonly checkouts: CheckoutService,
    private readonly rules: PurchaseRules,
    private readonly crypto: CryptoService,
    private readonly audit: AuditService,
    private readonly context: ContextService,
    private readonly clock: Clock,
  ) {}

  onModuleInit(): void {
    this.registry.register('plans', this);
  }

  // ---- buying -----------------------------------------------------------------------------------

  /**
   * BR-611, BR-613, BR-626: one renewing web plan per account. Paying the same plan in GRACE or ON_HOLD settles it; another
   * plan needs a fresh `planChangeQuotedAt` of an upgrade; a renewing store plan needs `acceptDoubleBilling`.
   */
  async checkout(
    user: UserActor,
    where: Where,
    body: CheckoutSubscriptionRequest,
  ): Promise<CheckoutSessionView> {
    const product = await this.prisma.product.findFirst({
      where: { planId: body.planId, type: 'SUBSCRIPTION', isActive: true },
      include: { plan: { include: { translations: true } } },
    });
    const plan = product?.plan;
    if (!product || !plan?.isActive || plan.tier === 'FREE' || plan.period === 'NONE')
      throw new AppError('PRODUCT_NOT_AVAILABLE');
    if (
      product.countryCodes.length > 0 &&
      (!where.countryCode || !product.countryCodes.includes(where.countryCode))
    ) {
      throw new AppError('PRODUCT_NOT_AVAILABLE');
    }
    const price = await this.products.webPrice(this.prisma, product.id, where.countryCode);
    if (!price) throw new AppError('PRODUCT_NOT_AVAILABLE');
    const current = await this.liveWebPlan(this.prisma, user.userId, plan.planGroup);
    // Paying the same plan in GRACE or ON_HOLD settles it, with the provider that holds it: the payment of another one
    // could not be matched to the subscription (BR-611).
    const settles =
      current !== null && current.planId === plan.id && ['IN_GRACE', 'ON_HOLD'].includes(current.status);
    const optionKey = body.paymentOption ?? (settles ? (current.providerKey ?? undefined) : undefined);
    const option = await this.checkouts.optionFor(user, where, 'SUBSCRIPTION', price.currency, optionKey);
    if (settles && current.providerKey !== null && option.provider.key !== current.providerKey) {
      throw new AppError('INVALID_STATE', { currentState: current.status });
    }
    // A plan that renews needs a gateway that keeps the card and the accepted terms of renewal (BR-626). A pass that
    // does not renew needs neither.
    const renews = plan.isAutoRenewing;
    if (renews && !option.supportsRenewal) throw new AppError('PRODUCT_NOT_AVAILABLE');
    // The test mode of the gateway gives a plan only to a test account (TV-23); anybody else would pay for nothing.
    if (option.isTestMode && !user.isTestAccount) throw new AppError('PRODUCT_NOT_AVAILABLE');
    if (renews && body.renewalTermsVersion !== RENEWAL_TERMS_VERSION)
      throw new AppError('RENEWAL_CONSENT_REQUIRED');
    let replaces: { id: string; extraDays: number } | null = null;
    if (current && !settles) {
      const quotedAt = body.planChangeQuotedAt ? new Date(body.planChangeQuotedAt) : null;
      if (!quotedAt || !this.isFresh(quotedAt)) throw new AppError('CONFLICT');
      const quote = await this.quote(current, plan.id, where.countryCode, quotedAt);
      if (quote.preview.starts !== 'NOW' || quote.price.id !== price.id) throw new AppError('CONFLICT');
      replaces = { id: current.id, extraDays: quote.preview.extraDays };
    }
    const storePlan = await this.prisma.subscription.count({
      where: {
        userId: user.userId,
        provider: { not: 'GATEWAY' },
        autoRenew: true,
        status: { in: ['ACTIVE', 'IN_GRACE'] },
      },
    });
    if (storePlan > 0 && !body.acceptDoubleBilling) throw new AppError('CONFLICT');
    return this.checkouts.open(user, {
      product,
      purpose: 'SUBSCRIPTION_INITIAL',
      amount: { amountMinor: price.amountMinor, currency: price.currency },
      coins: null,
      isFirstPurchaseOffer: false,
      option,
      where,
      description: `Plan ${plan.code}`,
      returnPath: body.returnPath,
      withdrawalWaiverVersion: this.checkouts.withdrawalVersion(where, body.withdrawalTextVersion),
      renewal:
        renews && body.renewalTermsVersion !== undefined
          ? { termsVersion: body.renewalTermsVersion, amountMinor: price.amountMinor }
          : null,
      replacesSubscriptionId: replaces?.id ?? null,
      extraDays: replaces?.extraDays ?? 0,
      // A second tab must not open a second renewing plan, nor a second order for one, while this one waits (BR-611).
      check: async (tx) => {
        const now = await this.liveWebPlan(tx, user.userId, plan.planGroup);
        if (now && now.id !== current?.id) throw new AppError('CONFLICT');
        await this.oneOpenOrder(tx, user.userId, plan.planGroup);
      },
    });
  }

  async previewPlanChange(
    user: UserActor,
    subscriptionId: string | null,
    planId: string,
  ): Promise<SubscriptionPlanChangePreview> {
    const subscription = subscriptionId
      ? await this.own(this.prisma, user, subscriptionId)
      : await this.liveWebPlan(this.prisma, user.userId, 'main');
    if (!subscription) throw new AppError('INVALID_STATE', { currentState: 'NONE' });
    return (await this.quote(subscription, planId, this.context.get().countryCode, this.clock.now())).preview;
  }

  /** BR-613 downgrade or another currency: stored for the period end, with the newly accepted renewal terms. */
  async changePlan(
    user: UserActor,
    subscriptionId: string,
    body: SubscriptionPlanChangeRequest,
    locale: string,
  ): Promise<PremiumOverview> {
    const quotedAt = new Date(body.quotedAt);
    if (!this.isFresh(quotedAt)) throw new AppError('CONFLICT');
    if (body.renewalTermsVersion !== RENEWAL_TERMS_VERSION) throw new AppError('RENEWAL_CONSENT_REQUIRED');
    await this.prisma.inTransaction(async (tx) => {
      const subscription = await this.own(tx, user, subscriptionId, true);
      const quote = await this.quote(subscription, body.planId, this.context.get().countryCode, quotedAt, tx);
      if (quote.preview.starts !== 'PERIOD_END') throw new AppError('CONFLICT');
      await tx.subscription.update({
        where: { id: subscription.id },
        data: {
          nextPlanId: quote.plan.id,
          renewalAmountMinor: quote.price.amountMinor,
          renewalCurrency: quote.price.currency,
          renewalTermsVersion: body.renewalTermsVersion,
          version: { increment: 1 },
        },
      });
      this.audit.record(tx, {
        action: 'billing.subscription.change_plan',
        entityType: 'subscription',
        entityId: subscription.id,
        before: { planId: subscription.planId, nextPlanId: subscription.nextPlanId },
        after: {
          nextPlanId: quote.plan.id,
          renewalAmountMinor: quote.price.amountMinor,
          renewalCurrency: quote.price.currency,
        },
      });
    });
    return this.overview(user.userId, locale);
  }

  /** BR-614, BR-626: nothing more is charged; access stays until the end of the paid period. */
  async cancel(user: UserActor, subscriptionId: string, locale: string): Promise<PremiumOverview> {
    await this.prisma.inTransaction(async (tx) => {
      const subscription = await this.own(tx, user, subscriptionId, true);
      if (!LIVE_SUBSCRIPTION.includes(subscription.status))
        throw new AppError('INVALID_STATE', { currentState: subscription.status });
      if (!subscription.autoRenew) return;
      // In GRACE or ON_HOLD the paid period is over: cancelling ends the plan now.
      const ends = subscription.status !== 'ACTIVE';
      const saved = await tx.subscription.update({
        where: { id: subscription.id },
        data: {
          autoRenew: false,
          nextChargeAt: null,
          // A change waiting for the period end goes, and its price with it: a resumed plan renews as it was paid (BR-626).
          nextPlanId: null,
          ...(subscription.nextPlanId ? await this.termsOfPeriod(tx, subscription) : {}),
          cancelReason: 'USER_CANCELLED',
          ...(ends ? { status: 'EXPIRED' as const, graceUntil: null, holdUntil: null } : {}),
          version: { increment: 1 },
        },
        include: { plan: { include: { translations: true } } },
      });
      await this.entitle(tx, saved, ends ? 'EXPIRED' : 'ACTIVE', ends ? 'EXPIRED' : 'AUTO_RENEW_OFF', null, {
        type: 'USER',
        id: user.userId,
      });
    });
    return this.overview(user.userId, locale);
  }

  /** Takes a cancellation back while the period runs, with the terms that were accepted (BR-626). */
  async resume(user: UserActor, subscriptionId: string, locale: string): Promise<PremiumOverview> {
    await this.prisma.inTransaction(async (tx) => {
      const subscription = await this.own(tx, user, subscriptionId, true);
      if (subscription.autoRenew && subscription.status === 'ACTIVE') return;
      const usable =
        subscription.status === 'ACTIVE' &&
        subscription.currentPeriodEnd > this.clock.now() &&
        subscription.savedPaymentMethodId !== null &&
        subscription.renewalAmountMinor !== null;
      if (!usable) throw new AppError('INVALID_STATE', { currentState: subscription.status });
      if (await this.rules.isBlocked(tx, user.userId)) throw new AppError('PURCHASES_BLOCKED');
      const saved = await tx.subscription.update({
        where: { id: subscription.id },
        data: {
          autoRenew: true,
          nextChargeAt: subscription.currentPeriodEnd,
          cancelReason: null,
          version: { increment: 1 },
        },
        include: { plan: { include: { translations: true } } },
      });
      await this.entitle(tx, saved, 'ACTIVE', 'AUTO_RENEW_ON', null, { type: 'USER', id: user.userId });
    });
    return this.overview(user.userId, locale);
  }

  // ---- PlanFulfilment ---------------------------------------------------------------------------

  /** In the transaction of `applyPurchase`, after the money was verified at the bank. */
  async fulfil(
    tx: Tx,
    { payment, order, truth }: { payment: Payment; order: CheckoutSession; truth: PurchaseTruth },
  ): Promise<void> {
    const product = await tx.product.findUniqueOrThrow({
      where: { id: order.productId },
      include: { plan: { include: { translations: true } } },
    });
    if (!product.plan) throw new Error(`Product ${product.id} of a plan payment has no plan`);
    let subscriptionId: string | null;
    if (order.purpose === 'SUBSCRIPTION_RENEWAL') {
      const renewing = RENEWAL_KEY.exec(order.idempotencyKey)?.[1];
      if (!renewing) throw new Error(`Renewal order ${order.id} names no subscription`);
      subscriptionId = (await this.renewed(tx, payment, renewing, product.plan)) ? renewing : null;
    } else {
      subscriptionId = await this.started(tx, payment, order, truth, product.plan, product.sku);
    }
    // A payment that delivered nothing belongs to no plan: its reconciliation item tells finance to refund it.
    if (subscriptionId) await tx.payment.update({ where: { id: payment.id }, data: { subscriptionId } });
  }

  /**
   * BR-618, BR-715: a refund or dispute of a plan payment ends its access now. When an upgrade has replaced that plan,
   * the extra days that the payment bought for the new plan go instead (BR-613).
   */
  async revoke(
    tx: Tx,
    { payment, cause }: { payment: Payment; cause: 'REFUND' | 'CHARGEBACK' },
  ): Promise<void> {
    if (!payment.subscriptionId) return;
    const subscription = await this.lock(tx, payment.subscriptionId);
    const status = cause === 'REFUND' ? ('REFUNDED' as const) : ('REVOKED' as const);
    if (subscription.status === 'SUPERSEDED') return this.takeCredit(tx, payment, subscription, status);
    if (!LIVE_SUBSCRIPTION.includes(subscription.status)) return;
    const saved = await tx.subscription.update({
      where: { id: subscription.id },
      data: {
        status,
        autoRenew: false,
        nextChargeAt: null,
        nextPlanId: null,
        graceUntil: null,
        holdUntil: null,
        version: { increment: 1 },
      },
      include: { plan: { include: { translations: true } } },
    });
    await this.entitle(tx, saved, status, status, payment.id, { type: 'SYSTEM', id: null });
  }

  /** A failed refund or a won dispute: the paid period comes back, without renewing (BR-712). */
  async restore(tx: Tx, { payment }: { payment: Payment }): Promise<void> {
    if (!payment.subscriptionId) return;
    const subscription = await this.lock(tx, payment.subscriptionId);
    if (subscription.status === 'SUPERSEDED') return this.giveCredit(tx, payment, subscription);
    if (
      !['REFUNDED', 'REVOKED'].includes(subscription.status) ||
      subscription.currentPeriodEnd <= this.clock.now()
    )
      return;
    const saved = await tx.subscription.update({
      where: { id: subscription.id },
      data: { status: 'ACTIVE', version: { increment: 1 } },
      include: { plan: { include: { translations: true } } },
    });
    await this.entitle(tx, saved, 'ACTIVE', 'REFUND_REVERSED', payment.id, { type: 'SYSTEM', id: null });
  }

  /** For the refund preview: whether a refund of this payment ends premium at once (BR-715), as `revoke` would. */
  async refundEndsAccess(db: Tx | PrismaService, payment: Payment): Promise<boolean> {
    if (!payment.subscriptionId) return false;
    const subscription = await db.subscription.findUniqueOrThrow({ where: { id: payment.subscriptionId } });
    if (LIVE_SUBSCRIPTION.includes(subscription.status)) return true;
    const credit = await this.creditOf(db, payment, subscription);
    if (!credit) return false;
    const next = await db.subscription.findUniqueOrThrow({
      where: { id: credit.successorId },
      include: { plan: true },
    });
    const now = this.clock.now();
    return this.inFirstPeriod(next, credit) && next.currentPeriodEnd > now && plainEnd(next) <= now;
  }

  /** Subscriptions of Stripe, Apple and Google are backlog U-01: there is no account to receive them. */
  applySubscription(truth: SubscriptionTruth): Promise<ApplySubscriptionResult> {
    return Promise.reject(
      new AppError('INTEGRATION_AWAITING_CONFIGURATION', { integration: truth.providerKey || truth.store }),
    );
  }

  // ---- reading ----------------------------------------------------------------------------------

  /** BR-610: every source together; benefits are the union, or the FREE plan. */
  async overview(userId: string, locale: string): Promise<PremiumOverview> {
    const now = this.clock.now();
    const [effective, rows] = await Promise.all([
      this.entitlements.effective(userId, now),
      this.prisma.entitlement.findMany({
        where: { userId, state: { in: ['ACTIVE', 'GRACE', 'ON_HOLD', 'PAUSED'] } },
        include: {
          plan: { include: { translations: true } },
          subscription: { include: { nextPlan: { include: { translations: true } } } },
        },
        orderBy: [{ accessUntil: 'desc' }, { id: 'asc' }],
      }),
    ]);
    const items: PremiumEntitlement[] = rows.map((row) => ({
      id: row.id,
      source: row.source,
      state: row.state,
      tier: row.plan?.tier ?? row.planTier,
      planId: row.planId,
      planName: row.plan ? planName(row.plan, locale) : null,
      store: row.subscription?.provider ?? null,
      autoRenew: row.autoRenew,
      isTrial: false,
      startsAt: iso(row.startsAt),
      periodEnd: iso(row.periodEnd),
      graceEndsAt: isoOrNull(row.graceEndsAt),
      pausedUntil: isoOrNull(row.subscription?.pausedUntil ?? null),
      accessUntil: isoOrNull(row.accessUntil),
      subscriptionId: row.subscriptionId,
      nextPlanName: row.subscription?.nextPlan ? planName(row.subscription.nextPlan, locale) : null,
      manageUrl: null,
    }));
    const live = new Set(effective.entitlements.map((item) => item.id));
    const { tier: _tier, ...benefits } = effective.benefits;
    const best = rows.filter((row) => live.has(row.id)).map((row) => row.plan?.tier ?? row.planTier);
    return {
      isActive: live.size > 0,
      accessUntil: isoOrNull(effective.accessUntil),
      tier: best.sort((a, b) => TIERS.indexOf(b) - TIERS.indexOf(a))[0] ?? 'FREE',
      benefits,
      items,
    };
  }

  // ---- internals --------------------------------------------------------------------------------

  /**
   * A new plan, an upgrade that ends the old one, or the same plan paid again in GRACE or ON_HOLD. Null when a live plan
   * that the order did not name is in the way (BR-611): nothing is superseded or delivered, and finance refunds it.
   */
  private async started(
    tx: Tx,
    payment: Payment,
    order: CheckoutSession,
    truth: PurchaseTruth,
    plan: PlanRow,
    storeProductId: string,
  ): Promise<string | null> {
    const start = payment.capturedAt ?? this.clock.now();
    const live = await tx.subscription.findMany({
      where: {
        userId: order.userId,
        planGroup: plan.planGroup,
        provider: 'GATEWAY',
        status: { in: [...LIVE_SUBSCRIPTION] },
      },
    });
    const open = live.find(
      (row) =>
        row.planId === plan.id &&
        row.providerKey === order.providerKey &&
        ['IN_GRACE', 'ON_HOLD'].includes(row.status),
    );
    const unnamed = live.filter((row) => row.id !== order.replacesSubscriptionId);
    if (!open && unnamed.length > 0) {
      await this.billing.flag(tx, 'STATUS_MISMATCH', payment, {
        reason: 'a live plan that the order did not replace',
        subscriptionIds: unnamed.map((row) => row.id),
      });
      return null;
    }
    const method = await this.saveMethod(tx, payment, order, truth);
    const end = (extraDays: number) => addMs(start, (periodDaysOf(plan) + extraDays) * DAY);
    const renewal = {
      autoRenew: method !== null,
      nextChargeAt: method ? end(0) : null,
      renewalAmountMinor: order.renewalAmountMinor,
      renewalCurrency: order.currency,
      renewalTermsVersion: order.recurringConsentVersion,
    };
    if (open) {
      const saved = await tx.subscription.update({
        where: { id: open.id },
        data: {
          ...renewal,
          savedPaymentMethodId: method?.id ?? open.savedPaymentMethodId,
          status: 'ACTIVE',
          currentPeriodStart: start,
          currentPeriodEnd: end(0),
          graceUntil: null,
          holdUntil: null,
          chargeAttempts: 0,
          nextPlanId: null,
          periodValueMinor: payment.grossMinor,
          version: { increment: 1 },
        },
        include: { plan: { include: { translations: true } } },
      });
      await this.entitle(tx, saved, 'ACTIVE', 'RECOVERED', payment.id, { type: 'SYSTEM', id: null });
      return saved.id;
    }
    const replaced = live.find((row) => row.id === order.replacesSubscriptionId);
    // The credit of BR-613 counts only while the old plan still runs and was not refunded. The days shown when the page
    // opened are kept; if the old plan renewed meanwhile, the period it just paid is counted instead.
    const credited = replaced && ['ACTIVE', 'IN_GRACE'].includes(replaced.status) ? replaced : null;
    const extraDays = credited
      ? Math.max(order.extraDays, await this.creditNow(tx, credited, plan, payment, start))
      : 0;
    if (extraDays > 0) {
      await tx.payment.update({
        where: { id: payment.id },
        data: { verificationFacts: { ...factsOf(payment), upgradeExtraDays: extraDays } },
      });
    }
    const id = this.crypto.newId();
    if (replaced) {
      await tx.subscription.update({
        where: { id: replaced.id },
        data: {
          status: 'EXPIRED',
          autoRenew: false,
          nextChargeAt: null,
          nextPlanId: null,
          graceUntil: null,
          holdUntil: null,
        },
      });
    }
    const created = await tx.subscription.create({
      data: {
        id,
        userId: order.userId,
        planId: plan.id,
        planGroup: plan.planGroup,
        provider: 'GATEWAY',
        providerKey: order.providerKey,
        providerSubscriptionId: order.merchantReference,
        storeProductId,
        status: 'ACTIVE',
        ...renewal,
        nextChargeAt: method ? end(extraDays) : null,
        savedPaymentMethodId: method?.id ?? null,
        currentPeriodStart: start,
        currentPeriodEnd: end(extraDays),
        periodValueMinor:
          payment.grossMinor + Math.floor((extraDays * payment.grossMinor) / periodDaysOf(plan)),
        environment: payment.environment,
        isTest: payment.isTest,
      },
      include: { plan: { include: { translations: true } } },
    });
    if (replaced) {
      const ended = await tx.subscription.update({
        where: { id: replaced.id },
        data: {
          status: 'SUPERSEDED',
          supersededById: id,
          cancelReason: 'PLAN_CHANGED',
          version: { increment: 1 },
        },
        include: { plan: { include: { translations: true } } },
      });
      await this.entitle(tx, ended, 'EXPIRED', 'PLAN_CHANGED', null, { type: 'SYSTEM', id: null });
    }
    await this.entitle(tx, created, 'ACTIVE', credited ? 'PLAN_CHANGED' : 'PURCHASED', payment.id, {
      type: 'SYSTEM',
      id: null,
    });
    return id;
  }

  /** BR-613 by value for the period the old plan has at this moment, in the currency of the new payment. */
  private async creditNow(
    tx: Tx,
    old: Subscription,
    plan: PlanRow,
    payment: Payment,
    at: Date,
  ): Promise<number> {
    const period = old.nextPlanId ? await this.termsOfPeriod(tx, old) : old;
    if (period.renewalCurrency !== payment.currency) return 0;
    return upgradeCredit({
      periodValueMinor: old.periodValueMinor ?? 0,
      periodStart: old.currentPeriodStart,
      periodEnd: old.currentPeriodEnd,
      at,
      newPriceMinor: payment.grossMinor,
      newPeriodDays: periodDaysOf(plan),
    }).extraDays;
  }

  /** A charge of this server came through: the next period, on the plan chosen for it (BR-613 downgrade). */
  private async renewed(tx: Tx, payment: Payment, subscriptionId: string, plan: PlanRow): Promise<boolean> {
    const subscription = await this.lock(tx, subscriptionId);
    if (!LIVE_SUBSCRIPTION.includes(subscription.status)) {
      // The bank finished a charge after the plan had ended: no period to extend, so finance refunds it (BR-726).
      await this.billing.flag(tx, 'STATUS_MISMATCH', payment, {
        subscriptionId,
        subscriptionStatus: subscription.status,
      });
      return false;
    }
    // In GRACE the access never stopped, so the new period continues the old one; after ON_HOLD it starts now.
    const start =
      subscription.status === 'ON_HOLD'
        ? (payment.capturedAt ?? this.clock.now())
        : subscription.currentPeriodEnd;
    const end = addMs(start, periodDaysOf(plan) * DAY);
    const saved = await tx.subscription.update({
      where: { id: subscription.id },
      data: {
        planId: plan.id,
        nextPlanId: null,
        status: 'ACTIVE',
        currentPeriodStart: start,
        currentPeriodEnd: end,
        graceUntil: null,
        holdUntil: null,
        chargeAttempts: 0,
        nextChargeAt: subscription.autoRenew ? end : null,
        periodValueMinor: payment.grossMinor,
        version: { increment: 1 },
      },
      include: { plan: { include: { translations: true } } },
    });
    await this.entitle(
      tx,
      saved,
      'ACTIVE',
      subscription.status === 'ACTIVE' ? 'RENEWED' : 'RECOVERED',
      payment.id,
      { type: 'SYSTEM', id: null },
    );
    return true;
  }

  /**
   * The upgrade credit that `payment` paid for, or null. Only the payment of the period that the upgrade counted (the
   * last one of the old plan) brought extra days; they are kept on the payment that started the new plan.
   */
  private async creditOf(
    db: Tx | PrismaService,
    payment: Payment,
    old: Subscription,
  ): Promise<UpgradeCredit | null> {
    if (old.status !== 'SUPERSEDED' || !old.supersededById) return null;
    if ((await this.lastPayment(db, old.id))?.id !== payment.id) return null;
    const first = await db.payment.findFirst({
      where: { subscriptionId: old.supersededById, kind: 'SUBSCRIPTION_INITIAL', capturedAt: { not: null } },
      orderBy: [{ capturedAt: 'asc' }, { id: 'asc' }],
    });
    if (!first) return null;
    const facts = factsOf(first);
    const extraDays = typeof facts.upgradeExtraDays === 'number' ? facts.upgradeExtraDays : 0;
    if (extraDays <= 0) return null;
    const takenMs = typeof facts.upgradeTakenMs === 'number' ? facts.upgradeTakenMs : 0;
    return { payment: first, successorId: old.supersededById, extraDays, takenMs };
  }

  /** BR-613: a refund or dispute of the old payment takes the extra days back from the new plan, at most down to now. */
  private async takeCredit(
    tx: Tx,
    payment: Payment,
    old: Subscription,
    event: 'REFUNDED' | 'REVOKED',
  ): Promise<void> {
    if (!old.supersededById) return;
    const next = await this.lock(tx, old.supersededById);
    const credit = await this.creditOf(tx, payment, old);
    // After its first period the extra days are used up: nothing is left to take.
    if (!credit || !this.inFirstPeriod(next, credit)) return;
    const end = new Date(Math.max(plainEnd(next).getTime(), this.clock.now().getTime()));
    if (end >= next.currentPeriodEnd) return;
    await this.noteTaken(tx, credit, credit.takenMs + (next.currentPeriodEnd.getTime() - end.getTime()));
    const saved = await tx.subscription.update({
      where: { id: next.id },
      data: {
        currentPeriodEnd: end,
        nextChargeAt: next.nextChargeAt ? end : null,
        periodValueMinor: credit.payment.grossMinor,
        version: { increment: 1 },
      },
      include: { plan: { include: { translations: true } } },
    });
    await this.entitle(tx, saved, 'ACTIVE', event, payment.id, { type: 'SYSTEM', id: null });
  }

  /** The time taken comes back to the new plan; if that plan ended since, a person gives it back. */
  private async giveCredit(tx: Tx, payment: Payment, old: Subscription): Promise<void> {
    if (!old.supersededById) return;
    const next = await this.lock(tx, old.supersededById);
    const credit = await this.creditOf(tx, payment, old);
    if (!credit || credit.takenMs <= 0) return;
    await this.noteTaken(tx, credit, 0);
    if (next.status !== 'ACTIVE') {
      await this.billing.flag(tx, 'STATUS_MISMATCH', payment, {
        reason: 'extra days of an upgrade to give back',
        subscriptionId: next.id,
        takenMs: credit.takenMs,
      });
      return;
    }
    const end = addMs(next.currentPeriodEnd, credit.takenMs);
    const gross = credit.payment.grossMinor;
    const saved = await tx.subscription.update({
      where: { id: next.id },
      data: {
        currentPeriodEnd: end,
        nextChargeAt: next.nextChargeAt ? end : null,
        ...(this.inFirstPeriod(next, credit)
          ? { periodValueMinor: gross + Math.floor((credit.extraDays * gross) / periodDaysOf(next.plan)) }
          : {}),
        version: { increment: 1 },
      },
      include: { plan: { include: { translations: true } } },
    });
    await this.entitle(tx, saved, 'ACTIVE', 'REFUND_REVERSED', payment.id, { type: 'SYSTEM', id: null });
  }

  private noteTaken(tx: Tx, credit: UpgradeCredit, takenMs: number) {
    return tx.payment.update({
      where: { id: credit.payment.id },
      data: { verificationFacts: { ...factsOf(credit.payment), upgradeTakenMs: takenMs } },
    });
  }

  /** The new plan still runs the period that the upgrade started, with the extra days in it. */
  private inFirstPeriod(next: Subscription, credit: UpgradeCredit): boolean {
    return (
      next.status === 'ACTIVE' && next.currentPeriodStart.getTime() === credit.payment.capturedAt?.getTime()
    );
  }

  /** What the running period was paid with: the price and currency that renew it when no change waits (BR-613, BR-626). */
  private async termsOfPeriod(db: Tx | PrismaService, subscription: Subscription) {
    const last = await this.lastPayment(db, subscription.id);
    return last
      ? { renewalAmountMinor: last.grossMinor, renewalCurrency: last.currency }
      : { renewalAmountMinor: null, renewalCurrency: subscription.renewalCurrency };
  }

  /** The payment of the running or last period. A payment that delivered nothing names no subscription. */
  private lastPayment(db: Tx | PrismaService, subscriptionId: string): Promise<Payment | null> {
    return db.payment.findFirst({
      where: { subscriptionId, capturedAt: { not: null } },
      orderBy: [{ capturedAt: 'desc' }, { id: 'desc' }],
    });
  }

  /** The card of a renewing plan, sealed; the token never leaves the server. */
  private async saveMethod(tx: Tx, payment: Payment, order: CheckoutSession, truth: PurchaseTruth) {
    if (!truth.savedMethod || order.renewalAmountMinor === null) return null;
    const id = this.crypto.newId();
    const sealed = this.crypto.seal(truth.savedMethod.token, `saved-method:${id}`);
    return tx.savedPaymentMethod.create({
      data: {
        id,
        userId: order.userId,
        provider: 'GATEWAY',
        providerKey: order.providerKey,
        kind: truth.savedMethod.kind,
        last4: truth.savedMethod.last4,
        expiryMonth: truth.savedMethod.expiryMonth,
        expiryYear: truth.savedMethod.expiryYear,
        tokenCiphertext: new Uint8Array(sealed.ciphertext),
        tokenIv: new Uint8Array(sealed.iv),
        tokenAuthTag: new Uint8Array(sealed.authTag),
        keyVersion: sealed.keyVersion,
        consentAt: order.recurringConsentAt ?? this.clock.now(),
        consentVersion: order.recurringConsentVersion ?? RENEWAL_TERMS_VERSION,
        isTest: payment.isTest,
      },
    });
  }

  /** The entitlement of a subscription follows it in the same transaction (BR-603). */
  async entitle(
    tx: Tx,
    subscription: SubscriptionRow,
    to: EntitlementTransition['to'],
    event: Event,
    paymentId: string | null,
    actor: EntitlementTransition['actor'],
  ): Promise<void> {
    const access =
      to === 'ACTIVE' ? subscription.currentPeriodEnd : to === 'GRACE' ? subscription.graceUntil : null;
    await this.entitlements.apply(tx, {
      userId: subscription.userId,
      source: 'SUBSCRIPTION',
      subscriptionId: subscription.id,
      planId: subscription.planId,
      paymentId,
      promotionId: null,
      to,
      startsAt: subscription.currentPeriodStart,
      periodEnd: subscription.currentPeriodEnd,
      graceEndsAt: subscription.graceUntil,
      accessUntil: access,
      autoRenew: subscription.autoRenew,
      benefits: benefitsOf(subscription.plan),
      event,
      webhookEventId: null,
      actor,
      isTest: subscription.isTest,
    });
  }

  /** BR-613 at one instant: NOW for an upgrade in the same currency, PERIOD_END for everything else. */
  private async quote(
    subscription: Subscription,
    planId: string,
    countryCode: string | null,
    at: Date,
    db: Tx | PrismaService = this.prisma,
  ): Promise<Quote> {
    if (subscription.provider !== 'GATEWAY' || subscription.status !== 'ACTIVE' || !subscription.autoRenew) {
      throw new AppError('INVALID_STATE', { currentState: subscription.status });
    }
    if (planId === subscription.planId)
      throw new AppError('INVALID_STATE', { currentState: subscription.status });
    const product = await db.product.findFirst({
      where: { planId, type: 'SUBSCRIPTION', isActive: true },
      include: { plan: { include: { translations: true } } },
    });
    const plan = product?.plan;
    if (!product || !plan?.isActive || plan.period === 'NONE' || plan.planGroup !== subscription.planGroup) {
      throw new AppError('PRODUCT_NOT_AVAILABLE');
    }
    const price = await this.products.webPrice(db, product.id, countryCode);
    if (!price) throw new AppError('PRODUCT_NOT_AVAILABLE');
    const current = await db.subscriptionPlan.findUniqueOrThrow({ where: { id: subscription.planId } });
    const paid = subscription.periodValueMinor ?? 0;
    // A change that waits for the period end has put its own price and currency in the renewal fields already.
    const period = subscription.nextPlanId ? await this.termsOfPeriod(db, subscription) : subscription;
    const upgrade =
      price.currency === period.renewalCurrency &&
      isUpgrade(
        { ...current, priceMinor: period.renewalAmountMinor ?? paid },
        { ...plan, priceMinor: price.amountMinor },
      );
    const money = (amountMinor: number) => ({ amountMinor, currency: price.currency });
    const newDays = periodDaysOf(plan);
    if (!upgrade) {
      const preview: SubscriptionPlanChangePreview = {
        starts: 'PERIOD_END',
        effectiveAt: iso(subscription.currentPeriodEnd),
        dueNow: money(0),
        credit: money(0),
        extraDays: 0,
        renewalPrice: money(price.amountMinor),
        renewsAt: iso(subscription.currentPeriodEnd),
        quotedAt: iso(at),
      };
      return { preview, plan, productId: product.id, price };
    }
    const { credit, extraDays } = upgradeCredit({
      periodValueMinor: paid,
      periodStart: subscription.currentPeriodStart,
      periodEnd: subscription.currentPeriodEnd,
      at,
      newPriceMinor: price.amountMinor,
      newPeriodDays: newDays,
    });
    const preview: SubscriptionPlanChangePreview = {
      starts: 'NOW',
      effectiveAt: iso(at),
      dueNow: money(price.amountMinor),
      credit: money(credit),
      extraDays,
      renewalPrice: money(price.amountMinor),
      renewsAt: iso(addMs(at, (newDays + extraDays) * DAY)),
      quotedAt: iso(at),
    };
    return { preview, plan, productId: product.id, price };
  }

  private isFresh(quotedAt: Date): boolean {
    const age = this.clock.now().getTime() - quotedAt.getTime();
    return age >= 0 && age <= QUOTE_TTL_MS;
  }

  /**
   * BR-611: one plan order of a group waits at the bank at a time. An order whose page was never handed out cannot be
   * paid any more, so it gives way, for example to a retry after the bank did not answer.
   */
  private async oneOpenOrder(tx: Tx, userId: string, planGroup: string): Promise<void> {
    const open = await tx.checkoutSession.findMany({
      where: {
        userId,
        purpose: 'SUBSCRIPTION_INITIAL',
        status: { in: ['CREATED', 'REDIRECTED'] },
        expiresAt: { gt: this.clock.now() },
        product: { plan: { planGroup } },
      },
      select: { id: true, status: true },
    });
    if (open.some((order) => order.status === 'REDIRECTED')) throw new AppError('CONFLICT');
    if (open.length === 0) return;
    await tx.checkoutSession.updateMany({
      where: { id: { in: open.map((order) => order.id) }, status: 'CREATED' },
      data: { status: 'CANCELLED' },
    });
  }

  private liveWebPlan(
    db: Tx | PrismaService,
    userId: string,
    planGroup: string,
  ): Promise<Subscription | null> {
    return db.subscription.findFirst({
      where: { userId, planGroup, provider: 'GATEWAY', status: { in: [...LIVE_SUBSCRIPTION] } },
      orderBy: { createdAt: 'desc' },
    });
  }

  private async own(
    db: Tx | PrismaService,
    user: UserActor,
    subscriptionId: string,
    forUpdate = false,
  ): Promise<SubscriptionRow> {
    if (forUpdate)
      await (db as Tx).$queryRaw`SELECT id FROM subscriptions WHERE id = ${subscriptionId}::uuid FOR UPDATE`;
    const subscription = await db.subscription.findUnique({
      where: { id: subscriptionId },
      include: { plan: { include: { translations: true } } },
    });
    if (!subscription || subscription.userId !== user.userId) throw notFound('subscription');
    if (subscription.provider !== 'GATEWAY')
      throw new AppError('INTEGRATION_AWAITING_CONFIGURATION', { integration: subscription.provider });
    return subscription;
  }

  async lock(tx: Tx, subscriptionId: string): Promise<SubscriptionRow> {
    await tx.$queryRaw`SELECT id FROM subscriptions WHERE id = ${subscriptionId}::uuid FOR UPDATE`;
    return tx.subscription.findUniqueOrThrow({
      where: { id: subscriptionId },
      include: { plan: { include: { translations: true } } },
    });
  }
}

const TIERS = ['FREE', 'BASIC', 'STANDARD', 'CUSTOM', 'PREMIUM'] as const;

const factsOf = (payment: Payment): Prisma.JsonObject =>
  (payment.verificationFacts as Prisma.JsonObject | null) ?? {};

/** The end of the running period without any extra days. */
const plainEnd = (subscription: Subscription & { plan: SubscriptionPlan }): Date =>
  addMs(subscription.currentPeriodStart, periodDaysOf(subscription.plan) * DAY);
