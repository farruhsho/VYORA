import type {
  AdminCreatePlanRequest,
  AdminCreatePriceRequest,
  AdminCreateProductRequest,
  AdminPlan,
  AdminPricePoint,
  AdminProduct,
  AdminSetStoreSkusRequest,
  AdminUpdatePlanRequest,
  AdminUpdateProductRequest,
  BillingStore,
  ClientPlatform,
  Money,
  Plan,
  PlanList,
  ProductCoinPackList,
  ProductPaymentOption,
  ProductType,
} from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import type { PricePoint, Prisma, Product, ProductStoreSku, SubscriptionPlan, SubscriptionPlanTranslation } from '@prisma/client';
import { AppError, notFound } from '../../common/errors/app-error';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { AuditService } from '../../kernel/audit/audit.service';
import type { Actor } from '../../kernel/context/actor';
import { Clock } from '../../kernel/clock/clock';
import { ContextService } from '../../kernel/context/request-context';
import { isConsentRequired } from '../../kernel/util/regions';
import { iso, isoOrNull } from '../../kernel/util/time';
import type { PlanBenefits, QualityHeight } from '../access/access.types';
import { RENEWAL_TERMS_VERSION, WITHDRAWAL_TEXT, renewalTermsText } from './billing.texts';
import type { PaymentOption } from './billing.types';
import { PurchaseRules } from './purchase-rules.service';

/** Web prices: one list for every bank gateway (BR-411). */
const WEB_STORE = 'GATEWAY' as const;
const LIVE_SUBSCRIPTIONS = ['ACTIVE', 'IN_GRACE', 'ON_HOLD', 'PAUSED'] as const;
const APP_STORES: readonly { store: BillingStore; platform: ClientPlatform }[] = [
  { store: 'APPLE', platform: 'IOS' },
  { store: 'GOOGLE', platform: 'ANDROID' },
];

type ProductRow = Product & { storeSkus: ProductStoreSku[]; pricePoints: PricePoint[] };
type PlanRow = SubscriptionPlan & { translations: SubscriptionPlanTranslation[] };
export interface Where {
  countryCode: string | null;
  platform: ClientPlatform;
}

/** The catalogue: coin packs, plans and their web prices, for buyers and for the owner (BR-405, BR-411, BR-413). */
@Injectable()
export class ProductsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rules: PurchaseRules,
    private readonly audit: AuditService,
    private readonly context: ContextService,
    private readonly clock: Clock,
  ) {}

  // ---- buyers ----------------------------------------------------------------------------------

  async coinPacks(actor: Actor, where: Where): Promise<ProductCoinPackList> {
    const now = this.clock.now();
    const products = await this.prisma.product.findMany({
      where: { type: 'COIN_PACK', isActive: true },
      include: { pricePoints: { where: livePrices(now, where.countryCode) } },
      orderBy: [{ sortOrder: 'asc' }, { coins: 'asc' }],
    });
    const firstOffer = actor.kind === 'user' && (await this.rules.mayHaveFirstOffer(this.prisma, actor.userId));
    const priced = products
      .filter((product) => servesCountry(product, where.countryCode))
      .filter((product) => !product.isFirstPurchaseOffer || firstOffer)
      .flatMap((product) => {
        const price = pick(product.pricePoints, where.countryCode);
        return price ? [{ product, price }] : [];
      });
    const currency = priced[0]?.price.currency ?? null;
    const { availability, options } = await this.rules.availability(actor, where, 'COIN_PACK', currency);
    return {
      availability,
      accountBinding: null,
      paymentOptions: availability === 'AVAILABLE' ? options.map(optionView) : [],
      withdrawalText: where.platform === 'WEB' && isConsentRequired(where.countryCode) ? { ...WITHDRAWAL_TEXT } : null,
      items:
        where.platform === 'WEB'
          ? priced.map(({ product, price }) => ({
              id: product.id,
              coins: product.coins ?? 0,
              bonusCoins: product.displayBonusCoins ?? 0,
              isFirstPurchaseOffer: product.isFirstPurchaseOffer,
              offer: webOffer(price),
            }))
          : [],
    };
  }

  async plans(actor: Actor, where: Where, locale: string): Promise<PlanList> {
    const now = this.clock.now();
    const plans = await this.prisma.subscriptionPlan.findMany({
      where: { isActive: true },
      include: {
        translations: true,
        products: {
          where: { type: 'SUBSCRIPTION', isActive: true },
          include: { pricePoints: { where: livePrices(now, where.countryCode) } },
          orderBy: { sortOrder: 'asc' },
        },
      },
      orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }],
    });
    const items: Plan[] = [];
    let currency: string | null = null;
    for (const plan of plans) {
      if (plan.tier === 'FREE') {
        items.push(planView(plan, locale, null));
        continue;
      }
      if (where.platform !== 'WEB') continue;
      const product = plan.products.find((candidate) => servesCountry(candidate, where.countryCode) && pick(candidate.pricePoints, where.countryCode));
      const price = product ? pick(product.pricePoints, where.countryCode) : null;
      if (!price) continue;
      currency ??= price.currency;
      items.push(planView(plan, locale, webOffer(price)));
    }
    const { availability, options } = await this.rules.availability(actor, where, 'SUBSCRIPTION', currency);
    const renews = items.some((item) => item.offer !== null && item.isAutoRenewing);
    return {
      availability,
      accountBinding: null,
      paymentOptions: availability === 'AVAILABLE' ? options.map(optionView) : [],
      withdrawalText: null,
      renewalTerms: renews ? { version: RENEWAL_TERMS_VERSION, text: renewalTermsText() } : null,
      items,
    };
  }

  /** The web price of a product for a country now, or null: nothing is converted (BR-411). */
  async webPrice(db: Tx | PrismaService, productId: string, countryCode: string | null): Promise<PricePoint | null> {
    const rows = await db.pricePoint.findMany({ where: { productId, ...livePrices(this.clock.now(), countryCode) } });
    return pick(rows, countryCode);
  }

  // ---- owner: products and prices --------------------------------------------------------------

  async adminProducts(query: { type?: ProductType; isActive?: boolean }): Promise<{ items: AdminProduct[] }> {
    const rows = await this.prisma.product.findMany({
      where: { ...(query.type ? { type: query.type } : {}), ...(query.isActive === undefined ? {} : { isActive: query.isActive }) },
      include: PRODUCT_INCLUDE,
      orderBy: [{ type: 'asc' }, { sortOrder: 'asc' }, { sku: 'asc' }],
    });
    return { items: rows.map(productView) };
  }

  async createProduct(body: AdminCreateProductRequest): Promise<AdminProduct> {
    return this.prisma.inTransaction(async (tx) => {
      if (body.type !== 'COIN_PACK') {
        const plan = await tx.subscriptionPlan.findUnique({ where: { id: body.planId } });
        if (!plan || plan.tier === 'FREE') throw notFound('plan');
      }
      if (await tx.product.findUnique({ where: { sku: body.sku } })) throw new AppError('UNIQUE_CONSTRAINT');
      const row = await tx.product.create({
        data: {
          sku: body.sku,
          type: body.type,
          sortOrder: body.sortOrder,
          countryCodes: body.countryCodes,
          isActive: false,
          ...(body.type === 'COIN_PACK'
            ? { coins: body.coins, displayBonusCoins: body.displayBonusCoins ?? null, isFirstPurchaseOffer: body.isFirstPurchaseOffer }
            : { planId: body.planId }),
        },
        include: PRODUCT_INCLUDE,
      });
      this.audit.record(tx, {
        action: 'billing.product.create',
        entityType: 'product',
        entityId: row.id,
        after: productAudit(row),
      });
      return productView(row);
    });
  }

  /**
   * Activation needs a web price and, for every app store whose route sells this product type, an active product of
   * that store (BR-413). Coins and plan never change.
   */
  async updateProduct(id: string, body: AdminUpdateProductRequest): Promise<AdminProduct> {
    const { note, ...fields } = body;
    return this.prisma.inTransaction(async (tx) => {
      const current = await this.lockProduct(tx, id);
      if (fields.isActive === true && !current.isActive) await this.requireSellable(tx, current);
      const row = await tx.product.update({ where: { id }, data: fields, include: PRODUCT_INCLUDE });
      this.audit.record(tx, {
        action: 'billing.product.update',
        entityType: 'product',
        entityId: id,
        before: productAudit(current),
        after: productAudit(row),
        reasonText: note,
      });
      return productView(row);
    });
  }

  /**
   * The complete store mapping of a product: App Store, Google Play and Stripe product ids (BR-413). A mapping that is
   * left out becomes inactive and is never deleted, because payments name it. A store product id belongs to one product.
   */
  async setStoreSkus(id: string, body: AdminSetStoreSkusRequest): Promise<AdminProduct> {
    const wanted = body.storeSkus.map((sku) => ({
      store: sku.store,
      storeProductId: sku.storeProductId.trim(),
      basePlanId: sku.basePlanId?.trim() ?? '',
      offerId: sku.offerId?.trim() ?? '',
      isActive: sku.isActive,
    }));
    const keyOf = (sku: (typeof wanted)[number]) => `${sku.store}|${sku.storeProductId}|${sku.basePlanId}|${sku.offerId}`;
    if (new Set(wanted.map(keyOf)).size !== wanted.length) throw new AppError('UNIQUE_CONSTRAINT');
    if (wanted.some((sku) => sku.store === 'GATEWAY')) throw new AppError('INVALID_STATE', { currentState: 'GATEWAY_NEEDS_NO_MAPPING' });
    return this.prisma.inTransaction(async (tx) => {
      const current = await this.lockProduct(tx, id);
      const before = await tx.productStoreSku.findMany({ where: { productId: id }, orderBy: { store: 'asc' } });
      for (const sku of wanted) {
        const { isActive: _isActive, ...unique } = sku;
        const taken = await tx.productStoreSku.findUnique({ where: { store_storeProductId_basePlanId_offerId: unique } });
        if (taken && taken.productId !== id) throw new AppError('UNIQUE_CONSTRAINT');
      }
      await tx.productStoreSku.updateMany({ where: { productId: id }, data: { isActive: false } });
      for (const sku of wanted) {
        const { isActive, ...unique } = sku;
        await tx.productStoreSku.upsert({
          where: { store_storeProductId_basePlanId_offerId: unique },
          create: { productId: id, ...sku },
          update: { isActive },
        });
      }
      const row = await tx.product.findUniqueOrThrow({ where: { id }, include: PRODUCT_INCLUDE });
      this.audit.record(tx, {
        action: 'billing.product.store_skus',
        entityType: 'product',
        entityId: id,
        before: { sku: current.sku, storeSkus: before.map((sku) => ({ store: sku.store, storeProductId: sku.storeProductId, isActive: sku.isActive })) },
        after: { sku: row.sku, storeSkus: row.storeSkus.map((sku) => ({ store: sku.store, storeProductId: sku.storeProductId, isActive: sku.isActive })) },
      });
      return productView(row);
    });
  }

  /**
   * A new web price from `effectiveFrom`; the price it replaces ends at that moment, so older payments keep theirs. A
   * crossed-out price must have been charged before (BR-411).
   */
  async createPrice(productId: string, body: AdminCreatePriceRequest): Promise<AdminPricePoint> {
    const actor = this.context.user();
    const now = this.clock.now();
    const from = body.effectiveFrom ? new Date(body.effectiveFrom) : now;
    if (from < now) throw new AppError('CONFLICT');
    if (body.compareAtMinor != null && body.compareAtMinor <= body.amountMinor) throw new AppError('CONFLICT');
    const countryCode = body.countryCode ?? 'ZZ';
    return this.prisma.inTransaction(async (tx) => {
      await this.lockProduct(tx, productId);
      const same = { productId, store: body.store, countryCode, currency: body.currency, isActive: true };
      if (await tx.pricePoint.count({ where: { ...same, effectiveFrom: { gte: from } } })) throw new AppError('CONFLICT');
      if (body.compareAtMinor != null) {
        const charged = await tx.pricePoint.count({
          where: { productId, store: body.store, currency: body.currency, amountMinor: body.compareAtMinor, effectiveFrom: { lt: now } },
        });
        if (charged === 0) throw new AppError('CONFLICT');
      }
      const replaced = await tx.pricePoint.findMany({
        where: { ...same, effectiveFrom: { lt: from }, OR: [{ effectiveTo: null }, { effectiveTo: { gt: from } }] },
      });
      if (replaced.length > 0) {
        await tx.pricePoint.updateMany({ where: { id: { in: replaced.map((row) => row.id) } }, data: { effectiveTo: from } });
      }
      const row = await tx.pricePoint.create({
        data: {
          productId,
          store: body.store,
          countryCode,
          currency: body.currency,
          amountMinor: body.amountMinor,
          compareAtMinor: body.compareAtMinor ?? null,
          taxInclusive: body.taxInclusive,
          effectiveFrom: from,
          createdById: actor.userId,
        },
      });
      this.audit.record(tx, {
        action: 'billing.price.create',
        entityType: 'product',
        entityId: productId,
        before: { replaced: replaced.map(priceAudit) },
        after: priceAudit(row),
        reasonText: body.note,
      });
      return priceView(row);
    });
  }

  /** Ends a running price now, or withdraws one that has not started. */
  async endPrice(productId: string, priceId: string): Promise<AdminPricePoint> {
    const now = this.clock.now();
    return this.prisma.inTransaction(async (tx) => {
      await this.lockProduct(tx, productId);
      const price = await tx.pricePoint.findFirst({ where: { id: priceId, productId } });
      if (!price) throw notFound('price');
      const ended = !price.isActive || (price.effectiveTo !== null && price.effectiveTo <= now);
      if (ended) throw new AppError('INVALID_STATE', { currentState: 'ENDED' });
      const row = await tx.pricePoint.update({
        where: { id: priceId },
        data: price.effectiveFrom > now ? { isActive: false } : { effectiveTo: now },
      });
      this.audit.record(tx, {
        action: 'billing.price.end',
        entityType: 'product',
        entityId: productId,
        before: priceAudit(price),
        after: priceAudit(row),
      });
      return priceView(row);
    });
  }

  // ---- owner: plans ----------------------------------------------------------------------------

  async adminPlans(): Promise<{ items: AdminPlan[] }> {
    const rows = await this.prisma.subscriptionPlan.findMany({ include: PLAN_INCLUDE, orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }] });
    const counts = await this.subscriberCounts(rows.map((row) => row.id));
    return { items: rows.map((row) => adminPlanView(row, counts.get(row.id) ?? 0)) };
  }

  async createPlan(body: AdminCreatePlanRequest): Promise<AdminPlan> {
    return this.prisma.inTransaction(async (tx) => {
      if (await tx.subscriptionPlan.findUnique({ where: { code: body.code } })) throw new AppError('UNIQUE_CONSTRAINT');
      if (body.isActive) throw new AppError('PRODUCT_NOT_AVAILABLE');
      await requireLanguages(tx, body.translations);
      const row = await tx.subscriptionPlan.create({
        data: {
          code: body.code,
          tier: body.tier,
          period: body.period,
          periodDays: body.periodDays,
          isAutoRenewing: body.isAutoRenewing,
          trialDays: body.trialDays,
          graceDays: body.graceDays,
          ...benefitColumns(body.benefits),
          isActive: false,
          sortOrder: body.sortOrder,
          translations: { create: body.translations.map(translationRow) },
        },
        include: PLAN_INCLUDE,
      });
      this.audit.record(tx, { action: 'billing.plan.create', entityType: 'plan', entityId: row.id, after: planAudit(row) });
      return adminPlanView(row, 0);
    });
  }

  /** Subscribers keep what they paid for; the change applies to new periods. A paid plan goes live with a sold product. */
  async updatePlan(id: string, body: AdminUpdatePlanRequest): Promise<AdminPlan> {
    const { note, translations, benefits, ...fields } = body;
    const row = await this.prisma.inTransaction(async (tx) => {
      const [locked] = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM subscription_plans WHERE id = ${id}::uuid FOR UPDATE`;
      if (!locked) throw notFound('plan');
      const current = await tx.subscriptionPlan.findUniqueOrThrow({ where: { id }, include: PLAN_INCLUDE });
      if (fields.isActive === true && !current.isActive && current.tier !== 'FREE') {
        const sold = current.products.some((product) => product.type === 'SUBSCRIPTION' && product.isActive);
        if (!sold) throw new AppError('PRODUCT_NOT_AVAILABLE');
      }
      if (translations) {
        await requireLanguages(tx, translations);
        await tx.subscriptionPlanTranslation.deleteMany({ where: { planId: id } });
        await tx.subscriptionPlanTranslation.createMany({ data: translations.map((item) => ({ planId: id, ...translationRow(item) })) });
      }
      const updated = await tx.subscriptionPlan.update({
        where: { id },
        data: { ...fields, ...(benefits ? benefitColumns(benefits) : {}) },
        include: PLAN_INCLUDE,
      });
      this.audit.record(tx, {
        action: 'billing.plan.update',
        entityType: 'plan',
        entityId: id,
        before: planAudit(current),
        after: planAudit(updated),
        reasonText: note,
      });
      return updated;
    });
    const counts = await this.subscriberCounts([id]);
    return adminPlanView(row, counts.get(id) ?? 0);
  }

  private async lockProduct(tx: Tx, id: string): Promise<ProductRow> {
    const [locked] = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM products WHERE id = ${id}::uuid FOR UPDATE`;
    if (!locked) throw notFound('product');
    return tx.product.findUniqueOrThrow({ where: { id }, include: PRODUCT_INCLUDE });
  }

  private async requireSellable(tx: Tx, product: ProductRow): Promise<void> {
    const now = this.clock.now();
    const hasWebPrice = product.pricePoints.some(
      (price) => price.isActive && (price.effectiveTo === null || price.effectiveTo > now) && price.store !== 'APPLE' && price.store !== 'GOOGLE',
    );
    if (!hasWebPrice) throw new AppError('PRODUCT_NOT_AVAILABLE');
    for (const { store, platform } of APP_STORES) {
      const sells = await tx.paymentRoute.count({ where: { platform, productType: product.type, isEnabled: true, provider: { store } } });
      if (sells > 0 && !product.storeSkus.some((sku) => sku.store === store && sku.isActive)) {
        throw new AppError('PRODUCT_NOT_AVAILABLE');
      }
    }
  }

  private async subscriberCounts(planIds: string[]): Promise<Map<string, number>> {
    const rows = await this.prisma.subscription.groupBy({
      by: ['planId'],
      where: { planId: { in: planIds }, status: { in: [...LIVE_SUBSCRIPTIONS] } },
      _count: { _all: true },
    });
    return new Map(rows.map((row) => [row.planId, row._count._all]));
  }
}

const PRODUCT_INCLUDE = {
  storeSkus: { orderBy: { store: 'asc' } },
  pricePoints: { orderBy: [{ countryCode: 'asc' }, { effectiveFrom: 'desc' }] },
} satisfies Prisma.ProductInclude;
const PLAN_INCLUDE = { translations: true, products: { include: PRODUCT_INCLUDE } } satisfies Prisma.SubscriptionPlanInclude;

/** Rows that apply now in the country or in every country. */
export const livePrices = (at: Date, countryCode: string | null) =>
  ({
    store: WEB_STORE,
    isActive: true,
    countryCode: { in: [countryCode ?? 'ZZ', 'ZZ'] },
    effectiveFrom: { lte: at },
    OR: [{ effectiveTo: null }, { effectiveTo: { gt: at } }],
  }) satisfies Prisma.PricePointWhereInput;

/** The price of the country before the price for every country; the latest start wins. */
function pick(rows: readonly PricePoint[], countryCode: string | null): PricePoint | null {
  const sorted = [...rows].sort(
    (a, b) =>
      Number(b.countryCode === countryCode) - Number(a.countryCode === countryCode) ||
      b.effectiveFrom.getTime() - a.effectiveFrom.getTime() ||
      a.currency.localeCompare(b.currency),
  );
  return sorted[0] ?? null;
}

const servesCountry = (product: Product, countryCode: string | null) =>
  product.countryCodes.length === 0 || (countryCode !== null && product.countryCodes.includes(countryCode));

const webOffer = (price: PricePoint) => ({
  store: 'WEB' as const,
  price: { amountMinor: price.amountMinor, currency: price.currency },
  compareAt: price.compareAtMinor === null ? null : { amountMinor: price.compareAtMinor, currency: price.currency },
  taxInclusive: price.taxInclusive,
});

export const optionView = (option: PaymentOption): ProductPaymentOption => ({
  key: option.key,
  name: option.name,
  methods: option.methods,
  supportsRenewal: option.supportsRenewal,
  isTestMode: option.isTestMode,
});

export function translationFor<T extends { languageCode: string }>(rows: readonly T[], locale: string): T | null {
  const language = locale.split('-')[0];
  return (
    rows.find((row) => row.languageCode === locale) ??
    rows.find((row) => row.languageCode.split('-')[0] === language) ??
    rows.find((row) => row.languageCode.split('-')[0] === 'en') ??
    rows[0] ??
    null
  );
}

export const benefitsOf = (plan: SubscriptionPlan): PlanBenefits => ({
  tier: plan.tier,
  contentAccess: plan.contentAccess,
  adExperience: plan.adExperience,
  earlyAccess: plan.earlyAccess,
  maxQualityHeight: plan.maxQualityHeight as QualityHeight,
  maxStreams: plan.maxStreams,
  maxDevices: plan.maxDevices,
  downloadsAllowed: plan.downloadsAllowed,
});

export function planName(plan: PlanRow, locale: string): string {
  return translationFor(plan.translations, locale)?.name ?? plan.code;
}

function planView(plan: PlanRow, locale: string, offer: Plan['offer']): Plan {
  const text = translationFor(plan.translations, locale);
  const { tier: _tier, ...benefits } = benefitsOf(plan);
  return {
    id: plan.id,
    tier: plan.tier,
    name: text?.name ?? plan.code,
    description: text?.description ?? null,
    extraBenefits: text?.benefits ?? [],
    period: plan.period,
    periodDays: plan.periodDays,
    isAutoRenewing: plan.isAutoRenewing,
    trialDays: 0,
    graceDays: plan.graceDays,
    benefits,
    monthlyBonusCoins: plan.monthlyBonusCoins,
    offer,
  };
}

function priceView(row: PricePoint): AdminPricePoint {
  const money = (amountMinor: number): Money => ({ amountMinor, currency: row.currency });
  return {
    id: row.id,
    store: row.store,
    countryCode: row.countryCode === 'ZZ' ? null : row.countryCode,
    price: money(row.amountMinor),
    compareAt: row.compareAtMinor === null ? null : money(row.compareAtMinor),
    taxInclusive: row.taxInclusive,
    effectiveFrom: iso(row.effectiveFrom),
    effectiveTo: isoOrNull(row.effectiveTo),
    isActive: row.isActive,
  };
}

function productView(row: ProductRow): AdminProduct {
  const missingStores = APP_STORES.map(({ store }) => store).filter(
    (store) => !row.storeSkus.some((sku) => sku.store === store && sku.isActive),
  );
  return {
    id: row.id,
    sku: row.sku,
    type: row.type,
    coins: row.coins,
    displayBonusCoins: row.displayBonusCoins,
    isFirstPurchaseOffer: row.isFirstPurchaseOffer,
    planId: row.planId,
    isActive: row.isActive,
    sortOrder: row.sortOrder,
    countryCodes: row.countryCodes,
    storeSkus: row.storeSkus.map((sku) => ({
      store: sku.store,
      storeProductId: sku.storeProductId,
      basePlanId: sku.basePlanId || null,
      offerId: sku.offerId || null,
      isActive: sku.isActive,
    })),
    prices: row.pricePoints.map(priceView),
    parity: { isOk: missingStores.length === 0, missingStores },
  };
}

function adminPlanView(row: PlanRow & { products: ProductRow[] }, activeSubscribers: number): AdminPlan {
  const { tier: _tier, ...benefits } = benefitsOf(row);
  return {
    id: row.id,
    code: row.code,
    tier: row.tier,
    planGroup: row.planGroup,
    period: row.period,
    periodDays: row.periodDays,
    isAutoRenewing: row.isAutoRenewing,
    trialDays: row.trialDays,
    graceDays: row.graceDays,
    benefits: { ...benefits, monthlyBonusCoins: row.monthlyBonusCoins },
    contentItems: [],
    isActive: row.isActive,
    sortOrder: row.sortOrder,
    translations: row.translations.map((item) => ({
      languageCode: item.languageCode,
      name: item.name,
      description: item.description,
      extraBenefits: item.benefits,
    })),
    products: row.products.map(productView),
    activeSubscribers,
  };
}

const benefitColumns = (benefits: AdminCreatePlanRequest['benefits']) => ({
  contentAccess: benefits.contentAccess,
  adExperience: benefits.adExperience,
  earlyAccess: benefits.earlyAccess,
  maxQualityHeight: benefits.maxQualityHeight,
  maxStreams: benefits.maxStreams,
  maxDevices: benefits.maxDevices,
  downloadsAllowed: benefits.downloadsAllowed,
  monthlyBonusCoins: benefits.monthlyBonusCoins,
});

/** Texts of a plan are shown in the languages of the interface; an unknown one is refused, not a database error. */
async function requireLanguages(tx: Tx, translations: readonly { languageCode: string }[]): Promise<void> {
  const codes = [...new Set(translations.map((item) => item.languageCode))];
  const known = await tx.language.findMany({ where: { code: { in: codes }, enabled: true }, select: { code: true } });
  const missing = codes.find((code) => !known.some((language) => language.code === code));
  if (missing) throw new AppError('LANGUAGE_NOT_SUPPORTED', { languageCode: missing });
}

const translationRow = (item: AdminCreatePlanRequest['translations'][number]) => ({
  languageCode: item.languageCode,
  name: item.name,
  description: item.description,
  benefits: item.extraBenefits,
});

const productAudit = (row: Product): Prisma.InputJsonObject => ({
  sku: row.sku,
  type: row.type,
  coins: row.coins,
  displayBonusCoins: row.displayBonusCoins,
  isFirstPurchaseOffer: row.isFirstPurchaseOffer,
  planId: row.planId,
  isActive: row.isActive,
  sortOrder: row.sortOrder,
  countryCodes: row.countryCodes,
});

const priceAudit = (row: PricePoint): Prisma.InputJsonObject => ({
  id: row.id,
  store: row.store,
  countryCode: row.countryCode,
  currency: row.currency,
  amountMinor: row.amountMinor,
  compareAtMinor: row.compareAtMinor,
  effectiveFrom: iso(row.effectiveFrom),
  effectiveTo: isoOrNull(row.effectiveTo),
  isActive: row.isActive,
});

const planAudit = (row: PlanRow): Prisma.InputJsonObject => ({
  code: row.code,
  tier: row.tier,
  period: row.period,
  isActive: row.isActive,
  graceDays: row.graceDays,
  sortOrder: row.sortOrder,
  benefits: { ...benefitsOf(row), monthlyBonusCoins: row.monthlyBonusCoins },
  translations: row.translations.map((item) => ({ languageCode: item.languageCode, name: item.name })),
});
