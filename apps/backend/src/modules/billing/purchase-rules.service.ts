import type { ClientPlatform, ProductAvailability, ProductType } from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AppError } from '../../common/errors/app-error';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import type { Actor, UserActor } from '../../kernel/context/actor';
import { Clock } from '../../kernel/clock/clock';
import { SettingsService } from '../../kernel/settings/settings.service';
import { DAY, addMs } from '../../kernel/util/time';
import { UsersService } from '../users/users.service';
import { BillingWallet, type PaymentOption } from './billing.types';
import { exponentOf } from './freedompay.protocol';
import { PaymentProvidersService } from './payment-providers.service';
import { countryListed } from './refund-math';

const ABUSE_WINDOW_MS = 180 * DAY;
const ADULT_YEARS = 18;
const MICROS = 1_000_000n;

export interface Availability {
  availability: ProductAvailability;
  options: PaymentOption[];
}

/**
 * Who may buy what on the web now: switch, region, adult account, blocks of BR-713 and BR-720, frozen wallet, daily
 * limits of BR-409. The checkout runs the same checks the shop shows.
 */
@Injectable()
export class PurchaseRules {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly providers: PaymentProvidersService,
    private readonly users: UsersService,
    private readonly wallet: BillingWallet,
    private readonly clock: Clock,
  ) {}

  async availability(
    actor: Actor,
    where: { countryCode: string | null; platform: ClientPlatform },
    productType: ProductType,
    currency: string | null,
  ): Promise<Availability> {
    const none = (availability: ProductAvailability): Availability => ({ availability, options: [] });
    // Apple and Google billing are not built (backlog U-01): their routes stay off, so the apps show no price (BR-400).
    if (where.platform !== 'WEB') return none('AWAITING_CONFIGURATION');
    if (!(await this.settings.flag('payments.gateway'))) return none('SWITCHED_OFF');
    const options = currency
      ? await this.providers.optionsFor({ ...where, productType, currency })
      : [];
    if (options.length === 0) {
      return none((await this.providers.isRouted({ ...where, productType })) ? 'AWAITING_CONFIGURATION' : 'NOT_IN_REGION');
    }
    if (actor.kind !== 'user') return { availability: 'AVAILABLE', options };
    const personal = await this.personalBlock(actor, where.countryCode, productType);
    return personal ? none(personal) : { availability: 'AVAILABLE', options };
  }

  /** Throws the error of the first rule that refuses a checkout. */
  async requireMayBuy(
    user: UserActor,
    where: { countryCode: string | null; platform: ClientPlatform },
    productType: ProductType,
    currency: string,
  ): Promise<PaymentOption[]> {
    const { availability, options } = await this.availability(user, where, productType, currency);
    switch (availability) {
      case 'AVAILABLE':
        return options;
      case 'SWITCHED_OFF':
        throw new AppError('FEATURE_DISABLED', { feature: 'payments.gateway' });
      case 'NOT_IN_REGION':
        throw new AppError('REGION_NOT_SERVED');
      case 'ADULT_REQUIRED':
        throw new AppError('ADULT_REQUIRED');
      case 'WALLET_FROZEN':
        throw new AppError('WALLET_FROZEN');
      case 'BLOCKED':
        throw new AppError('PURCHASES_BLOCKED');
      case 'AWAITING_CONFIGURATION':
        throw new AppError('INTEGRATION_AWAITING_CONFIGURATION', { integration: 'payments' });
    }
  }

  /**
   * BR-409: purchases and their USD value per day, counted over orders that were paid or may still be paid. Called
   * under the advisory lock of the buyer, so two checkouts at the same moment count each other.
   */
  async requireWithinDailyLimit(tx: Tx, userId: string, amount: { amountMinor: number; currency: string }): Promise<void> {
    const limit = await this.settings.getInTx(tx, 'economy.web_purchase_daily_max');
    const now = this.clock.now();
    const since = addMs(now, -DAY);
    const orders = await tx.checkoutSession.findMany({
      where: {
        userId,
        isTest: false,
        createdAt: { gt: since },
        OR: [{ status: 'COMPLETED' }, { status: { in: ['CREATED', 'REDIRECTED'] }, expiresAt: { gt: now } }],
      },
      select: { amountMinor: true, currency: true, createdAt: true },
      orderBy: { createdAt: 'asc' },
    });
    const retryAfterSeconds = Math.max(1, Math.ceil(((orders[0]?.createdAt.getTime() ?? now.getTime()) + DAY - now.getTime()) / 1000));
    if (orders.length + 1 > limit.count) throw new AppError('PURCHASE_LIMIT_REACHED', { retryAfterSeconds });
    let usdMicros = 0n;
    for (const order of [...orders, amount]) {
      const value = await this.usdMicros(tx, order.amountMinor, order.currency, now);
      // Without a rate the value is unknown: the number of purchases still limits (openIssues of W2-3).
      if (value !== null) usdMicros += value;
    }
    if (usdMicros > BigInt(limit.usdMinor) * (MICROS / 100n)) throw new AppError('PURCHASE_LIMIT_REACHED', { retryAfterSeconds });
  }

  /**
   * BR-627 and BR-727: does a person of this country who leaves get money back for the unused plan or the unspent coins?
   * Both lists are empty until the lawyer and the founder decide (S-5), and no screen offers it while they are.
   */
  async leavesWithMoney(kind: 'PLAN' | 'COINS', countryCode: string | null): Promise<boolean> {
    const rule = await this.settings.get(kind === 'PLAN' ? 'payments.refund.leaving_plan_countries' : 'payments.refund.leaving_coins_countries');
    return countryListed(rule, countryCode);
  }

  /** First purchase offer (BR-408): no real coin purchase was ever credited to this account, on any platform. */
  async mayHaveFirstOffer(db: Tx | PrismaService, userId: string): Promise<boolean> {
    const earlier = await db.payment.count({
      where: { userId, isTest: false, kind: 'COIN_PACK', coinsCredited: { gt: 0 } },
    });
    return earlier === 0;
  }

  /**
   * USD value in micros with the rate of the day (BR-415): the latest rate on or before the day. Null without one.
   * Rates are read only, never fetched here.
   */
  async usdMicros(db: Tx | PrismaService, amountMinor: number, currency: string, at: Date): Promise<bigint | null> {
    const rate = await this.rate(db, currency, at);
    if (!rate) return null;
    return BigInt(
      new Prisma.Decimal(amountMinor).mul(rate.usdPerUnit).mul(1_000_000).div(10 ** exponentOf(currency)).floor().toFixed(0),
    );
  }

  async rate(db: Tx | PrismaService, currency: string, at: Date): Promise<{ usdPerUnit: Prisma.Decimal; rateDate: Date } | null> {
    if (currency === 'USD') return { usdPerUnit: new Prisma.Decimal(1), rateDate: at };
    const row = await db.fxRate.findFirst({
      where: { currency, rateDate: { lte: at } },
      orderBy: { rateDate: 'desc' },
      select: { usdPerUnit: true, rateDate: true },
    });
    return row;
  }

  private async personalBlock(
    user: UserActor,
    countryCode: string | null,
    productType: ProductType,
  ): Promise<ProductAvailability | null> {
    const viewer = await this.users.viewerContext(user, countryCode);
    if (viewer.ageYears === null || viewer.ageYears < ADULT_YEARS) return 'ADULT_REQUIRED';
    if (await this.isBlocked(this.prisma, user.userId)) return 'BLOCKED';
    if (productType === 'COIN_PACK' && (await this.wallet.balance(user.userId)).status === 'FROZEN') return 'WALLET_FROZEN';
    return null;
  }

  /** BR-713 (two refunds or disputes of coin purchases in 180 days) and BR-720 (a dispute is open). */
  async isBlocked(db: Tx | PrismaService, userId: string): Promise<boolean> {
    const open = await db.payment.count({ where: { userId, status: 'CHARGEBACK_OPEN' } });
    if (open > 0) return true;
    const recent = await db.refund.count({
      where: {
        kind: { in: ['REFUND', 'CHARGEBACK', 'VOIDED_PURCHASE'] },
        status: { in: ['PENDING', 'SUCCEEDED'] },
        occurredAt: { gt: addMs(this.clock.now(), -ABUSE_WINDOW_MS) },
        payment: { userId, kind: 'COIN_PACK', isTest: false },
      },
    });
    return recent >= 2;
  }
}
