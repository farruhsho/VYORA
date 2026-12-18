import type {
  AdminReasonCode,
  BillingStore,
  FinanceRefund,
  FinanceRefundPaymentRequest,
  FinanceRefundPreview,
  Page,
  RefundInitiator,
  RefundKind,
  RefundStatus,
} from '@platform/contracts';
import { parseSort } from '@platform/contracts';
import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import type { Payment, Prisma, Product } from '@prisma/client';
import { AppError, notFound } from '../../common/errors/app-error';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { AuditService } from '../../kernel/audit/audit.service';
import { Clock } from '../../kernel/clock/clock';
import { ContextService } from '../../kernel/context/request-context';
import { JobsService } from '../../kernel/jobs/jobs.service';
import { SettingsService } from '../../kernel/settings/settings.service';
import { StaffOperationsService } from '../../kernel/staff-operations/staff-operations.service';
import { contentHash } from '../../kernel/util/canonical-json';
import { decodeDateCursor, keysetWhere, toPage } from '../../kernel/util/pagination';
import { DAY, MINUTE, addMs, iso } from '../../kernel/util/time';
import { ApprovalsService } from '../approvals/approvals.service';
import { ApprovalExecutors, type ApprovedCommand } from '../approvals/approvals.types';
import { DirectoryService } from '../users/directory.service';
import { BillingService } from './billing.service';
import {
  BillingWallet,
  isHostedCheckout,
  type HostedCheckoutAdapter,
  type PaymentAdapter,
  type PaymentProviderView,
  type StorePurchaseRef,
} from './billing.types';
import { PaymentProvidersService } from './payment-providers.service';
import { PaymentsService, paymentRef, refundView, userRef } from './payments.service';
import { PurchaseRules } from './purchase-rules.service';

const PREVIEW_TTL_MS = 10 * MINUTE;
/** After this long without a clear answer of the bank, a person looks at the refund (BR-726). */
const UNKNOWN_FOR_PERSON_MS = DAY;
const ABUSE_WINDOW_MS = 180 * DAY;
const MICROS_PER_USD = 1_000_000n;

type PaymentWithProduct = Payment & { product: Product | null };

interface RefundPlan {
  payment: PaymentWithProduct;
  preview: Omit<FinanceRefundPreview, 'previewToken' | 'expiresAt'>;
  manual: boolean;
}

export interface RefundListQuery {
  userId?: string;
  provider?: BillingStore;
  kind?: RefundKind[];
  status?: RefundStatus[];
  initiator?: RefundInitiator;
  includeTest: boolean;
  from?: string;
  to?: string;
  sort: 'occurredAt' | '-occurredAt';
  cursor?: string;
  limit: number;
}

/**
 * Web refunds that finance starts (BR-723, BR-726, BR-853): preview, our side in one transaction, then the bank in a job
 * that never sends the same refund twice.
 */
@Injectable()
export class RefundsService implements OnModuleInit {
  private readonly logger = new Logger(RefundsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly billing: BillingService,
    private readonly payments: PaymentsService,
    private readonly providers: PaymentProvidersService,
    private readonly rules: PurchaseRules,
    private readonly wallet: BillingWallet,
    private readonly approvals: ApprovalsService,
    private readonly executors: ApprovalExecutors,
    private readonly staffOperations: StaffOperationsService,
    private readonly directory: DirectoryService,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
    private readonly jobs: JobsService,
    private readonly context: ContextService,
    private readonly clock: Clock,
  ) {}

  onModuleInit(): void {
    this.executors.register('WEB_REFUND', {
      execute: (tx, command) => this.executeApproved(tx, command),
      summarize: (payload) => `Refund ${String(payload.amountMinor)} ${String(payload.currency)} of payment ${String(payload.paymentId)}`,
    });
  }

  async preview(paymentId: string): Promise<FinanceRefundPreview> {
    const expiresAt = addMs(this.clock.now(), PREVIEW_TTL_MS);
    const plan = await this.plan(this.prisma, paymentId, this.context.user().userId);
    return {
      ...plan.preview,
      previewToken: refundable(plan) ? tokenOf(plan, expiresAt) : null,
      expiresAt: iso(expiresAt),
    };
  }

  /**
   * BR-726 step 1, or a request for a second person when the sums of BR-853 are passed. The preview token binds the
   * confirmation to the numbers that were shown.
   */
  async refund(paymentId: string, body: FinanceRefundPaymentRequest) {
    const actor = this.context.user();
    return this.prisma.inTransaction((tx) =>
      this.staffOperations.once(tx, async () => {
        const payment = await this.billing.lockPayment(tx, paymentId);
        if (payment.userId === actor.userId) throw new AppError('SELF_TARGET_FORBIDDEN');
        await tx.$executeRaw`SELECT app_lock_four_eyes(${actor.userId}::uuid, ${payment.userId}::uuid)`;
        const plan = await this.plan(tx, paymentId, actor.userId);
        const expiresAt = expiryOf(body.previewToken);
        if (!expiresAt || expiresAt <= this.clock.now() || tokenOf(plan, expiresAt) !== body.previewToken) {
          throw new AppError('CONFLICT');
        }
        if (!refundable(plan)) throw new AppError('REFUND_NOT_ELIGIBLE');
        if (!plan.manual) await this.requireBankReady(payment);
        const command = {
          paymentId,
          amountMinor: plan.preview.amount.amountMinor,
          currency: plan.preview.amount.currency,
          coins: plan.preview.clawback.total,
          initiatedById: actor.userId,
          reasonCode: body.reasonCode,
          reasonText: body.reasonText,
          ticketId: body.ticketId ?? null,
        };
        if (plan.preview.needsApproval) {
          const outcome = await this.approvals.requestOrDecide(tx, {
            action: 'WEB_REFUND',
            payload: command,
            targetUserId: payment.userId,
            reason: { reasonCode: body.reasonCode, reasonText: body.reasonText },
          });
          if (outcome.status === 'PENDING') {
            const approval = await tx.approval.findUniqueOrThrow({ where: { id: outcome.approvalId }, select: { expiresAt: true } });
            return { outcome: 'PENDING_APPROVAL' as const, approvalId: outcome.approvalId, expiresAt: iso(approval.expiresAt) };
          }
          return { outcome: 'EXECUTED' as const, result: await this.view(tx, outcome.resultRef!) };
        }
        const refundId = await this.start(tx, payment, command, null);
        return { outcome: 'EXECUTED' as const, result: await this.view(tx, refundId) };
      }),
    );
  }

  /**
   * Job `billing.refund` (BR-726 steps 2 and 3). A refund that is still without a clear answer when the job gives up
   * becomes a reconciliation item for a person, as it does after 24 hours.
   */
  async sendToBank(refundId: string, lastAttempt = false): Promise<void> {
    try {
      await this.send(refundId);
    } catch (error) {
      if (lastAttempt) await this.unanswered(refundId, error instanceof Error ? error.message : String(error));
      throw error;
    }
  }

  /** Nightly (BR-726): refunds that the bank should have answered through its API and has not after 24 hours. */
  async flagUnanswered(): Promise<number> {
    const stale = await this.prisma.refund.findMany({
      where: { kind: 'REFUND', status: 'PENDING', provider: 'GATEWAY', occurredAt: { lte: addMs(this.clock.now(), -UNKNOWN_FOR_PERSON_MS) } },
      include: { payment: { select: { providerKey: true } } },
      orderBy: { occurredAt: 'asc' },
      take: 500,
    });
    let flagged = 0;
    for (const refund of stale) {
      const provider = await this.providers.byKey(refund.payment.providerKey);
      // A MANUAL refund waits for the settlement report or the bank statement instead.
      if (!sendsRefunds(provider, this.providers.adapterOf(provider))) continue;
      if (await this.unanswered(refund.id, 'no clear answer of the bank after 24 hours')) flagged++;
    }
    return flagged;
  }

  private async send(refundId: string): Promise<void> {
    const refund = await this.prisma.refund.findUnique({ where: { id: refundId }, include: { payment: true } });
    if (!refund || refund.status !== 'PENDING' || refund.kind !== 'REFUND' || !refund.refundReference) return;
    const { payment } = refund;
    const provider = await this.providers.byKey(payment.providerKey);
    const adapter = this.providers.adapterOf(provider);
    if (!sendsRefunds(provider, adapter)) return;
    // Nothing counts as sent before the request can leave: without readable credentials the job tries again.
    if ((await this.providers.effectiveStatus(provider, adapter)) === 'AWAITING_CONFIGURATION') {
      throw new AppError('INTEGRATION_AWAITING_CONFIGURATION', { integration: provider.key });
    }
    const firstTime = await this.prisma.inTransaction(async (tx) => {
      const locked = await this.billing.lockPayment(tx, payment.id);
      const current = await tx.refund.findUniqueOrThrow({ where: { id: refundId } });
      if (current.status !== 'PENDING') return null;
      const marker = `refund-sent:${refundId}`;
      if (await tx.paymentEvent.findUnique({ where: { dedupeKey: marker } })) return false;
      await this.billing.event(tx, locked, 'REFUND_REQUESTED', null, { type: 'SYSTEM', id: null }, marker, refund.amountMinor);
      return true;
    });
    if (firstTime === null) return;
    const ref: StorePurchaseRef = { transactionId: payment.providerTransactionId, productId: null, environment: payment.environment };
    if (firstTime) {
      const answer = await adapter.refund(provider, {
        ref,
        amount: { amountMinor: refund.amountMinor, currency: refund.currency },
        refundReference: refund.refundReference,
      });
      if (answer.outcome === 'UNKNOWN') throw new Error(`No answer of ${provider.key} to refund ${refundId}; its state is asked next time`);
      await this.prisma.inTransaction(async (tx) => {
        await this.billing.lockPayment(tx, payment.id);
        const current = await tx.refund.findUniqueOrThrow({ where: { id: refundId } });
        if (current.status !== 'PENDING') return;
        if (answer.outcome === 'ACCEPTED') await this.billing.refundSucceeded(tx, refundId, null);
        else await this.billing.refundFailed(tx, current, answer.message);
      });
      return;
    }
    // Sent before without a clear answer: never again; the bank's own list decides (TV-58).
    if (!adapter.listRefunds) return;
    const known = await this.prisma.refund.findMany({
      where: { paymentId: payment.id, providerRefundId: { not: null } },
      select: { providerRefundId: true },
    });
    const taken = new Set(known.map((row) => row.providerRefundId));
    const match = (await adapter.listRefunds(provider, ref)).find(
      (item) => !taken.has(item.providerRefundId) && item.amount.amountMinor === refund.amountMinor && item.amount.currency === refund.currency,
    );
    if (match && match.state !== 'PENDING') {
      await this.prisma.inTransaction(async (tx) => {
        await this.billing.lockPayment(tx, payment.id);
        const current = await tx.refund.findUniqueOrThrow({ where: { id: refundId } });
        if (current.status !== 'PENDING') return;
        if (match.state === 'SUCCEEDED') await this.billing.refundSucceeded(tx, refundId, match.providerRefundId);
        else await this.billing.refundFailed(tx, current, 'The bank lists the refund as failed');
      });
      return;
    }
    if (refund.occurredAt <= addMs(this.clock.now(), -UNKNOWN_FOR_PERSON_MS)) {
      await this.unanswered(refundId, 'no clear answer of the bank');
      return;
    }
    throw new Error(`Refund ${refundId} is not yet known to ${provider.key}`);
  }

  /** BR-726: an open reconciliation item for a refund that is still PENDING. False when it was answered meanwhile. */
  private unanswered(refundId: string, reason: string): Promise<boolean> {
    return this.prisma.inTransaction(async (tx) => {
      const refund = await tx.refund.findUnique({ where: { id: refundId } });
      if (refund?.status !== 'PENDING') return false;
      await this.billing.flag(tx, 'REFUND_MISMATCH', refund, { refundReference: refund.refundReference, reason: reason.slice(0, 500) }, 'refund');
      return true;
    });
  }

  async list(query: RefundListQuery): Promise<Page<FinanceRefund>> {
    const { direction } = parseSort(query.sort);
    const cursor = decodeDateCursor(query.cursor);
    const where: Prisma.RefundWhereInput[] = [
      query.includeTest ? {} : { isTest: false },
      query.userId ? { payment: { userId: query.userId } } : {},
      query.provider ? { provider: query.provider } : {},
      query.kind ? { kind: { in: query.kind } } : {},
      query.status ? { status: { in: query.status } } : {},
      query.initiator ? { initiator: query.initiator } : {},
      query.from ? { occurredAt: { gte: new Date(`${query.from}T00:00:00Z`) } } : {},
      query.to ? { occurredAt: { lt: addMs(new Date(`${query.to}T00:00:00Z`), DAY) } } : {},
      keysetWhere('occurredAt', cursor, direction),
    ];
    const rows = await this.prisma.refund.findMany({
      where: { AND: where },
      include: { payment: { include: { product: true } } },
      orderBy: [{ occurredAt: direction }, { id: direction }],
      take: query.limit + 1,
    });
    const visible = rows.slice(0, query.limit);
    const users = await this.directory.refs(visible.flatMap((row) => [row.payment.userId, ...(row.initiatedById ? [row.initiatedById] : [])]));
    const debts = await this.wallet.debtCreated(visible.map((row) => row.id));
    return toPage(
      rows,
      query.limit,
      (row) => [iso(row.occurredAt), row.id],
      (row) => refundView(row, paymentRef(row.payment), userRef(row.payment.userId, users), users, debts.get(row.id) ?? 0),
    );
  }

  async get(refundId: string): Promise<FinanceRefund> {
    return this.view(this.prisma, refundId);
  }

  // ---- internals ---------------------------------------------------------------------------------

  /** Executor of an approved WEB_REFUND: the numbers must still be those that were approved. */
  private async executeApproved(tx: Tx, command: ApprovedCommand): Promise<{ resultRef: string }> {
    const payload = command.payload as {
      paymentId: string;
      amountMinor: number;
      currency: string;
      coins: number;
      initiatedById: string;
      reasonCode: AdminReasonCode;
      reasonText: string;
    };
    const payment = await this.billing.lockPayment(tx, payload.paymentId);
    const plan = await this.plan(tx, payload.paymentId, payload.initiatedById);
    if (!refundable(plan)) throw new AppError('REFUND_NOT_ELIGIBLE');
    if (plan.preview.amount.amountMinor !== payload.amountMinor || plan.preview.amount.currency !== payload.currency) {
      throw new AppError('CONFLICT');
    }
    return { resultRef: await this.start(tx, payment, payload, command.id) };
  }

  /** BR-726 step 1: lock, check, take the coins or the plan back, insert the refund PENDING with our reference. */
  private async start(
    tx: Tx,
    payment: Payment,
    cmd: { amountMinor: number; currency: string; initiatedById: string; reasonCode: AdminReasonCode; reasonText: string },
    approvalId: string | null,
  ): Promise<string> {
    const now = this.clock.now();
    const refund = await tx.refund.create({
      data: {
        paymentId: payment.id,
        provider: payment.provider,
        providerKey: payment.providerKey,
        refundReference: `rf-${payment.id}-${now.getTime()}`.slice(0, 64),
        kind: 'REFUND',
        status: 'PENDING',
        initiator: 'FINANCE',
        initiatedById: cmd.initiatedById,
        reason: `${cmd.reasonCode}: ${cmd.reasonText}`.slice(0, 200),
        amountMinor: cmd.amountMinor,
        currency: cmd.currency,
        usdMicros: await this.rules.usdMicros(tx, cmd.amountMinor, cmd.currency, now),
        isTest: payment.isTest,
        approvalId,
        occurredAt: now,
      },
    });
    const taken = await this.billing.takeBack(tx, payment, refund, { type: 'USER', id: cmd.initiatedById });
    await this.billing.event(tx, payment, 'REFUND_REQUESTED', null, { type: 'USER', id: cmd.initiatedById }, `refund-requested:${refund.id}`, cmd.amountMinor);
    this.audit.record(tx, {
      action: 'billing.refund.start',
      entityType: 'payment',
      entityId: payment.id,
      after: { refundId: refund.id, amountMinor: cmd.amountMinor, currency: cmd.currency, coins: taken.coins, debtCreated: taken.debtCreated },
      reasonCode: cmd.reasonCode,
      reasonText: cmd.reasonText,
      ...(approvalId ? { approvalId } : {}),
    });
    await this.jobs.enqueue('billing.refund', { refundId: refund.id }, { tx, singletonKey: refund.id });
    return refund.id;
  }

  /** Everything the preview shows, computed the same way for the preview, the confirmation and the executor. */
  private async plan(db: Tx | PrismaService, paymentId: string, staffId: string): Promise<RefundPlan> {
    const payment = await db.payment.findUnique({ where: { id: paymentId }, include: { product: true } });
    if (!payment) throw notFound('payment');
    const now = this.clock.now();
    const back = await this.billing.moneyBack(db as Tx, payment.id);
    const disputesOpen = await db.refund.count({ where: { paymentId, kind: 'CHARGEBACK', status: 'PENDING' } });
    const rest = Math.max(0, payment.grossMinor - back);
    const amount = { amountMinor: rest, currency: payment.currency };
    const provider = payment.providerKey ? await this.providers.byKey(payment.providerKey, db as Tx) : null;
    const adapter = provider ? this.providers.adapterOf(provider) : null;
    const manual = !provider || !adapter || !sendsRefunds(provider, adapter);
    const closed = !['COMPLETED', 'PARTIALLY_REFUNDED'].includes(payment.status) || rest === 0 || disputesOpen > 0;
    const coins = closed ? 0 : await this.billing.coinsFor(db as Tx, payment, rest);
    const lot = payment.kind === 'COIN_PACK' ? await this.wallet.purchaseLot(payment.id, db as Tx) : null;
    const spendable = payment.kind === 'COIN_PACK' ? (await this.wallet.balance(payment.userId)) : null;
    const fromPurchase = Math.min(coins, lot?.remaining ?? 0);
    const others = spendable ? Math.max(0, spendable.balance - spendable.test - (lot?.remaining ?? 0)) : 0;
    const fromOtherCoins = Math.min(coins - fromPurchase, others);
    const autoDays = await this.payments.autoRefundDays(payment.storefrontCountry);
    const isAutomatic =
      autoDays > 0 && !!payment.capturedAt && addMs(payment.capturedAt, autoDays * DAY) > now && !!lot && lot.remaining === lot.originalAmount && back === 0;
    const eligibility: FinanceRefundPreview['eligibility'] =
      payment.provider === 'APPLE' || payment.provider === 'GOOGLE'
        ? 'STORE'
        : closed
          ? 'CLOSED'
          : manual
            ? 'MANUAL'
            : isAutomatic
              ? 'AUTOMATIC'
              : 'DISCRETIONARY';
    const recentRefunds = await db.refund.count({
      where: {
        kind: { in: ['REFUND', 'CHARGEBACK', 'VOIDED_PURCHASE'] },
        status: { in: ['PENDING', 'SUCCEEDED'] },
        occurredAt: { gt: addMs(now, -ABUSE_WINDOW_MS) },
        payment: { userId: payment.userId },
      },
    });
    return {
      payment,
      manual,
      preview: {
        payment: paymentRef(payment),
        eligibility,
        amount,
        needsApproval: closed ? false : await this.needsApproval(db, payment, rest, staffId),
        clawback: { total: coins, fromPurchase, fromOtherCoins, becomesDebt: coins - fromPurchase - fromOtherCoins },
        endsPremium: !closed && (await this.billing.refundEndsPremium(db, payment)),
        recentRefunds,
      },
    };
  }

  /**
   * BR-853: above the threshold for this payment, or together with the refunds of the last window for this person, or of
   * this staff member in 24 h. Without a rate of the day the value is unknown, so a second person decides.
   */
  private async needsApproval(db: Tx | PrismaService, payment: Payment, amountMinor: number, staffId: string): Promise<boolean> {
    const now = this.clock.now();
    const [threshold, staffDaily, windowDays] = await Promise.all([
      this.settings.get('admin.four_eyes.refund_threshold_usd'),
      this.settings.get('admin.four_eyes.staff_daily_refund_usd'),
      this.settings.get('admin.four_eyes.window_days'),
    ]);
    const usd = await this.rules.usdMicros(db, amountMinor, payment.currency, now);
    if (usd === null) return true;
    const sum = async (where: Prisma.RefundWhereInput) =>
      (await db.refund.aggregate({ where: { initiator: 'FINANCE', status: { in: ['PENDING', 'SUCCEEDED'] }, ...where }, _sum: { usdMicros: true } }))._sum
        .usdMicros ?? 0n;
    const forUser = await sum({ payment: { userId: payment.userId }, occurredAt: { gt: addMs(now, -windowDays * DAY) } });
    const byStaff = await sum({ initiatedById: staffId, occurredAt: { gt: addMs(now, -DAY) } });
    return usd + forUser > BigInt(threshold) * MICROS_PER_USD || usd + byStaff > BigInt(staffDaily) * MICROS_PER_USD;
  }

  private async requireBankReady(payment: Payment): Promise<void> {
    const provider = await this.providers.byKey(payment.providerKey);
    const status = await this.providers.effectiveStatus(provider);
    if (status === 'AWAITING_CONFIGURATION') throw new AppError('INTEGRATION_AWAITING_CONFIGURATION', { integration: provider.key });
  }

  private async view(db: Tx | PrismaService, refundId: string): Promise<FinanceRefund> {
    const row = await db.refund.findUnique({ where: { id: refundId }, include: { payment: { include: { product: true } } } });
    if (!row) throw notFound('refund');
    const users = await this.directory.refs([row.payment.userId, ...(row.initiatedById ? [row.initiatedById] : [])]);
    const debts = await this.wallet.debtCreated([row.id]);
    return refundView(row, paymentRef(row.payment), userRef(row.payment.userId, users), users, debts.get(row.id) ?? 0);
  }
}

/** The bank takes refunds through its API; otherwise finance asks it in writing (MANUAL). */
const sendsRefunds = (
  provider: PaymentProviderView,
  adapter: PaymentAdapter,
): adapter is HostedCheckoutAdapter & Required<Pick<HostedCheckoutAdapter, 'refund'>> =>
  provider.supportsRefunds && isHostedCheckout(adapter) && adapter.refund !== undefined;

const refundable = (plan: RefundPlan) => ['AUTOMATIC', 'DISCRETIONARY', 'MANUAL'].includes(plan.preview.eligibility);

/** `expiry.hash`: binds a confirmation to the numbers of one preview. */
function tokenOf(plan: RefundPlan, expiresAt: Date): string {
  const { eligibility, amount, clawback, needsApproval, endsPremium } = plan.preview;
  const hash = contentHash({ paymentId: plan.payment.id, eligibility, amount, clawback, needsApproval, endsPremium, expiresAt: expiresAt.getTime() });
  return `${expiresAt.getTime()}.${hash}`;
}

function expiryOf(token: string): Date | null {
  const match = /^(\d{13})\.[0-9a-f]{64}$/.exec(token);
  return match ? new Date(Number(match[1])) : null;
}
