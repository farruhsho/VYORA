import type { AiSellerPricing } from '@platform/contracts';
import type { AiModelPrice, Prisma } from '@prisma/client';

/**
 * Prices of the paid cloud models (D-045). A price is a row with a start and an end: a sale ends by itself and the list
 * price that follows starts by itself, without a release. Money is counted in whole micro-dollars and rounded up once, at
 * the total, so the estimate, the reservation and the limits never show less than the seller takes.
 */

/** Which paid models may run at all, and by whose decision. Everything else keeps «нет разрешения владельца». */
export const OWNER_GRANTS = [
  { decision: 'D-045', adapterKey: 'fal-ai', modelFamily: 'happywan' },
  { decision: 'D-045', adapterKey: 'alibaba', modelFamily: 'happywan' },
] as const;

export const isGranted = (model: { modelFamily: string; provider: { adapterKey: string } }): boolean =>
  OWNER_GRANTS.some(
    (grant) => grant.adapterKey === model.provider.adapterKey && grant.modelFamily === model.modelFamily,
  );

/** Rows that apply at this moment. The end of one price is the start of the next, so exactly one of them matches. */
export const inForce = (at: Date): Prisma.AiModelPriceWhereInput => ({
  effectiveFrom: { lte: at },
  OR: [{ effectiveTo: null }, { effectiveTo: { gt: at } }],
});

export interface PriceConditions {
  resolution?: string;
  region?: string;
}
export const conditionsOf = (row: Pick<AiModelPrice, 'conditions'>): PriceConditions =>
  (row.conditions ?? {}) as PriceConditions;

/** `ai_model_prices.conditions_key` of a price per resolution and region. */
export const conditionsKeyOf = (conditions: Required<PriceConditions>): string =>
  `region=${conditions.region};resolution=${conditions.resolution}`;

/** `ai_models.capabilities.billing`, written by the seed from the registry. */
export interface ModelBilling {
  seller: string;
  /** Position in the model list: the first seller is offered first. */
  order: number;
  tax: { percent: number; note: string; sourceUrl: string | null } | null;
  note: string | null;
  checkedAt: string | null;
}

export function billingOf(capabilities: unknown): ModelBilling | null {
  const billing = (capabilities as { billing?: Partial<ModelBilling> } | null)?.billing;
  if (!billing || typeof billing.seller !== 'string') return null;
  const percent = billing.tax?.percent;
  return {
    seller: billing.seller,
    order: typeof billing.order === 'number' ? billing.order : Number.MAX_SAFE_INTEGER,
    tax:
      billing.tax && typeof percent === 'number' && percent > 0
        ? { percent, note: billing.tax.note ?? '', sourceUrl: billing.tax.sourceUrl ?? null }
        : null,
    note: billing.note ?? null,
    checkedAt: billing.checkedAt ?? null,
  };
}

/** Listed micro-dollars per second x seconds + tax, rounded up. The percent may have up to two decimals. */
export function amountOf(perSecondMicros: bigint, milliseconds: number, taxPercent = 0): bigint {
  const divisor = 1000n * 10_000n;
  const raw =
    perSecondMicros * BigInt(Math.round(milliseconds)) * (10_000n + BigInt(Math.round(taxPercent * 100)));
  return raw / divisor + (raw % divisor === 0n ? 0n : 1n);
}

/** The price of one paid take, as it was confirmed. Kept in the input of the job, so nothing later changes it. */
export interface PriceSnapshot {
  seller: string;
  priceId: string;
  priceVersion: number;
  region: string;
  resolution: string;
  seconds: number;
  perSecondMicrosUsd: number;
  taxPercent: number;
  /** The full price with tax, as it was shown. The limits hold a little more: `holdOf`. */
  totalMicrosUsd: number;
  sourceUrl: string | null;
  /** When the owner confirmed this price. Set at the start of the job. */
  confirmedAt?: string;
}

/** The price row of a resolution in a region. Null unless exactly one matches: an unclear price is an unknown one. */
export function rowFor(
  prices: readonly AiModelPrice[],
  region: string | null,
  resolution: string | null,
): AiModelPrice | null {
  if (!region || !resolution) return null;
  const rows = prices.filter((row) => {
    const conditions = conditionsOf(row);
    return (
      row.unit === 'PER_OUTPUT_SECOND' && conditions.region === region && conditions.resolution === resolution
    );
  });
  return rows.length === 1 && rows[0]!.amountMicrosUsd > 0n ? rows[0]! : null;
}

export function snapshotOf(
  row: AiModelPrice,
  billing: ModelBilling,
  ask: { region: string; resolution: string; seconds: number },
): PriceSnapshot {
  const taxPercent = billing.tax?.percent ?? 0;
  return {
    seller: billing.seller,
    priceId: row.id,
    priceVersion: row.priceVersion,
    region: ask.region,
    resolution: ask.resolution,
    seconds: ask.seconds,
    perSecondMicrosUsd: Number(row.amountMicrosUsd),
    taxPercent,
    totalMicrosUsd: Number(amountOf(row.amountMicrosUsd, ask.seconds * 1000, taxPercent)),
    sourceUrl: row.sourceUrl,
  };
}

/** The snapshot of a stored job input. Null: the job is free. */
export function priceOfInput(input: unknown): PriceSnapshot | null {
  const price = (input as { price?: Partial<PriceSnapshot> } | null)?.price;
  return price && typeof price.totalMicrosUsd === 'number' && typeof price.priceId === 'string'
    ? (price as PriceSnapshot)
    : null;
}

/** The money of real seconds at the confirmed price. */
export const chargeOf = (price: PriceSnapshot, milliseconds: number): bigint =>
  amountOf(BigInt(price.perSecondMicrosUsd), milliseconds, price.taxPercent);

/**
 * A seller bills the seconds of the finished video, and a video of «5 seconds» can have 5.04. So the limits hold the price
 * of one more second for every take, and the rest goes back when the bill is known: a limit is never passed by a fraction.
 */
export const METER_MARGIN_MS = 1000;

/** What the limits hold for one take: its price and the margin above, tax included. */
export const holdOf = (price: PriceSnapshot): bigint =>
  chargeOf(price, price.seconds * 1000 + METER_MARGIN_MS);

/** What the model list shows in the row of a seller. `rows`: every price that has not ended yet, also future ones. */
export function sellerPricing(
  rows: readonly AiModelPrice[],
  billing: ModelBilling,
  region: string | null,
  at: Date,
): AiSellerPricing {
  const percent = billing.tax?.percent ?? 0;
  const withTax = (row: AiModelPrice) => Number(amountOf(row.amountMicrosUsd, 1000, percent));
  const isNow = (row: AiModelPrice) =>
    row.effectiveFrom <= at && (row.effectiveTo === null || row.effectiveTo > at);
  const mine = rows.filter((row) => {
    const conditions = conditionsOf(row);
    return (
      row.unit === 'PER_OUTPUT_SECOND' &&
      conditions.region !== undefined &&
      conditions.resolution !== undefined &&
      (region === null || conditions.region === region)
    );
  });
  const today = mine.filter(isNow);
  return {
    seller: billing.seller,
    region,
    rates: today
      .map((row) => {
        const next = mine.find(
          (later) =>
            later.conditionsKey === row.conditionsKey &&
            row.effectiveTo !== null &&
            later.effectiveFrom.getTime() === row.effectiveTo.getTime(),
        );
        return {
          region: conditionsOf(row).region!,
          resolution: conditionsOf(row).resolution!,
          netPerSecondMicrosUsd: Number(row.amountMicrosUsd),
          perSecondMicrosUsd: withTax(row),
          validUntil: row.effectiveTo?.toISOString() ?? null,
          nextPerSecondMicrosUsd: next ? withTax(next) : null,
        };
      })
      .sort((a, b) => a.region.localeCompare(b.region) || a.perSecondMicrosUsd - b.perSecondMicrosUsd),
    tax: billing.tax,
    note: billing.note,
    sourceUrl: today[0]?.sourceUrl ?? null,
    checkedAt: billing.checkedAt,
  };
}
