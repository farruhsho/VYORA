import type {
  AdminStaffRef,
  AdminUserRef,
  FinancePayment,
  FinancePaymentDetail,
  FinancePaymentIssue,
  FinanceRefund,
  Page,
  PaymentKind,
  PaymentStatus,
  Purchase,
  SettlementStatus,
  BillingStore,
  RefundStatus,
} from '@platform/contracts';
import { parseSort } from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import type { Payment, Prisma, Product, Refund } from '@prisma/client';
import { AppError, notFound } from '../../common/errors/app-error';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../../kernel/audit/audit.service';
import { Clock } from '../../kernel/clock/clock';
import { SettingsService } from '../../kernel/settings/settings.service';
import { decodeCursor, decodeDateCursor, keysetWhere, toPage } from '../../kernel/util/pagination';
import { DAY, addMs, iso, isoOrNull } from '../../kernel/util/time';
import { DirectoryService } from '../users/directory.service';
import { BillingService } from './billing.service';
import { BillingWallet } from './billing.types';
import { CheckoutService } from './checkout.service';
import { GatewayRefusedError, GatewayUnreachableError } from './gateway-http';
import { planName } from './products.service';

type PaymentRow = Payment & { product: (Product & { plan: Prisma.SubscriptionPlanGetPayload<{ include: { translations: true } }> | null }) | null; refunds: Refund[] };

export type UserRefs = Map<string, AdminUserRef>;

const PAYMENT_INCLUDE = {
  product: { include: { plan: { include: { translations: true } } } },
  refunds: { orderBy: { createdAt: 'asc' } },
} satisfies Prisma.PaymentInclude;

export interface FinancePaymentQuery {
  q?: string;
  userId?: string;
  provider?: BillingStore;
  providerKey?: string;
  kind?: PaymentKind[];
  status?: PaymentStatus[];
  settlementStatus?: SettlementStatus[];
  issue?: FinancePaymentIssue;
  includeTest: boolean;
  from?: string;
  to?: string;
  sort: 'purchasedAt' | '-purchasedAt' | 'usdGrossMicros' | '-usdGrossMicros';
  cursor?: string;
  limit: number;
}

/** Payments as their owner and as finance see them (A22). Card data never exists here; fees and net are finance only. */
@Injectable()
export class PaymentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly wallet: BillingWallet,
    private readonly settings: SettingsService,
    private readonly directory: DirectoryService,
    private readonly checkouts: CheckoutService,
    private readonly billing: BillingService,
    private readonly audit: AuditService,
    private readonly clock: Clock,
  ) {}

  // ---- the buyer -------------------------------------------------------------------------------

  async listMine(userId: string, query: { cursor?: string; limit: number; locale?: string }, locale: string): Promise<Page<Purchase>> {
    const cursor = decodeDateCursor(query.cursor);
    const rows = await this.prisma.payment.findMany({
      where: { userId, AND: [keysetWhere('purchasedAt', cursor, 'desc')] },
      include: PAYMENT_INCLUDE,
      orderBy: [{ purchasedAt: 'desc' }, { id: 'desc' }],
      take: query.limit + 1,
    });
    const views = await Promise.all(rows.slice(0, query.limit).map((row) => this.purchase(row, query.locale ?? locale)));
    return toPage(rows, query.limit, (row) => [iso(row.purchasedAt), row.id], (row) => views[rows.indexOf(row)]!);
  }

  async getMine(userId: string, paymentId: string, locale: string): Promise<Purchase> {
    const row = await this.prisma.payment.findFirst({ where: { id: paymentId, userId }, include: PAYMENT_INCLUDE });
    if (!row) throw notFound('payment');
    return this.purchase(row, locale);
  }

  async purchaseById(paymentId: string, locale: string): Promise<Purchase> {
    return this.purchase(await this.prisma.payment.findUniqueOrThrow({ where: { id: paymentId }, include: PAYMENT_INCLUDE }), locale);
  }

  /**
   * End of the automatic web refund (BR-723): purchase time plus the window of the country, while no coin of the lot was
   * spent and nothing was refunded. Null otherwise.
   */
  async refundableUntil(payment: Payment): Promise<Date | null> {
    if (payment.provider !== 'GATEWAY' || payment.status !== 'COMPLETED' || payment.kind !== 'COIN_PACK') return null;
    const days = await this.autoRefundDays(payment.storefrontCountry);
    if (days === 0 || !payment.capturedAt) return null;
    const until = addMs(payment.capturedAt, days * DAY);
    if (until <= this.clock.now()) return null;
    const lot = await this.wallet.purchaseLot(payment.id);
    return lot && lot.remaining === lot.originalAmount ? until : null;
  }

  /** `payments.refund.auto_window_days`, or the value of the country (BR-723). */
  async autoRefundDays(countryCode: string | null): Promise<number> {
    const [days, byCountry] = await Promise.all([
      this.settings.get('payments.refund.auto_window_days'),
      this.settings.get('payments.refund.auto_window_days_by_country'),
    ]);
    const own = countryCode ? (byCountry as Record<string, number>)[countryCode] : undefined;
    return own ?? days;
  }

  private async purchase(row: PaymentRow, locale: string): Promise<Purchase> {
    const lastRefund = [...row.refunds].reverse().find((refund) => refund.kind === 'REFUND' || refund.kind === 'VOIDED_PURCHASE');
    const until = await this.refundableUntil(row);
    return {
      id: row.id,
      store: row.provider,
      kind: row.kind,
      status: row.status,
      coins: row.coinsCredited,
      planName: row.product?.plan ? planName(row.product.plan, locale) : null,
      gross: { amountMinor: row.grossMinor, currency: row.currency },
      tax: { amountMinor: row.taxMinor, currency: row.currency },
      isTest: row.isTest,
      purchasedAt: iso(row.purchasedAt),
      refundStatus: (lastRefund?.status as RefundStatus | undefined) ?? null,
      refundableUntil: isoOrNull(until),
      storeRefundUrl: null,
    };
  }

  // ---- finance (A22) ---------------------------------------------------------------------------

  async list(query: FinancePaymentQuery): Promise<Page<FinancePayment>> {
    const { field, direction } = parseSort(query.sort);
    const where: Prisma.PaymentWhereInput[] = [
      query.includeTest ? {} : { isTest: false },
      query.userId ? { userId: query.userId } : {},
      query.provider ? { provider: query.provider } : {},
      query.providerKey ? { providerKey: query.providerKey } : {},
      query.kind ? { kind: { in: query.kind } } : {},
      query.status ? { status: { in: query.status } } : {},
      query.settlementStatus ? { settlementStatus: { in: query.settlementStatus } } : {},
      query.from ? { purchasedAt: { gte: new Date(`${query.from}T00:00:00Z`) } } : {},
      query.to ? { purchasedAt: { lt: addMs(new Date(`${query.to}T00:00:00Z`), DAY) } } : {},
      query.q ? { OR: [...(/^[0-9a-f-]{36}$/i.test(query.q) ? [{ id: query.q }] : []), { providerTransactionId: query.q }] } : {},
      issueWhere(query.issue, this.clock.now()),
    ];
    let rows: PaymentRow[];
    if (field === 'purchasedAt') {
      const cursor = decodeDateCursor(query.cursor);
      rows = await this.prisma.payment.findMany({
        where: { AND: [...where, keysetWhere('purchasedAt', cursor, direction)] },
        include: PAYMENT_INCLUDE,
        orderBy: [{ purchasedAt: direction }, { id: direction }],
        take: query.limit + 1,
      });
    } else {
      const cursor = decodeCursor(query.cursor);
      const op = direction === 'asc' ? 'gt' : 'lt';
      const after: Prisma.PaymentWhereInput = cursor
        ? {
            OR: [
              { usdGrossMicros: { [op]: BigInt(String(cursor[0] ?? 0)) } },
              { usdGrossMicros: BigInt(String(cursor[0] ?? 0)), id: { [op]: cursor[1] } },
            ],
          }
        : {};
      rows = await this.prisma.payment.findMany({
        where: { AND: [...where, { usdGrossMicros: { not: null } }, after] },
        include: PAYMENT_INCLUDE,
        orderBy: [{ usdGrossMicros: direction }, { id: direction }],
        take: query.limit + 1,
      });
    }
    const users = await this.directory.refs(rows.map((row) => row.userId));
    return toPage(
      rows,
      query.limit,
      (row) => (field === 'purchasedAt' ? [iso(row.purchasedAt), row.id] : [String(row.usdGrossMicros ?? 0), row.id]),
      (row) => this.financeView(row, users),
    );
  }

  async detail(paymentId: string): Promise<FinancePaymentDetail> {
    const row = await this.prisma.payment.findUnique({
      where: { id: paymentId },
      include: { ...PAYMENT_INCLUDE, events: { orderBy: { occurredAt: 'asc' } }, checkout: true },
    });
    if (!row) throw notFound('payment');
    const users = await this.directory.refs([row.userId, ...row.refunds.flatMap((refund) => (refund.initiatedById ? [refund.initiatedById] : []))]);
    const lot = await this.wallet.purchaseLot(row.id);
    return {
      ...this.financeView(row, users),
      verifiedAt: isoOrNull(row.verifiedAt),
      acknowledgedAt: isoOrNull(row.acknowledgedAt),
      consumedAt: isoOrNull(row.consumedAt),
      storefrontCountry: row.storefrontCountry,
      fxRateUsd: row.fxRateUsd?.toString() ?? null,
      fxRateDate: row.fxRateDate ? iso(row.fxRateDate).slice(0, 10) : null,
      withdrawalWaiverAt: isoOrNull(row.withdrawalWaiverAt),
      subscriptionId: row.subscriptionId,
      creditOperationId: lot?.operationId ?? null,
      lot: lot
        ? {
            id: lot.id,
            bucket: lot.bucket,
            source: lot.source,
            originalAmount: lot.originalAmount,
            remaining: lot.remaining,
            unitValueMicros: Number(lot.unitValueMicros),
            unitCurrency: lot.unitCurrency,
            expiresAt: isoOrNull(lot.expiresAt),
            paymentId: row.id,
            createdAt: iso(lot.createdAt),
          }
        : null,
      refunds: await this.refundViews(row.refunds, row, users),
      threeDsStatus: row.checkout?.threeDsStatus ?? null,
      settlementId: null,
      events: row.events.map((event) => ({
        type: event.type,
        providerStatus: event.providerStatus,
        amount: event.amountMinor === null || event.currency === null ? null : { amountMinor: event.amountMinor, currency: event.currency },
        actorType: event.actorType,
        occurredAt: iso(event.occurredAt),
      })),
    };
  }

  /**
   * "Check with the provider": reads the state of a gateway payment and its refunds again and applies them. Nothing is
   * invented: a payment the provider does not confirm stays as it is.
   */
  async verify(paymentId: string): Promise<FinancePaymentDetail> {
    const payment = await this.prisma.payment.findUnique({ where: { id: paymentId }, include: { checkout: true } });
    if (!payment) throw notFound('payment');
    if (payment.provider !== 'GATEWAY' || !payment.checkout) throw new AppError('INVALID_STATE', { currentState: payment.provider });
    let outcome: string;
    let refundsFound: number;
    try {
      outcome = await this.checkouts.confirm(payment.checkout.merchantReference);
      refundsFound = await this.billing.syncRefunds(paymentId);
    } catch (error) {
      if (error instanceof GatewayUnreachableError || error instanceof GatewayRefusedError) {
        throw new AppError('SERVICE_UNAVAILABLE', { retryAfterSeconds: 30 });
      }
      throw error;
    }
    await this.prisma.inTransaction(async (tx) => {
      this.audit.record(tx, {
        action: 'billing.payment.verify',
        entityType: 'payment',
        entityId: paymentId,
        before: { status: payment.status },
        after: { outcome, refundsFound },
      });
    });
    return this.detail(paymentId);
  }

  async refundViews(refunds: readonly Refund[], payment: Payment & { product: Product | null }, users?: UserRefs): Promise<FinanceRefund[]> {
    const names =
      users ?? (await this.directory.refs([payment.userId, ...refunds.flatMap((refund) => (refund.initiatedById ? [refund.initiatedById] : []))]));
    const debts = await this.wallet.debtCreated(refunds.map((refund) => refund.id));
    const ref = paymentRef(payment);
    return refunds.map((refund) => refundView(refund, ref, userRef(payment.userId, names), names, debts.get(refund.id) ?? 0));
  }

  private financeView(row: PaymentRow, users: UserRefs): FinancePayment {
    return {
      id: row.id,
      user: userRef(row.userId, users),
      provider: row.provider,
      providerKey: row.providerKey,
      methodKind: row.methodKind,
      kind: row.kind,
      product: row.product ? { id: row.product.id, sku: row.product.sku } : null,
      storeProductId: row.storeProductId,
      providerTransactionId: row.providerTransactionId,
      status: row.status,
      authorizedAt: isoOrNull(row.authorizedAt),
      capturedAt: isoOrNull(row.capturedAt),
      settlementStatus: row.settlementStatus,
      settledAt: isoOrNull(row.settledAt),
      gross: { amountMinor: row.grossMinor, currency: row.currency },
      taxMinor: row.taxMinor,
      taxBasis: row.taxBasis === 'PROJECTED' ? 'ESTIMATED' : row.taxBasis,
      feeMinor: row.feeMinor,
      feeBasis: row.feeBasis === 'PROJECTED' ? 'ESTIMATED' : row.feeBasis,
      netMinor: row.netMinor,
      usdGrossMicros: row.usdGrossMicros === null ? null : Number(row.usdGrossMicros),
      usdNetMicros: row.usdNetMicros === null ? null : Number(row.usdNetMicros),
      quantity: row.quantity,
      coinsCredited: row.coinsCredited,
      issues: issuesOf(row, this.clock.now()),
      environment: row.environment,
      isTest: row.isTest,
      purchasedAt: iso(row.purchasedAt),
    };
  }
}

/** A gateway payment that the provider has not confirmed within an hour. */
const UNVERIFIED_AFTER_MS = 60 * 60 * 1000;

function issuesOf(row: Payment, now: Date): FinancePaymentIssue[] {
  const issues: FinancePaymentIssue[] = [];
  if (row.verifiedAt === null && row.createdAt < addMs(now, -UNVERIFIED_AFTER_MS)) issues.push('NOT_VERIFIED');
  if (row.productId === null) issues.push('UNKNOWN_PRODUCT');
  if (row.provider === 'GOOGLE' && row.verifiedAt && !row.acknowledgedAt && row.verifiedAt < addMs(now, -DAY)) {
    issues.push('NOT_ACKNOWLEDGED');
  }
  if (row.boundUserMismatch) issues.push('BOUND_TO_OTHER_ACCOUNT');
  return issues;
}

function issueWhere(issue: FinancePaymentIssue | undefined, now: Date): Prisma.PaymentWhereInput {
  switch (issue) {
    case undefined:
      return {};
    case 'NOT_VERIFIED':
      return { verifiedAt: null, createdAt: { lt: addMs(now, -UNVERIFIED_AFTER_MS) } };
    case 'UNKNOWN_PRODUCT':
      return { productId: null };
    case 'NOT_ACKNOWLEDGED':
      return { provider: 'GOOGLE', acknowledgedAt: null, verifiedAt: { lt: addMs(now, -DAY) } };
    case 'BOUND_TO_OTHER_ACCOUNT':
      return { boundUserMismatch: true };
  }
}

export function userRef(id: string, users: UserRefs) {
  return users.get(id) ?? { id, displayName: `#${id.slice(-8)}`, isTestAccount: false };
}

export function staffRef(id: string | null, users: UserRefs): AdminStaffRef | null {
  if (!id) return null;
  const user = users.get(id);
  return { id, displayName: user?.displayName ?? `#${id.slice(-8)}` };
}

export function paymentRef(row: Payment & { product: Product | null }) {
  return {
    id: row.id,
    provider: row.provider,
    kind: row.kind,
    product: row.product ? { id: row.product.id, sku: row.product.sku } : null,
    gross: { amountMinor: row.grossMinor, currency: row.currency },
    purchasedAt: iso(row.purchasedAt),
  };
}

export function refundView(
  refund: Refund,
  payment: ReturnType<typeof paymentRef>,
  user: AdminUserRef,
  staff: UserRefs,
  debtCreated: number,
): FinanceRefund {
  return {
    id: refund.id,
    payment,
    user,
    providerRefundId: refund.providerRefundId ?? refund.refundReference ?? refund.id,
    kind: refund.kind,
    status: refund.status,
    initiator: refund.initiator,
    initiatedBy: staffRef(refund.initiatedById, staff),
    reason: refund.reason,
    amount: { amountMinor: refund.amountMinor, currency: refund.currency },
    feeMinor: refund.feeMinor,
    usdMicros: refund.usdMicros === null ? null : Number(refund.usdMicros),
    coinsClawedBack: Math.max(0, refund.coinsClawedBack),
    debtCreated,
    clawbackOperationId: refund.clawbackOperationId,
    approvalId: refund.approvalId,
    isTest: refund.isTest,
    occurredAt: iso(refund.occurredAt),
  };
}
