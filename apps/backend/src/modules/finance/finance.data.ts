import type { FinanceRevenueSource } from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';

/** Filters of the owner's money reports that apply to payments and advertising. */
export interface MoneyFilters {
  from: string;
  to: string;
  timeZone: string;
  includeTest: boolean;
  countryCode?: readonly string[];
  platform?: readonly string[];
  store?: readonly string[];
  providerKey?: string;
  currency?: readonly string[];
  source?: readonly FinanceRevenueSource[];
}

/** Payment statuses of money that was captured: it counts as income on the day of capture (BR-890). */
export const CAPTURED_STATUSES = [
  'COMPLETED',
  'REFUNDED',
  'PARTIALLY_REFUNDED',
  'CHARGEBACK_OPEN',
  'CHARGEBACK_LOST',
] as const;

/** Payment kinds behind each source of income. Plans and passes are subscriptions. */
export const SOURCE_KINDS: Record<'COINS' | 'SUBSCRIPTIONS' | 'OTHER', readonly string[]> = {
  COINS: ['COIN_PACK'],
  SUBSCRIPTIONS: ['SUBSCRIPTION_INITIAL', 'SUBSCRIPTION_RENEWAL', 'PREMIUM_PASS'],
  OTHER: [],
};

export const sourceOfKind = (kind: string): 'COINS' | 'SUBSCRIPTIONS' | 'OTHER' =>
  SOURCE_KINDS.COINS.includes(kind) ? 'COINS' : SOURCE_KINDS.SUBSCRIPTIONS.includes(kind) ? 'SUBSCRIPTIONS' : 'OTHER';

/** Dimensions of the sales breakdown that payments carry. */
export type SalesDimension = 'STORE' | 'PROVIDER' | 'PAYMENT_METHOD' | 'CURRENCY' | 'PLATFORM' | 'COUNTRY' | 'PRODUCT';

const PLATFORM = Prisma.sql`coalesce(cs.platform::text, CASE p.provider WHEN 'APPLE' THEN 'IOS' WHEN 'GOOGLE' THEN 'ANDROID' END)`;

const KEY: Record<SalesDimension | 'NONE', Prisma.Sql> = {
  NONE: Prisma.sql`''`,
  STORE: Prisma.sql`p.provider::text`,
  PROVIDER: Prisma.sql`coalesce(nullif(p.provider_key, ''), p.provider::text)`,
  PAYMENT_METHOD: Prisma.sql`coalesce(p.method_kind::text, 'UNKNOWN')`,
  CURRENCY: Prisma.sql`p.currency::text`,
  PLATFORM: Prisma.sql`coalesce(${PLATFORM}, 'UNKNOWN')`,
  COUNTRY: Prisma.sql`coalesce(p.storefront_country::text, 'UNKNOWN')`,
  PRODUCT: Prisma.sql`coalesce(p.product_id::text, 'UNKNOWN')`,
};

export interface SalesRow {
  day: string;
  key: string;
  source: 'COINS' | 'SUBSCRIPTIONS' | 'OTHER';
  gross: number;
  tax: number;
  fee: number;
  refunds: number;
  chargebacks: number;
}

export interface AdRow {
  day: string;
  rewarded: boolean;
  confirmed: number;
  estimated: number;
  confirmedRows: number;
  openRows: number;
}

export interface ExpenseRow {
  day: string;
  category: string;
  basis: 'MEASURED' | 'ESTIMATED' | 'PROJECTED';
  amount: number;
  rows: number;
}

const num = (value: bigint | number | null | undefined): number => Number(value ?? 0);

/** Start of a local day as an instant: `(day)::timestamp AT TIME ZONE tz`. */
const dayStart = (day: string, timeZone: string) => Prisma.sql`((${day}::date)::timestamp AT TIME ZONE ${timeZone})`;

/**
 * SQL over the money tables. Every amount is in micro-USD with the rate the payment was converted with; a payment without
 * a rate of its day is left out and counted apart (`unconverted`). Test rows only with `includeTest`.
 */
@Injectable()
export class FinanceData {
  constructor(private readonly prisma: PrismaService) {}

  private paymentFilters(f: MoneyFilters): Prisma.Sql {
    const parts: Prisma.Sql[] = [];
    if (!f.includeTest) parts.push(Prisma.sql`NOT p.is_test`);
    if (f.countryCode?.length) parts.push(Prisma.sql`p.storefront_country::text = ANY(${[...f.countryCode]})`);
    if (f.platform?.length) parts.push(Prisma.sql`${PLATFORM} = ANY(${[...f.platform]})`);
    if (f.store?.length) parts.push(Prisma.sql`p.provider::text = ANY(${[...f.store]})`);
    if (f.providerKey) parts.push(Prisma.sql`p.provider_key = ${f.providerKey}`);
    if (f.currency?.length) parts.push(Prisma.sql`p.currency::text = ANY(${[...f.currency]})`);
    if (f.source) {
      const kinds = f.source.flatMap((source) => (source in SOURCE_KINDS ? SOURCE_KINDS[source as keyof typeof SOURCE_KINDS] : []));
      parts.push(Prisma.sql`p.kind::text = ANY(${kinds})`);
    }
    return parts.length ? Prisma.sql`AND ${Prisma.join(parts, ' AND ')}` : Prisma.empty;
  }

  /** Captured payments, refunds and lost chargebacks of the period by local day, source and `dimension`. */
  async sales(f: MoneyFilters, dimension: SalesDimension | 'NONE' = 'NONE'): Promise<SalesRow[]> {
    const where = this.paymentFilters(f);
    const start = dayStart(f.from, f.timeZone);
    const end = dayStart(f.to, f.timeZone);
    const key = KEY[dimension];
    const [payments, refunds] = await Promise.all([
      this.prisma.replica.$queryRaw<
        { day: string; key: string; kind: string; gross: bigint; tax: bigint; fee: bigint }[]
      >`
        SELECT to_char((p.captured_at AT TIME ZONE ${f.timeZone})::date, 'YYYY-MM-DD') AS day,
               ${key} AS key,
               p.kind::text AS kind,
               sum(p.usd_gross_micros)::bigint AS gross,
               sum(floor(p.tax_minor::numeric * p.usd_gross_micros / p.gross_minor))::bigint AS tax,
               sum(floor(p.fee_minor::numeric * p.usd_gross_micros / p.gross_minor))::bigint AS fee
        FROM payments p
        LEFT JOIN checkout_sessions cs ON cs.payment_id = p.id
        WHERE p.captured_at IS NOT NULL
          AND p.status::text = ANY(${[...CAPTURED_STATUSES]})
          AND p.usd_gross_micros IS NOT NULL AND p.gross_minor > 0
          AND p.captured_at >= ${start} AND p.captured_at < ${end} + interval '1 day'
          ${where}
        GROUP BY 1, 2, 3`,
      this.prisma.replica.$queryRaw<{ day: string; key: string; kind: string; refundKind: string; amount: bigint }[]>`
        SELECT to_char((r.occurred_at AT TIME ZONE ${f.timeZone})::date, 'YYYY-MM-DD') AS day,
               ${key} AS key,
               p.kind::text AS kind,
               r.kind::text AS "refundKind",
               sum(coalesce(r.usd_micros, floor(r.amount_minor::numeric * p.usd_gross_micros / p.gross_minor)))::bigint AS amount
        FROM refunds r
        JOIN payments p ON p.id = r.payment_id
        LEFT JOIN checkout_sessions cs ON cs.payment_id = p.id
        WHERE r.status = 'SUCCEEDED'
          AND r.kind IN ('REFUND', 'VOIDED_PURCHASE', 'CHARGEBACK')
          AND (r.usd_micros IS NOT NULL OR (p.usd_gross_micros IS NOT NULL AND p.gross_minor > 0))
          AND r.occurred_at >= ${start} AND r.occurred_at < ${end} + interval '1 day'
          ${f.includeTest ? Prisma.empty : Prisma.sql`AND NOT r.is_test`}
          ${where}
        GROUP BY 1, 2, 3, 4`,
    ]);
    const rows = new Map<string, SalesRow>();
    const rowOf = (day: string, key: string, kind: string): SalesRow => {
      const source = sourceOfKind(kind);
      const id = `${day}|${key}|${source}`;
      let row = rows.get(id);
      if (!row) {
        row = { day, key, source, gross: 0, tax: 0, fee: 0, refunds: 0, chargebacks: 0 };
        rows.set(id, row);
      }
      return row;
    };
    for (const p of payments) {
      const row = rowOf(p.day, p.key, p.kind);
      row.gross += num(p.gross);
      row.tax += num(p.tax);
      row.fee += num(p.fee);
    }
    for (const r of refunds) {
      const row = rowOf(r.day, r.key, r.kind);
      if (r.refundKind === 'CHARGEBACK') row.chargebacks += num(r.amount);
      else row.refunds += num(r.amount);
    }
    return [...rows.values()];
  }

  /** Captured payments of the period that have no rate of their day yet. */
  async unconverted(f: MoneyFilters): Promise<number> {
    const [row] = await this.prisma.replica.$queryRaw<{ count: bigint }[]>`
      SELECT count(*)::bigint AS count FROM payments p
      LEFT JOIN checkout_sessions cs ON cs.payment_id = p.id
      WHERE p.captured_at IS NOT NULL AND p.status::text = ANY(${[...CAPTURED_STATUSES]})
        AND p.usd_gross_micros IS NULL
        AND p.captured_at >= ${dayStart(f.from, f.timeZone)}
        AND p.captured_at < ${dayStart(f.to, f.timeZone)} + interval '1 day'
        ${this.paymentFilters(f)}`;
    return num(row?.count);
  }

  /** Net of captured payments that the providers still hold, and of those they paid out. */
  async settlement(f: MoneyFilters): Promise<{ pending: number; settled: number }> {
    const [row] = await this.prisma.replica.$queryRaw<{ pending: bigint | null; settled: bigint | null }[]>`
      SELECT sum(p.usd_net_micros) FILTER (WHERE p.settlement_status IN ('PENDING', 'HELD'))::bigint AS pending,
             sum(p.usd_net_micros) FILTER (WHERE p.settlement_status = 'SETTLED')::bigint AS settled
      FROM payments p
      LEFT JOIN checkout_sessions cs ON cs.payment_id = p.id
      WHERE p.captured_at IS NOT NULL AND p.status::text = ANY(${[...CAPTURED_STATUSES]})
        AND p.usd_net_micros IS NOT NULL
        AND p.captured_at >= ${dayStart(f.from, f.timeZone)}
        AND p.captured_at < ${dayStart(f.to, f.timeZone)} + interval '1 day'
        ${this.paymentFilters(f)}`;
    return { pending: num(row?.pending), settled: num(row?.settled) };
  }

  /**
   * Earnings of the ad networks by network day (the networks report UTC days). Only reports in USD are read: a report in
   * another currency has no rate here.
   */
  async ads(f: MoneyFilters): Promise<AdRow[]> {
    const parts: Prisma.Sql[] = [];
    if (!f.includeTest) parts.push(Prisma.sql`NOT a.is_test`);
    if (f.countryCode?.length) parts.push(Prisma.sql`a.country_code::text = ANY(${[...f.countryCode]})`);
    if (f.platform?.length) parts.push(Prisma.sql`a.platform::text = ANY(${[...f.platform]})`);
    const where = parts.length ? Prisma.sql`AND ${Prisma.join(parts, ' AND ')}` : Prisma.empty;
    const rows = await this.prisma.replica.$queryRaw<
      { day: string; rewarded: boolean; confirmed: bigint | null; estimated: bigint | null; confirmedRows: bigint; openRows: bigint }[]
    >`
      SELECT to_char(a.date, 'YYYY-MM-DD') AS day,
             coalesce(a.format::text IN ('REWARDED', 'REWARDED_INTERSTITIAL'), false) AS rewarded,
             sum(a.confirmed_earnings_micros) FILTER (WHERE a.confirmed_earnings_micros IS NOT NULL)::bigint AS confirmed,
             sum(a.estimated_earnings_micros) FILTER (WHERE a.confirmed_earnings_micros IS NULL)::bigint AS estimated,
             count(*) FILTER (WHERE a.confirmed_earnings_micros IS NOT NULL)::bigint AS "confirmedRows",
             count(*) FILTER (WHERE a.confirmed_earnings_micros IS NULL)::bigint AS "openRows"
      FROM ad_revenue_daily a
      WHERE a.date >= ${f.from}::date AND a.date <= ${f.to}::date AND a.currency = 'USD'
        ${where}
      GROUP BY 1, 2`;
    return rows.map((row) => ({
      day: row.day,
      rewarded: row.rewarded,
      confirmed: num(row.confirmed),
      estimated: num(row.estimated),
      confirmedRows: num(row.confirmedRows),
      openRows: num(row.openRows),
    }));
  }

  /** True once any ad report was imported: before that the networks are not connected. */
  async anyAdReport(): Promise<boolean> {
    return (await this.prisma.adRevenueDaily.count({ take: 1 })) > 0;
  }

  /** Booked costs by day of `incurred_on`, category and basis. */
  async expenses(f: { from: string; to: string; includeTest: boolean; seriesId?: string }): Promise<ExpenseRow[]> {
    const rows = await this.prisma.replica.$queryRaw<
      { day: string; category: string; basis: ExpenseRow['basis']; amount: bigint; rows: bigint }[]
    >`
      SELECT to_char(e.incurred_on, 'YYYY-MM-DD') AS day, e.category::text AS category, e.basis::text AS basis,
             sum(e.usd_micros)::bigint AS amount, count(*)::bigint AS rows
      FROM expense_records e
      WHERE e.incurred_on >= ${f.from}::date AND e.incurred_on <= ${f.to}::date
        -- A cancelled record and its cancelling row add up to nothing: leave both out, so a cancelled estimate is
        -- not read as an open estimate (a reversal keeps the original's day, basis and category).
        AND e.reverses_id IS NULL
        AND NOT EXISTS (SELECT 1 FROM expense_records r WHERE r.reverses_id = e.id)
        ${f.includeTest ? Prisma.empty : Prisma.sql`AND NOT e.is_test`}
        ${f.seriesId ? Prisma.sql`AND e.series_id = ${f.seriesId}::uuid` : Prisma.empty}
      GROUP BY 1, 2, 3`;
    return rows.map((row) => ({ ...row, amount: num(row.amount), rows: num(row.rows) }));
  }

  /** Purchased coins spent on unlocks x the USD value they were bought at: the recognized coin revenue (BR-311). */
  async recognizedCoins(f: MoneyFilters): Promise<Map<string, number>> {
    const rows = await this.prisma.replica.$queryRaw<{ day: string; amount: bigint }[]>`
      SELECT to_char((t.created_at AT TIME ZONE ${f.timeZone})::date, 'YYYY-MM-DD') AS day,
             sum(-t.amount::bigint * l.usd_unit_value_micros)::bigint AS amount
      FROM coin_transactions t
      JOIN coin_lots l ON l.id = t.lot_id
      WHERE t.type = 'SPEND_UNLOCK' AND t.bucket = 'PURCHASED'
        AND t.created_at >= ${dayStart(f.from, f.timeZone)}
        AND t.created_at < ${dayStart(f.to, f.timeZone)} + interval '1 day'
        ${f.includeTest ? Prisma.empty : Prisma.sql`AND NOT t.is_test`}
      GROUP BY 1`;
    return new Map(rows.map((row) => [row.day, num(row.amount)]));
  }

  /**
   * Estimated turnover taxes: gross of each payment x the rates of its storefront country on the day of capture
   * (tax_rates, entered by a person). Null when no rate exists at all (BR-894).
   */
  async taxEstimate(f: MoneyFilters): Promise<{ amount: number; rates: number } | null> {
    const rates = await this.prisma.taxRate.count({
      where: { kind: { in: ['VAT', 'SALES_TAX', 'TURNOVER_TAX'] } },
    });
    if (rates === 0) return null;
    const [row] = await this.prisma.replica.$queryRaw<{ amount: bigint | null }[]>`
      SELECT sum(floor(p.usd_gross_micros::numeric * t.rate_bps / 10000))::bigint AS amount
      FROM payments p
      LEFT JOIN checkout_sessions cs ON cs.payment_id = p.id
      JOIN tax_rates t ON t.country_code = p.storefront_country
        AND t.kind IN ('VAT', 'SALES_TAX', 'TURNOVER_TAX')
        AND t.effective_from <= (p.captured_at AT TIME ZONE ${f.timeZone})::date
        AND (t.effective_to IS NULL OR t.effective_to >= (p.captured_at AT TIME ZONE ${f.timeZone})::date)
      WHERE p.captured_at IS NOT NULL AND p.status::text = ANY(${[...CAPTURED_STATUSES]})
        AND p.usd_gross_micros IS NOT NULL
        AND p.captured_at >= ${dayStart(f.from, f.timeZone)}
        AND p.captured_at < ${dayStart(f.to, f.timeZone)} + interval '1 day'
        ${this.paymentFilters(f)}`;
    return { amount: num(row?.amount), rates };
  }

  /** Money on the bank accounts from imported statements, in USD with the rate of the booking day. Null without lines. */
  async cash(f: { from: string; to: string; includeTest: boolean }): Promise<{ in: number; out: number } | null> {
    const [row] = await this.prisma.replica.$queryRaw<{ lines: bigint; cashIn: bigint | null; cashOut: bigint | null }[]>`
      WITH lines AS (
        SELECT b.amount_minor,
               CASE WHEN b.currency = 'USD' THEN b.amount_minor * 10000
                    ELSE floor(b.amount_minor::numeric * r.usd_per_unit * 10000) END AS usd
        FROM bank_statement_lines b
        LEFT JOIN LATERAL (
          SELECT usd_per_unit FROM fx_rates WHERE currency = b.currency AND rate_date <= b.booked_on
          ORDER BY rate_date DESC LIMIT 1
        ) r ON true
        WHERE b.booked_on >= ${f.from}::date AND b.booked_on <= ${f.to}::date
          ${f.includeTest ? Prisma.empty : Prisma.sql`AND NOT b.is_test`}
      )
      SELECT count(*)::bigint AS lines,
             sum(usd) FILTER (WHERE amount_minor > 0)::bigint AS "cashIn",
             sum(-usd) FILTER (WHERE amount_minor < 0)::bigint AS "cashOut"
      FROM lines WHERE usd IS NOT NULL`;
    if (!row || num(row.lines) === 0) return null;
    return { in: num(row.cashIn), out: num(row.cashOut) };
  }

  /** Counts of the work that waits for a person, for the attention list of the overview. */
  async attention(today: string): Promise<{ kind: string; count: number; path: string }[]> {
    const [row] = await this.prisma.replica.$queryRaw<
      { mismatches: bigint; disputes: bigint; overdue: bigint; bankLines: bigint; approvals: bigint }[]
    >`
      SELECT
        (SELECT count(*) FROM reconciliation_items WHERE status = 'OPEN')::bigint AS mismatches,
        (SELECT count(*) FROM refunds WHERE kind = 'CHARGEBACK' AND status = 'PENDING' AND NOT is_test)::bigint AS disputes,
        (SELECT count(*) FROM provider_settlements
          WHERE status = 'EXPECTED' AND payout_expected_on < ${today}::date AND NOT is_test)::bigint AS overdue,
        (SELECT count(*) FROM bank_statement_lines WHERE match_status = 'UNMATCHED' AND NOT is_test)::bigint AS "bankLines",
        (SELECT count(*) FROM approvals WHERE status = 'PENDING')::bigint AS approvals`;
    return [
      { kind: 'RECONCILIATION_MISMATCHES', count: num(row?.mismatches), path: '/admin/finance/reconciliation' },
      { kind: 'OPEN_DISPUTES', count: num(row?.disputes), path: '/admin/refunds' },
      { kind: 'OVERDUE_PAYOUTS', count: num(row?.overdue), path: '/admin/finance/reconciliation' },
      { kind: 'UNMATCHED_BANK_LINES', count: num(row?.bankLines), path: '/admin/finance/reconciliation' },
      { kind: 'PENDING_APPROVALS', count: num(row?.approvals), path: '/admin/approvals' },
    ];
  }

  async productLabels(ids: readonly string[]): Promise<Map<string, string>> {
    const valid = ids.filter((id) => /^[0-9a-f-]{36}$/i.test(id));
    if (valid.length === 0) return new Map();
    const rows = await this.prisma.product.findMany({ where: { id: { in: valid } }, select: { id: true, sku: true } });
    return new Map(rows.map((row) => [row.id, row.sku]));
  }
}
