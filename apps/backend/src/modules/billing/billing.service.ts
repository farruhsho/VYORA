import type { ActorType, SubscriptionPlanChangePreview } from '@platform/contracts';
import { Injectable, Logger } from '@nestjs/common';
import { Prisma, type CheckoutSession, type Payment, type PaymentEventType, type Refund } from '@prisma/client';
import { AppError, notFound } from '../../common/errors/app-error';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { AuditService } from '../../kernel/audit/audit.service';
import type { UserActor } from '../../kernel/context/actor';
import { Clock } from '../../kernel/clock/clock';
import { CryptoService } from '../../kernel/crypto/crypto.service';
import { OutboxService } from '../../kernel/events/outbox.service';
import { JobsService } from '../../kernel/jobs/jobs.service';
import { MetricsService } from '../../kernel/metrics/metrics.service';
import { contentHash } from '../../kernel/util/canonical-json';
import { BillingMails } from './billing.mails';
import {
  BillingWallet,
  PlanFulfilments,
  isHostedCheckout,
  type ApplyPurchaseResult,
  type ApplySubscriptionResult,
  type DisputeCommand,
  type PlanFulfilment,
  type PurchaseTruth,
  type RefundTruth,
  type SubscriptionTruth,
} from './billing.types';
import { PaymentProvidersService } from './payment-providers.service';
import { PurchaseRules } from './purchase-rules.service';
import { coinsToTake, estimatedFee, unitMicros } from './refund-math';

const PLAN_KINDS: readonly Payment['kind'][] = ['SUBSCRIPTION_INITIAL', 'SUBSCRIPTION_RENEWAL', 'PREMIUM_PASS'];
/** The `payment_providers` row of each store, for fees and the owner's switch (stores/store-purchases.service.ts). */
const STORE_PROVIDER_ROWS: Partial<Record<Payment['provider'], string>> = {
  APPLE: 'apple-app-store',
  GOOGLE: 'google-play',
  STRIPE: 'stripe',
};
/** Payment states after the money was captured. */
const CAPTURED_STATES: readonly Payment['status'][] = [
  'COMPLETED',
  'REFUNDED',
  'PARTIALLY_REFUNDED',
  'CHARGEBACK_OPEN',
  'CHARGEBACK_LOST',
];
const LIVE_REFUND_STATES: readonly Refund['status'][] = ['PENDING', 'SUCCEEDED'];
const MONEY_BACK_KINDS: readonly Refund['kind'][] = ['REFUND', 'VOIDED_PURCHASE', 'CHARGEBACK'];

export interface Actorish {
  type: ActorType;
  id: string | null;
}

/**
 * The money core of billing (ARCHITECTURE 11.1): turns a verified provider truth into one payment, one credit or plan,
 * one receipt; and refunds or disputes into one clawback. Every method holds the row lock of the payment.
 */
@Injectable()
export class BillingService {
  private readonly logger = new Logger(BillingService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly wallet: BillingWallet,
    private readonly providers: PaymentProvidersService,
    private readonly rules: PurchaseRules,
    private readonly plans: PlanFulfilments,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
    private readonly jobs: JobsService,
    private readonly metrics: MetricsService,
    private readonly crypto: CryptoService,
    private readonly mails: BillingMails,
    private readonly clock: Clock,
  ) {}

  /**
   * Steps 1 to 7 of ARCHITECTURE 11.1 in one transaction. `truth` comes from the API of the provider; it is matched with
   * our order by its merchant reference. A truth that differs from the order in amount, currency, provider, test mode or
   * owner credits nobody: the payment is kept for finance and an alert is raised (BR-416, TV-48).
   */
  async applyPurchase(truth: PurchaseTruth, boundUserId: string): Promise<ApplyPurchaseResult> {
    if (!truth.merchantReference) throw new AppError('INVALID_STATE', { currentState: 'NO_REFERENCE' });
    return this.prisma.inTransaction(async (tx) => {
      const order = await this.lockOrder(tx, truth.merchantReference!);
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`purchase:${order.userId}`}, 0))`;
      const mismatch = this.mismatchOf(order, truth, boundUserId);
      if (mismatch) {
        await this.raiseMismatch(tx, order, truth, mismatch);
        return { paymentId: '', credited: 0, duplicate: false };
      }
      const payment = await this.upsertPayment(tx, order, truth);
      await this.event(tx, payment, eventOf(truth.state), truth);
      if (CAPTURED_STATES.includes(payment.status)) {
        await this.completeOrder(tx, order, payment.id);
        return { paymentId: payment.id, credited: payment.coinsCredited, duplicate: true };
      }
      if (truth.state !== 'CAPTURED') {
        const status = truth.state === 'AUTHORIZED' ? 'AUTHORIZED' : truth.state === 'PENDING' ? payment.status : 'FAILED';
        if (status !== payment.status) {
          await tx.payment.update({
            where: { id: payment.id },
            data: {
              status,
              authorizedAt: truth.authorizedAt ?? payment.authorizedAt ?? (status === 'AUTHORIZED' ? this.clock.now() : null),
              // The status request of the provider is the verification, also of an authorization (BR-401).
              verifiedAt: status === 'AUTHORIZED' ? (payment.verifiedAt ?? this.clock.now()) : payment.verifiedAt,
            },
          });
        }
        return { paymentId: payment.id, credited: 0, duplicate: false };
      }
      const now = this.clock.now();
      const captured = await tx.payment.update({
        where: { id: payment.id },
        data: {
          status: 'COMPLETED',
          authorizedAt: payment.authorizedAt ?? truth.authorizedAt ?? now,
          capturedAt: truth.capturedAt ?? now,
          verifiedAt: payment.verifiedAt ?? now,
          withdrawalWaiverAt: order.withdrawalWaiverAt,
          withdrawalWaiverVersion: order.withdrawalWaiverVersion,
          verificationFacts: truth.facts as Prisma.InputJsonObject,
        },
      });
      // A sandbox payment delivers to a test account only (TV-23): an ordinary one gets no coins, no plan and no mail.
      const delivers = !captured.isTest || (await this.isTestAccount(tx, captured.userId));
      const credited = order.purpose === 'COIN_PACK' && delivers ? await this.creditCoins(tx, order, captured) : 0;
      if (PLAN_KINDS.includes(order.purpose) && delivers) await this.planFulfilment().fulfil(tx, { payment: captured, order, truth });
      if (credited > 0) await tx.payment.update({ where: { id: payment.id }, data: { coinsCredited: credited } });
      await this.completeOrder(tx, order, payment.id);
      await this.queueReceipt(tx, captured, null, 'SALE', captured.grossMinor);
      await this.outbox.publish(tx, 'payment.completed', { paymentId: payment.id, userId: order.userId, isTest: captured.isTest });
      if (delivers) await this.mails.queue(tx, order.userId, 'billing.receipt', { paymentId: payment.id });
      this.audit.record(tx, {
        action: 'billing.payment.complete',
        entityType: 'payment',
        entityId: payment.id,
        after: { status: 'COMPLETED', coinsCredited: credited, grossMinor: captured.grossMinor, currency: captured.currency },
      });
      return { paymentId: payment.id, credited, duplicate: false };
    });
  }

  /** Store and gateway subscriptions are owned by the plans module (part b of W2-3). */
  applySubscription(truth: SubscriptionTruth, boundUserId: string): Promise<ApplySubscriptionResult> {
    return this.planFulfilment().applySubscription(truth, boundUserId);
  }

  previewPlanChange(user: UserActor, planId: string, subscriptionId: string | null = null): Promise<SubscriptionPlanChangePreview> {
    return this.planFulfilment().previewPlanChange(user, subscriptionId, planId);
  }

  /** Premium that a refund of this payment ends at once (BR-715), as the refund preview shows it. */
  async refundEndsPremium(db: Tx | PrismaService, payment: Payment): Promise<boolean> {
    return PLAN_KINDS.includes(payment.kind) && (await this.planFulfilment().refundEndsAccess(db, payment));
  }

  /**
   * A refund or void the provider reports (BR-700): idempotent by its id. All refunds together never exceed the captured
   * money (BR-728): the database refuses the one that would, and that one becomes a reconciliation item.
   */
  applyRefund(truth: RefundTruth): Promise<{ refundId: string; duplicate: boolean }> {
    return this.prisma.inTransaction((tx) => this.refundIn(tx, truth));
  }

  /**
   * Refunds the bank made without us, for example in its merchant portal, read from its list for one payment (BR-700).
   * Our own refund that waits for an answer, or that the bank took without naming its id, is matched by amount and never
   * counted twice (BR-728). Returns how many refunds were new.
   */
  async syncRefunds(paymentId: string): Promise<number> {
    const payment = await this.prisma.payment.findUnique({ where: { id: paymentId } });
    if (!payment || payment.provider !== 'GATEWAY' || !CAPTURED_STATES.includes(payment.status)) return 0;
    const provider = await this.providers.byKey(payment.providerKey);
    const adapter = this.providers.adapterOf(provider);
    if (!isHostedCheckout(adapter) || !adapter.listRefunds) return 0;
    const ref = { transactionId: payment.providerTransactionId, productId: null, environment: payment.environment };
    let added = 0;
    for (const item of await adapter.listRefunds(provider, ref)) {
      if (item.state !== 'SUCCEEDED') continue;
      const isNew = await this.prisma.inTransaction(async (tx) => {
        await this.lockPayment(tx, payment.id);
        const ours = await tx.refund.findMany({ where: { paymentId: payment.id, kind: 'REFUND' }, orderBy: { createdAt: 'asc' } });
        if (ours.some((refund) => refund.providerRefundId === item.providerRefundId)) return false;
        const unnamed = ours.find(
          (refund) =>
            refund.providerRefundId === null &&
            refund.status !== 'FAILED' &&
            refund.amountMinor === item.amount.amountMinor &&
            refund.currency === item.amount.currency,
        );
        if (unnamed) {
          // A waiting one is finished by `billing.refund`; a finished one learns the id of the bank.
          if (unnamed.status === 'SUCCEEDED') await tx.refund.update({ where: { id: unnamed.id }, data: { providerRefundId: item.providerRefundId } });
          return false;
        }
        const result = await this.refundIn(tx, {
          store: 'GATEWAY',
          providerKey: payment.providerKey,
          transactionId: payment.providerTransactionId,
          kind: 'REFUND',
          providerRefundId: item.providerRefundId,
          amount: item.amount,
          occurredAt: item.occurredAt ?? this.clock.now(),
          isTest: payment.isTest,
        });
        return result.refundId !== '' && !result.duplicate;
      });
      if (isNew) added++;
    }
    return added;
  }

  private async refundIn(tx: Tx, truth: RefundTruth): Promise<{ refundId: string; duplicate: boolean }> {
    const payment = await this.lockPaymentByTransaction(tx, truth);
    const known = await tx.refund.findFirst({
      where: { provider: truth.store, providerKey: truth.providerKey, providerRefundId: truth.providerRefundId },
    });
    if (known) return { refundId: known.id, duplicate: true };
    if (truth.amount.currency !== payment.currency || truth.isTest !== payment.isTest) {
      await this.flag(tx, 'REFUND_MISMATCH', payment, { refund: truth.providerRefundId, amount: truth.amount.amountMinor, currency: truth.amount.currency });
      return { refundId: '', duplicate: false };
    }
    if (truth.kind !== 'CHARGEBACK' && (await this.moneyBack(tx, payment.id)) + truth.amount.amountMinor > payment.grossMinor) {
      await this.flag(tx, 'REFUND_MISMATCH', payment, { refund: truth.providerRefundId, amount: truth.amount.amountMinor });
      return { refundId: '', duplicate: false };
    }
    const refund = await tx.refund.create({
      data: {
        paymentId: payment.id,
        provider: payment.provider,
        providerKey: payment.providerKey,
        providerRefundId: truth.providerRefundId,
        kind: truth.kind,
        status: truth.kind === 'CHARGEBACK' ? 'PENDING' : 'SUCCEEDED',
        initiator: payment.provider === 'APPLE' || payment.provider === 'GOOGLE' ? 'STORE' : 'PSP',
        amountMinor: truth.amount.amountMinor,
        currency: payment.currency,
        usdMicros: await this.rules.usdMicros(tx, truth.amount.amountMinor, payment.currency, truth.occurredAt),
        isTest: payment.isTest,
        occurredAt: truth.occurredAt,
      },
    });
    await this.takeBack(tx, payment, refund, { type: 'SYSTEM', id: null });
    if (truth.kind === 'CHARGEBACK') {
      await this.disputeOpened(tx, payment, refund);
    } else {
      await this.refundSucceeded(tx, refund.id, null);
    }
    return { refundId: refund.id, duplicate: false };
  }

  /**
   * A dispute of the bank, from its webhook or entered by finance from its letter (BR-720..722). OPENED takes the coins
   * that no refund took yet and blocks web purchases; WON gives them back (BR-712); LOST makes it final with the fee.
   * The caller holds the transaction; the payment row is locked here.
   */
  async applyDispute(tx: Tx, cmd: DisputeCommand): Promise<{ refundId: string }> {
    const payment = await this.lockPayment(tx, cmd.paymentId);
    const occurredAt = cmd.occurredAt ?? this.clock.now();
    if (cmd.state === 'OPENED') {
      if (!CAPTURED_STATES.includes(payment.status)) throw new AppError('INVALID_STATE', { currentState: payment.status });
      if (cmd.amount.currency !== payment.currency) throw new AppError('INVALID_STATE', { currentState: 'CURRENCY' });
      const known = await tx.refund.findFirst({
        where: { provider: payment.provider, providerKey: payment.providerKey, providerRefundId: cmd.reference },
      });
      if (known) throw new AppError('UNIQUE_CONSTRAINT');
      const refund = await tx.refund.create({
        data: {
          paymentId: payment.id,
          provider: payment.provider,
          providerKey: payment.providerKey,
          providerRefundId: cmd.reference,
          kind: 'CHARGEBACK',
          status: 'PENDING',
          initiator: 'PSP',
          initiatedById: cmd.actor.type === 'USER' ? cmd.actor.id : null,
          reason: cmd.reason?.slice(0, 200) ?? null,
          amountMinor: cmd.amount.amountMinor,
          feeMinor: cmd.feeMinor ?? 0,
          currency: payment.currency,
          usdMicros: await this.rules.usdMicros(tx, cmd.amount.amountMinor, payment.currency, occurredAt),
          isTest: payment.isTest,
          occurredAt,
        },
      });
      await this.takeBack(tx, payment, refund, cmd.actor);
      await this.disputeOpened(tx, payment, refund);
      return { refundId: refund.id };
    }
    const dispute = await tx.refund.findFirst({
      where: { paymentId: payment.id, kind: 'CHARGEBACK', providerRefundId: cmd.reference },
    });
    if (!dispute) throw notFound('dispute');
    if (dispute.status !== 'PENDING') throw new AppError('INVALID_STATE', { currentState: dispute.status });
    const feeMinor = cmd.feeMinor ?? dispute.feeMinor;
    if (cmd.state === 'LOST') {
      await tx.refund.update({ where: { id: dispute.id }, data: { status: 'SUCCEEDED', feeMinor } });
      await tx.payment.update({ where: { id: payment.id }, data: { status: 'CHARGEBACK_LOST' } });
      await this.event(tx, payment, 'CHARGEBACK_LOST', null, cmd.actor, `dispute-lost:${dispute.id}`);
      return { refundId: dispute.id };
    }
    // WON: the bank keeps nothing. The coins come back and the block ends, unless BR-713 applies.
    await tx.refund.update({ where: { id: dispute.id }, data: { status: 'FAILED', feeMinor } });
    await this.giveBack(tx, payment, dispute, 'DISPUTE_WON', `${dispute.providerRefundId}:won`, cmd.actor, occurredAt);
    await tx.payment.update({ where: { id: payment.id }, data: { status: await this.statusAfterRefunds(tx, payment) } });
    await this.event(tx, payment, 'CHARGEBACK_WON', null, cmd.actor, `dispute-won:${dispute.id}`);
    if (PLAN_KINDS.includes(payment.kind)) await this.planFulfilment().restore(tx, { payment });
    return { refundId: dispute.id };
  }

  // ---- shared with refunds -----------------------------------------------------------------------

  /** Row lock of a payment, the first business lock of every refund and dispute (ARCHITECTURE 4.4). */
  async lockPayment(tx: Tx, paymentId: string): Promise<Payment> {
    const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM payments WHERE id = ${paymentId}::uuid FOR UPDATE`;
    if (rows.length === 0) throw notFound('payment');
    return tx.payment.findUniqueOrThrow({ where: { id: paymentId } });
  }

  /** Money that refunds and disputes already took or are taking (BR-728). */
  async moneyBack(tx: Tx | PrismaService, paymentId: string, exceptRefundId?: string): Promise<number> {
    const sum = await tx.refund.aggregate({
      where: {
        paymentId,
        status: { in: [...LIVE_REFUND_STATES] },
        kind: { in: [...MONEY_BACK_KINDS] },
        ...(exceptRefundId ? { id: { not: exceptRefundId } } : {}),
      },
      _sum: { amountMinor: true },
    });
    return sum._sum.amountMinor ?? 0;
  }

  /**
   * BR-701: takes the coins of this refund row, or ends the plan of a plan payment. Writes the count and the operation
   * on the refund row.
   */
  async takeBack(tx: Tx, payment: Payment, refund: Refund, actor: Actorish): Promise<{ coins: number; debtCreated: number }> {
    if (PLAN_KINDS.includes(payment.kind)) {
      await this.planFulfilment().revoke(tx, { payment, cause: refund.kind === 'CHARGEBACK' ? 'CHARGEBACK' : 'REFUND' });
      return { coins: 0, debtCreated: 0 };
    }
    const coins = await this.coinsFor(tx, payment, refund.amountMinor, refund.id);
    if (coins === 0) return { coins: 0, debtCreated: 0 };
    const command = {
      userId: payment.userId,
      paymentId: payment.id,
      refundId: refund.id,
      kind: refund.kind === 'CHARGEBACK' ? ('CHARGEBACK_CLAWBACK' as const) : ('REFUND_CLAWBACK' as const),
      coins,
      idempotencyKey: `clawback:${refund.id}`,
      actor,
      isTest: payment.isTest,
    };
    const result = await this.wallet.clawback(tx, { ...command, requestHash: contentHash(command) });
    await tx.refund.update({
      where: { id: refund.id },
      data: { coinsClawedBack: coins, clawbackOperationId: result.operationId },
    });
    return { coins, debtCreated: result.debtCreated };
  }

  /** Coins the next refund of `amountMinor` takes, with every earlier refund, dispute and reversal of the payment. */
  async coinsFor(tx: Tx | PrismaService, payment: Payment, amountMinor: number, refundId?: string): Promise<number> {
    const taken = await tx.refund.aggregate({ where: { paymentId: payment.id }, _sum: { coinsClawedBack: true } });
    return coinsToTake({
      credited: payment.coinsCredited,
      gross: payment.grossMinor,
      refunded: (await this.moneyBack(tx, payment.id, refundId)) + amountMinor,
      alreadyTaken: taken._sum.coinsClawedBack ?? 0,
    });
  }

  /**
   * BR-712: a refund that failed or a dispute that was won. The debt it created is cancelled first, then the coins come
   * back; a reversal row with negative coins keeps the sum of BR-701 right.
   */
  async giveBack(
    tx: Tx,
    payment: Payment,
    refund: Refund,
    kind: 'REFUND_REVERSAL' | 'DISPUTE_WON',
    reference: string,
    actor: Actorish,
    at: Date,
  ): Promise<void> {
    if (PLAN_KINDS.includes(payment.kind) && kind === 'REFUND_REVERSAL') await this.planFulfilment().restore(tx, { payment });
    if (refund.coinsClawedBack <= 0 || !refund.clawbackOperationId) return;
    await this.wallet.reverseClawback(tx, {
      clawbackOperationId: refund.clawbackOperationId,
      idempotencyKey: `clawback-reversal:${refund.id}`,
    });
    await tx.refund.create({
      data: {
        paymentId: payment.id,
        provider: payment.provider,
        providerKey: payment.providerKey,
        providerRefundId: reference.slice(0, 200),
        kind,
        status: 'SUCCEEDED',
        initiator: refund.initiator,
        initiatedById: actor.type === 'USER' ? actor.id : null,
        amountMinor: refund.amountMinor,
        currency: refund.currency,
        usdMicros: refund.usdMicros,
        isTest: refund.isTest,
        coinsClawedBack: -refund.coinsClawedBack,
        occurredAt: at,
      },
    });
  }

  /** The bank paid a refund back: payment state, event, receipt and the domain event. */
  async refundSucceeded(tx: Tx, refundId: string, providerRefundId: string | null): Promise<void> {
    const refund = await tx.refund.update({
      where: { id: refundId },
      data: { status: 'SUCCEEDED', ...(providerRefundId ? { providerRefundId } : {}) },
    });
    const payment = await tx.payment.findUniqueOrThrow({ where: { id: refund.paymentId } });
    await tx.payment.update({ where: { id: payment.id }, data: { status: await this.statusAfterRefunds(tx, payment) } });
    await this.event(tx, payment, 'REFUNDED', null, { type: 'SYSTEM', id: null }, `refunded:${refund.id}`, refund.amountMinor);
    if (payment.provider === 'GATEWAY' || payment.provider === 'STRIPE') {
      await this.queueReceipt(tx, payment, refund.id, 'REFUND', refund.amountMinor);
    }
    await this.outbox.publish(tx, 'payment.refunded', { paymentId: payment.id, userId: payment.userId, isTest: payment.isTest });
    await this.mails.queue(tx, payment.userId, 'billing.refunded', { refundId: refund.id });
  }

  /** The bank refused a refund: it stops counting, and the coins or the plan come back (BR-726 step 3). */
  async refundFailed(tx: Tx, refund: Refund, message: string | null): Promise<void> {
    const payment = await this.lockPayment(tx, refund.paymentId);
    await tx.refund.update({ where: { id: refund.id }, data: { status: 'FAILED' } });
    await this.giveBack(tx, payment, refund, 'REFUND_REVERSAL', `${refund.id}:failed`, { type: 'SYSTEM', id: null }, this.clock.now());
    await this.event(tx, payment, 'REFUND_FAILED', null, { type: 'SYSTEM', id: null }, `refund-failed:${refund.id}`, refund.amountMinor);
    this.audit.record(tx, {
      action: 'billing.refund.fail',
      entityType: 'refund',
      entityId: refund.id,
      after: { status: 'FAILED', message: message?.slice(0, 500) ?? null },
    });
  }

  /** Append-only fact about a payment; the same fact twice is written once. */
  async event(
    tx: Tx,
    payment: Payment,
    type: PaymentEventType,
    truth: PurchaseTruth | null,
    actor: Actorish = { type: 'SYSTEM', id: null },
    dedupeKey = `${payment.id}:${type}:${truth?.providerStatus ?? ''}`,
    amountMinor: number | null = truth?.amount.amountMinor ?? null,
  ): Promise<void> {
    await tx.paymentEvent.createMany({
      data: [
        {
          paymentId: payment.id,
          type,
          providerStatus: truth?.providerStatus.slice(0, 64) ?? null,
          amountMinor,
          currency: amountMinor === null ? null : (truth?.amount.currency ?? payment.currency),
          actorType: actor.type,
          actorId: actor.id,
          dedupeKey: dedupeKey.slice(0, 200),
          occurredAt: this.clock.now(),
        },
      ],
      skipDuplicates: true,
    });
  }

  /** An open reconciliation item for a person, and an alert. Nothing is credited or changed. */
  async flag(
    tx: Tx,
    issue: 'AMOUNT_MISMATCH' | 'CURRENCY_MISMATCH' | 'STATUS_MISMATCH' | 'REFUND_MISMATCH' | 'MISSING_AT_PROVIDER',
    entity: { id: string; currency?: string } & ({ grossMinor: number } | { amountMinor: number }),
    details: Prisma.InputJsonObject,
    entityType = 'payment',
  ): Promise<void> {
    const now = this.clock.now();
    // One open item per thing and issue: the poll asks again every few minutes.
    const open = await tx.reconciliationItem.findFirst({ where: { entityType, entityId: entity.id, issue, status: 'OPEN' } });
    if (open) {
      await tx.reconciliationItem.update({ where: { id: open.id }, data: { lastSeenAt: now, actual: details } });
      return;
    }
    const run = await tx.reconciliationRun.create({
      data: { kind: 'GATEWAY_PAYMENTS', status: 'SUCCEEDED', startedAt: now, finishedAt: now, checkedCount: 1, mismatchCount: 1 },
    });
    await tx.reconciliationItem.create({
      data: {
        runId: run.id,
        issue,
        entityType,
        entityId: entity.id,
        expected: { amountMinor: 'grossMinor' in entity ? entity.grossMinor : entity.amountMinor, currency: entity.currency ?? null },
        actual: details,
        currency: entity.currency ?? null,
        lastSeenAt: now,
      },
    });
    this.metrics.alert(`billing.${issue.toLowerCase()}`, { entityType, entityId: entity.id });
  }

  // ---- internals ---------------------------------------------------------------------------------

  private planFulfilment(): PlanFulfilment {
    const plans = this.plans.get('plans');
    if (!plans) throw new AppError('INTEGRATION_AWAITING_CONFIGURATION', { integration: 'subscriptions' });
    return plans;
  }

  private async lockOrder(tx: Tx, merchantReference: string): Promise<CheckoutSession> {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM checkout_sessions WHERE merchant_reference = ${merchantReference} FOR UPDATE`;
    if (rows.length === 0) throw notFound('checkout');
    return tx.checkoutSession.findUniqueOrThrow({ where: { id: rows[0]!.id } });
  }

  private async lockPaymentByTransaction(tx: Tx, truth: { store: Payment['provider']; providerKey: string; transactionId: string }) {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM payments
      WHERE provider = ${truth.store}::billing_store AND provider_key = ${truth.providerKey}
        AND provider_transaction_id = ${truth.transactionId}
      FOR UPDATE`;
    if (rows.length === 0) throw notFound('payment');
    return tx.payment.findUniqueOrThrow({ where: { id: rows[0]!.id } });
  }

  private mismatchOf(order: CheckoutSession, truth: PurchaseTruth, boundUserId: string): string | null {
    if (truth.store !== order.provider || truth.providerKey !== order.providerKey) return 'PROVIDER';
    if (truth.merchantReference !== order.merchantReference) return 'REFERENCE';
    if (boundUserId !== order.userId) return 'OWNER';
    if (truth.amount.currency !== order.currency) return 'CURRENCY';
    if (truth.amount.amountMinor !== order.amountMinor) return 'AMOUNT';
    if (truth.isTest !== order.isTest) return 'ENVIRONMENT';
    return null;
  }

  /** TV-48: no credit, an alert, and the order stays open for review. */
  private async raiseMismatch(tx: Tx, order: CheckoutSession, truth: PurchaseTruth, mismatch: string): Promise<void> {
    this.logger.error(`Order ${order.id}: the provider reports another ${mismatch.toLowerCase()}`);
    await this.flag(
      tx,
      mismatch === 'CURRENCY' ? 'CURRENCY_MISMATCH' : mismatch === 'AMOUNT' ? 'AMOUNT_MISMATCH' : 'STATUS_MISMATCH',
      { id: order.id, amountMinor: order.amountMinor, currency: order.currency },
      {
        mismatch,
        providerKey: truth.providerKey,
        transactionId: truth.transactionId,
        amountMinor: truth.amount.amountMinor,
        currency: truth.amount.currency,
        state: truth.state,
        isTest: truth.isTest,
      },
      'checkout_session',
    );
  }

  private async upsertPayment(tx: Tx, order: CheckoutSession, truth: PurchaseTruth): Promise<Payment> {
    // Store rows carry no provider key (ck_*_provider_key); their contract row is named after the store.
    const provider = await this.providers.byKey(order.providerKey || (STORE_PROVIDER_ROWS[order.provider] ?? ''), tx);
    const purchasedAt = truth.capturedAt ?? truth.authorizedAt ?? this.clock.now();
    const rate = await this.rules.rate(tx, order.currency, purchasedAt);
    const fee = estimatedFee(order.amountMinor, provider.feeBps, provider.feeFixedMinor);
    const usdGross = await this.rules.usdMicros(tx, order.amountMinor, order.currency, purchasedAt);
    const usdNet = await this.rules.usdMicros(tx, order.amountMinor - fee, order.currency, purchasedAt);
    await tx.payment.createMany({
      data: [
        {
          id: this.crypto.newId(),
          userId: order.userId,
          provider: order.provider,
          providerKey: order.providerKey,
          methodKind: truth.methodKind,
          kind: order.purpose,
          productId: order.productId,
          providerTransactionId: truth.transactionId,
          providerReference: order.merchantReference,
          subscriptionId: null,
          status: 'PENDING',
          environment: truth.environment,
          isTest: truth.isTest,
          settlementStatus: truth.isTest ? 'NOT_EXPECTED' : 'PENDING',
          grossMinor: order.amountMinor,
          feeMinor: fee,
          netMinor: order.amountMinor - fee,
          currency: order.currency,
          fxRateUsd: rate?.usdPerUnit ?? null,
          fxRateDate: rate?.rateDate ?? null,
          usdGrossMicros: usdGross,
          usdNetMicros: usdNet,
          storefrontCountry: order.countryCode,
          purchasedAt,
        },
      ],
      skipDuplicates: true,
    });
    const payment = await this.lockPaymentByTransaction(tx, truth);
    if (payment.userId !== order.userId || payment.providerReference !== order.merchantReference) {
      // The provider gave one payment id to two orders: never move money between them.
      throw new AppError('INVALID_STATE', { currentState: 'PAYMENT_OF_ANOTHER_ORDER' });
    }
    return payment;
  }

  private async isTestAccount(tx: Tx, userId: string): Promise<boolean> {
    return (await tx.user.findUniqueOrThrow({ where: { id: userId }, select: { isTestAccount: true } })).isTestAccount;
  }

  /**
   * BR-303, BR-408, BR-801. Purchased coins of a real payment, or TEST coins of a sandbox payment for a test account.
   * The first purchase offer is checked again behind the purchase lock of the buyer: a faster purchase leaves the coins
   * the same price buys without it.
   */
  private async creditCoins(tx: Tx, order: CheckoutSession, payment: Payment): Promise<number> {
    let coins = order.coins ?? 0;
    if (order.isFirstPurchaseOffer && !payment.isTest && !(await this.rules.mayHaveFirstOffer(tx, payment.userId))) {
      coins = await this.coinsWithoutOffer(tx, order);
      await tx.payment.update({
        where: { id: payment.id },
        data: { verificationFacts: { ...(payment.verificationFacts as Prisma.JsonObject), firstOfferRefused: true } },
      });
    }
    if (coins <= 0) return 0;
    const usdGross = payment.usdGrossMicros;
    const lot = payment.isTest
      ? { bucket: 'TEST' as const, source: 'PURCHASE' as const, amount: coins, expiresAt: null }
      : {
          bucket: 'PURCHASED' as const,
          source: 'PURCHASE' as const,
          amount: coins,
          expiresAt: null,
          unitValue: {
            micros: unitMicros(payment.grossMinor, payment.currency, coins),
            currency: payment.currency,
            usdMicros: usdGross === null ? 0n : usdGross / BigInt(coins),
          },
        };
    const command = {
      userId: payment.userId,
      operationType: 'PURCHASE_CREDIT' as const,
      idempotencyKey: `payment:${payment.id}`,
      lots: [lot],
      verification: 'VERIFIED' as const,
      sourceRef: order.merchantReference,
      paymentId: payment.id,
      actor: { type: 'SYSTEM' as const, id: null },
      isTest: payment.isTest,
    };
    await this.wallet.credit(tx, { ...command, requestHash: contentHash({ ...command, lots: [{ ...lot, unitValue: undefined }] }) });
    return coins;
  }

  /** BR-408: what the same money buys without the offer, from the live pack of that price, else from the cheapest pack. */
  private async coinsWithoutOffer(tx: Tx, order: CheckoutSession): Promise<number> {
    const now = this.clock.now();
    const prices = await tx.pricePoint.findMany({
      where: {
        store: 'GATEWAY',
        currency: order.currency,
        isActive: true,
        countryCode: { in: [order.countryCode ?? 'ZZ', 'ZZ'] },
        effectiveFrom: { lte: now },
        OR: [{ effectiveTo: null }, { effectiveTo: { gt: now } }],
        product: { type: 'COIN_PACK', isActive: true, isFirstPurchaseOffer: false },
      },
      include: { product: { select: { coins: true } } },
      orderBy: { amountMinor: 'asc' },
    });
    const same = prices.find((price) => price.amountMinor === order.amountMinor);
    if (same) return same.product.coins ?? 0;
    const cheapest = prices[0];
    if (!cheapest?.product.coins) return 0;
    return Math.floor((cheapest.product.coins * order.amountMinor) / cheapest.amountMinor);
  }

  private async completeOrder(tx: Tx, order: CheckoutSession, paymentId: string): Promise<void> {
    if (order.status === 'COMPLETED') return;
    await tx.checkoutSession.update({
      where: { id: order.id },
      data: { status: 'COMPLETED', paymentId, completedAt: this.clock.now(), redirectUrl: null, formFields: Prisma.DbNull, failureCode: null },
    });
  }

  private async queueReceipt(tx: Tx, payment: Payment, refundId: string | null, kind: 'SALE' | 'REFUND', amountMinor: number) {
    if (payment.provider !== 'GATEWAY' && payment.provider !== 'STRIPE') return;
    if (kind === 'SALE' && (await tx.fiscalReceipt.count({ where: { paymentId: payment.id, kind: 'SALE' } })) > 0) return;
    const receipt = await tx.fiscalReceipt.create({
      data: { paymentId: payment.id, refundId, kind, amountMinor, currency: payment.currency, isTest: payment.isTest },
    });
    await this.jobs.enqueue('billing.receipt', { receiptId: receipt.id }, { tx, dedupeKey: receipt.id });
  }

  private async disputeOpened(tx: Tx, payment: Payment, refund: Refund): Promise<void> {
    await tx.payment.update({ where: { id: payment.id }, data: { status: 'CHARGEBACK_OPEN' } });
    await this.event(tx, payment, 'CHARGEBACK_OPENED', null, { type: 'SYSTEM', id: null }, `dispute:${refund.id}`, refund.amountMinor);
    await this.outbox.publish(tx, 'payment.disputed', { paymentId: payment.id, userId: payment.userId, isTest: payment.isTest });
  }

  /** COMPLETED, PARTIALLY_REFUNDED or REFUNDED by the refunds the bank paid. */
  private async statusAfterRefunds(tx: Tx, payment: Payment): Promise<Payment['status']> {
    const paid = await tx.refund.aggregate({
      where: { paymentId: payment.id, status: 'SUCCEEDED', kind: { in: ['REFUND', 'VOIDED_PURCHASE'] } },
      _sum: { amountMinor: true },
    });
    const open = await tx.refund.count({ where: { paymentId: payment.id, status: 'PENDING', kind: 'CHARGEBACK' } });
    if (open > 0) return 'CHARGEBACK_OPEN';
    const back = paid._sum.amountMinor ?? 0;
    if (back >= payment.grossMinor) return 'REFUNDED';
    return back > 0 ? 'PARTIALLY_REFUNDED' : 'COMPLETED';
  }
}

function eventOf(state: PurchaseTruth['state']): PaymentEventType {
  switch (state) {
    case 'CAPTURED':
      return 'CAPTURED';
    case 'AUTHORIZED':
      return 'AUTHORIZED';
    case 'FAILED':
      return 'FAILED';
    case 'CANCELLED':
      return 'CANCELLED';
    case 'REFUNDED':
      return 'REFUNDED';
    case 'PENDING':
      return 'CREATED';
  }
}
