import type {
  AnalyticsGranularity,
  AnalyticsMeta,
  FinanceExpenseReport,
  FinanceOwnerOverview,
  FinanceRevenueBreakdown,
  FinanceRevenueReport,
  FinanceRevenueSource,
  FinanceSales,
  MetricStatus,
} from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import { AppError } from '../../common/errors/app-error';
import { AuditService } from '../../kernel/audit/audit.service';
import { Clock } from '../../kernel/clock/clock';
import { iso } from '../../kernel/util/time';
import { PrismaService } from '../../prisma/prisma.service';
import { FinanceData, type AdRow, type ExpenseRow, type MoneyFilters, type SalesDimension, type SalesRow } from './finance.data';
import { addDays, bucketStart, buckets, reportPeriod, type ReportPeriod } from './report-period';

export interface ReportQuery {
  from?: string;
  to?: string;
  timeZone?: string;
  includeTest?: boolean;
  platform?: string[];
  countryCode?: string[];
  store?: string[];
  providerKey?: string;
  currency?: string[];
  source?: FinanceRevenueSource[];
}

/** gross - taxes - fees - refunds - chargebacks, summed over rows. */
export function salesOf(rows: readonly SalesRow[]): FinanceSales {
  const sum = (pick: (row: SalesRow) => number) => rows.reduce((total, row) => total + pick(row), 0);
  const gross = sum((row) => row.gross);
  const taxes = sum((row) => row.tax);
  const fees = sum((row) => row.fee);
  const refunds = sum((row) => row.refunds);
  const chargebacks = sum((row) => row.chargebacks);
  return {
    grossMicrosUsd: gross,
    taxesMicrosUsd: taxes,
    feesMicrosUsd: fees,
    refundsMicrosUsd: refunds,
    chargebacksMicrosUsd: chargebacks,
    netMicrosUsd: gross - taxes - fees - refunds - chargebacks,
  };
}

const EXPENSE_GROUP: Record<string, 'aiProduction' | 'storageAndDelivery' | 'marketing' | 'operating'> = {
  AI_GENERATION: 'aiProduction',
  STORAGE: 'storageAndDelivery',
  CDN_DELIVERY: 'storageAndDelivery',
  VIDEO_STREAMING: 'storageAndDelivery',
  MARKETING_ADS: 'marketing',
  MARKETING_OTHER: 'marketing',
};

const ADS_METHOD = 'Earnings that the ad networks reported but have not finalized (ad_revenue_daily, USD reports only)';
const EXPENSE_METHOD = 'Booked costs without an invoice yet (expense_records with basis ESTIMATED)';
const TAX_METHOD =
  'Gross of each captured payment x the VAT, sales or turnover tax rate of its storefront country on that day (tax_rates). Not a tax return';
const PROFIT_METHOD =
  'Confirmed net income + estimated advertising - booked costs (invoices and estimates). Estimated taxes are not subtracted';

/**
 * The owner's money reports (BR-890, A18, A24, A25). Confirmed and estimated money never share a number (TV-49). Every
 * figure is a sum over rows of payments, refunds, ad reports and booked costs; test rows only on request. A look at a
 * report is recorded in the audit log (BR-858).
 */
@Injectable()
export class OwnerReportsService {
  constructor(
    private readonly data: FinanceData,
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly clock: Clock,
  ) {}

  async overview(query: ReportQuery): Promise<FinanceOwnerOverview> {
    const now = this.clock.now();
    const period = reportPeriod(query, now);
    const filters = this.filters(query, period);
    // The fixed windows: from the earlier of the first of the year and the Monday of this week, until today.
    const yearStart = `${period.today.slice(0, 4)}-01-01`;
    const weekStart = bucketStart(period.today, 'WEEK');
    const yesterday = addDays(period.today, -1);
    // Yesterday too: on 1 January that falls on a Monday it is before both.
    const windowFrom = [weekStart, yearStart, yesterday].sort()[0]!;
    const windowFilters = { ...filters, from: windowFrom, to: period.today };
    const wantsAds = !query.source || query.source.some((source) => source === 'REWARDED_ADS' || source === 'OTHER_ADS');
    const wantsPayments =
      !query.source || query.source.some((source) => source === 'COINS' || source === 'SUBSCRIPTIONS' || source === 'OTHER');
    const adsOf = (rows: AdRow[]) =>
      query.source
        ? rows.filter((row) => query.source!.includes(row.rewarded ? 'REWARDED_ADS' : 'OTHER_ADS'))
        : rows;

    const [sales, windowSales, ads, windowAds, adsEver, settlement, expenses, tax, cash, attention] = await Promise.all([
      wantsPayments ? this.data.sales(filters) : Promise.resolve([]),
      wantsPayments ? this.data.sales(windowFilters) : Promise.resolve([]),
      wantsAds ? this.data.ads(filters).then(adsOf) : Promise.resolve([]),
      wantsAds ? this.data.ads(windowFilters).then(adsOf) : Promise.resolve([]),
      this.data.anyAdReport(),
      wantsPayments ? this.data.settlement(filters) : Promise.resolve({ pending: 0, settled: 0 }),
      this.data.expenses({ from: period.from, to: period.to, includeTest: filters.includeTest }),
      wantsPayments ? this.data.taxEstimate(filters) : Promise.resolve(null),
      this.data.cash({ from: period.from, to: period.to, includeTest: filters.includeTest }),
      this.data.attention(period.today),
    ]);

    const confirmedIncome = (from: string, to: string) => {
      const inWindow = <T extends { day: string }>(rows: T[]) => rows.filter((row) => row.day >= from && row.day <= to);
      const s = salesOf(inWindow(windowSales));
      const adsConfirmed = inWindow(windowAds).reduce((total, row) => total + row.confirmed, 0);
      return { grossMicrosUsd: s.grossMicrosUsd + adsConfirmed, netMicrosUsd: s.netMicrosUsd + adsConfirmed };
    };

    const totalSales = salesOf(sales);
    const adStatus = this.adStatus(ads, adsEver);
    const adsConfirmed = (rewarded: boolean | null) =>
      ads.filter((row) => rewarded === null || row.rewarded === rewarded).reduce((total, row) => total + row.confirmed, 0);
    const adsConfirmedRows = (rewarded: boolean) =>
      ads.filter((row) => row.rewarded === rewarded).reduce((total, row) => total + row.confirmedRows, 0);
    const adsEstimated = (rewarded: boolean | null) => {
      const rows = ads.filter((row) => (rewarded === null || row.rewarded === rewarded) && row.openRows > 0);
      return rows.length === 0
        ? null
        : { amountMicrosUsd: rows.reduce((total, row) => total + row.estimated, 0), basis: 'ESTIMATED' as const, method: ADS_METHOD };
    };

    const sources: FinanceOwnerOverview['confirmed']['sources'] = (
      ['COINS', 'SUBSCRIPTIONS', 'OTHER', 'REWARDED_ADS', 'OTHER_ADS'] as const
    )
      .filter((source) => !query.source || query.source.includes(source))
      .map((source) => {
        if (source === 'REWARDED_ADS' || source === 'OTHER_ADS') {
          const rewarded = source === 'REWARDED_ADS';
          const confirmedRows = adsConfirmedRows(rewarded);
          return {
            source,
            netMicrosUsd: confirmedRows > 0 ? adsConfirmed(rewarded) : null,
            status: confirmedRows > 0 ? adStatus : adStatus === 'OK' ? 'NO_DATA' : adStatus,
          };
        }
        const rows = sales.filter((row) => row.source === source);
        return { source, netMicrosUsd: salesOf(rows).netMicrosUsd, status: rows.length > 0 ? 'OK' : 'NO_DATA' };
      });

    const measured = expenses.filter((row) => row.basis === 'MEASURED');
    const estimatedCosts = expenses.filter((row) => row.basis !== 'MEASURED');
    const group = (key: 'aiProduction' | 'storageAndDelivery' | 'marketing' | 'operating') =>
      measured.filter((row) => (EXPENSE_GROUP[row.category] ?? 'operating') === key).reduce((total, row) => total + row.amount, 0);
    const measuredTotal = measured.reduce((total, row) => total + row.amount, 0);
    const estimatedTotal = estimatedCosts.reduce((total, row) => total + row.amount, 0);
    const confirmedNet = totalSales.netMicrosUsd + adsConfirmed(null);
    // Without any booked cost the profit is unknown, not equal to the income.
    // Booked costs belong to the whole business, not to one country, platform, store, provider, currency or source:
    // profit of a filtered slice would subtract every cost from part of the income, so it is not shown then.
    const sliced = Boolean(
      query.countryCode?.length ||
        query.platform?.length ||
        query.store?.length ||
        query.providerKey ||
        query.currency?.length ||
        query.source?.length,
    );
    const costsKnown = !sliced && expenses.length > 0 && estimatedCosts.length === 0;
    const estimatedAds = adsEstimated(null);

    await this.recordLook('overview', period, query);
    return {
      meta: this.meta(period, filters.includeTest, now),
      confirmedByPeriod: {
        today: confirmedIncome(period.today, period.today),
        yesterday: confirmedIncome(yesterday, yesterday),
        thisWeek: confirmedIncome(weekStart, period.today),
        thisMonth: confirmedIncome(`${period.today.slice(0, 7)}-01`, period.today),
        thisYear: confirmedIncome(yearStart, period.today),
      },
      confirmed: {
        sales: totalSales,
        sources,
        pendingSettlementMicrosUsd: settlement.pending,
        settledMicrosUsd: settlement.settled,
        expenses: {
          aiProduction: group('aiProduction'),
          storageAndDelivery: group('storageAndDelivery'),
          marketing: group('marketing'),
          operating: group('operating'),
        },
        operatingProfitMicrosUsd: costsKnown ? confirmedNet - measuredTotal : null,
        cashIn: cash?.in ?? null,
        cashOut: cash?.out ?? null,
      },
      estimated: {
        advertising: estimatedAds,
        rewardedAdvertising: adsEstimated(true),
        advertisingStatus: adStatus,
        openExpenses:
          estimatedCosts.length > 0 ? { amountMicrosUsd: estimatedTotal, basis: 'ESTIMATED', method: EXPENSE_METHOD } : null,
        taxLiability: tax ? { amountMicrosUsd: tax.amount, basis: 'ESTIMATED', method: TAX_METHOD } : null,
        operatingProfit:
          !sliced && expenses.length > 0
            ? {
                amountMicrosUsd: confirmedNet + (estimatedAds?.amountMicrosUsd ?? 0) - measuredTotal - estimatedTotal,
                basis: 'ESTIMATED',
                method: PROFIT_METHOD,
              }
            : null,
      },
      attention,
    };
  }

  async revenue(query: ReportQuery & { granularity: AnalyticsGranularity }): Promise<FinanceRevenueReport> {
    const now = this.clock.now();
    const period = reportPeriod(query, now);
    const filters = this.filters(query, period);
    const [sales, ads, adsEver, recognized, unconverted] = await Promise.all([
      this.data.sales(filters),
      this.data.ads(filters),
      this.data.anyAdReport(),
      this.data.recognizedCoins(filters),
      this.data.unconverted(filters),
    ]);
    const adStatus = this.adStatus(ads, adsEver);
    const confirmedRows = ads.reduce((total, row) => total + row.confirmedRows, 0);
    const openRows = ads.filter((row) => row.openRows > 0);
    const points = buckets(period, query.granularity).map((bucket) => {
      const inBucket = <T extends { day: string }>(rows: T[]) =>
        rows.filter((row) => row.day >= bucket.first && row.day <= bucket.last);
      const s = inBucket(sales);
      const a = inBucket(ads);
      const confirmedHere = a.filter((row) => row.confirmedRows > 0);
      const openHere = a.filter((row) => row.openRows > 0);
      let recognizedHere = 0;
      for (const [day, amount] of recognized) if (day >= bucket.first && day <= bucket.last) recognizedHere += amount;
      return {
        date: bucket.start,
        coinsNetMicrosUsd: salesOf(s.filter((row) => row.source === 'COINS')).netMicrosUsd,
        subscriptionsNetMicrosUsd: salesOf(s.filter((row) => row.source === 'SUBSCRIPTIONS')).netMicrosUsd,
        refundsMicrosUsd: s.reduce((total, row) => total + row.refunds, 0),
        recognizedCoinsMicrosUsd: recognizedHere,
        confirmedAdsMicrosUsd: confirmedHere.length ? confirmedHere.reduce((total, row) => total + row.confirmed, 0) : null,
        estimatedAdsMicrosUsd: openHere.length ? openHere.reduce((total, row) => total + row.estimated, 0) : null,
        isPartial: bucket.fullEnd >= period.today || bucket.first !== bucket.start || bucket.last !== bucket.fullEnd,
      };
    });
    await this.recordLook('revenue', period, query);
    return {
      meta: this.meta(period, filters.includeTest, now),
      measured: {
        total: salesOf(sales),
        coins: salesOf(sales.filter((row) => row.source === 'COINS')),
        subscriptions: salesOf(sales.filter((row) => row.source === 'SUBSCRIPTIONS')),
        adsConfirmedMicrosUsd: confirmedRows > 0 ? ads.reduce((total, row) => total + row.confirmed, 0) : null,
        recognizedCoinsMicrosUsd: [...recognized.values()].reduce((total, amount) => total + amount, 0),
      },
      estimated: {
        ads: openRows.length
          ? { amountMicrosUsd: openRows.reduce((total, row) => total + row.estimated, 0), basis: 'ESTIMATED', method: ADS_METHOD }
          : null,
        adsStatus: adStatus,
      },
      points,
      unconvertedPayments: unconverted,
    };
  }

  async revenueBreakdown(
    query: ReportQuery & { dimension: SalesDimension | 'SERIES' | 'EPISODE' | 'LANGUAGE'; limit: number },
  ): Promise<FinanceRevenueBreakdown> {
    if (query.dimension === 'SERIES' || query.dimension === 'EPISODE' || query.dimension === 'LANGUAGE') {
      // Attribution of plan and ad revenue to titles (BR-315) is not computed yet; an empty list would look like zero.
      throw new AppError('INVALID_STATE', { currentState: 'ATTRIBUTION_NOT_AVAILABLE' });
    }
    const now = this.clock.now();
    const period = reportPeriod(query, now);
    const filters = this.filters(query, period);
    const rows = await this.data.sales(filters, query.dimension);
    const keys = [...new Set(rows.map((row) => row.key))];
    const labels = query.dimension === 'PRODUCT' ? await this.data.productLabels(keys) : new Map<string, string>();
    const result = keys
      .map((key) => ({ key, label: labels.get(key) ?? key, sales: salesOf(rows.filter((row) => row.key === key)) }))
      .sort((a, b) => b.sales.grossMicrosUsd - a.sales.grossMicrosUsd || a.key.localeCompare(b.key))
      .slice(0, query.limit);
    await this.recordLook('revenue_breakdown', period, query);
    return { kind: 'SALES', meta: this.meta(period, filters.includeTest, now), rows: result };
  }

  async expenses(query: {
    from?: string;
    to?: string;
    timeZone?: string;
    granularity: AnalyticsGranularity;
    seriesId?: string;
    includeTest?: boolean;
  }): Promise<FinanceExpenseReport> {
    const now = this.clock.now();
    const period = reportPeriod(query, now, 30);
    const includeTest = query.includeTest ?? false;
    const rows = await this.data.expenses({ from: period.from, to: period.to, includeTest, seriesId: query.seriesId });
    const totals = (list: ExpenseRow[]) => {
      const byCategory = new Map<string, number>();
      for (const row of list) byCategory.set(row.category, (byCategory.get(row.category) ?? 0) + row.amount);
      return [...byCategory]
        .map(([category, amountMicrosUsd]) => ({ category: category as FinanceExpenseReport['measured'][number]['category'], amountMicrosUsd }))
        .sort((a, b) => b.amountMicrosUsd - a.amountMicrosUsd);
    };
    const measured = rows.filter((row) => row.basis === 'MEASURED');
    const estimated = rows.filter((row) => row.basis !== 'MEASURED');
    await this.recordLook('expenses', period, query);
    return {
      meta: this.meta(period, includeTest, now),
      measured: totals(measured),
      estimated: totals(estimated).map(({ category, amountMicrosUsd }) => ({
        category,
        estimate: { amountMicrosUsd, basis: 'ESTIMATED', method: EXPENSE_METHOD },
      })),
      points: buckets(period, query.granularity).map((bucket) => {
        const inBucket = (list: ExpenseRow[]) => list.filter((row) => row.day >= bucket.first && row.day <= bucket.last);
        return {
          date: bucket.start,
          measured: totals(inBucket(measured)),
          estimated: totals(inBucket(estimated)),
          // BR-1208 needs published minutes per interval; that rollup does not exist yet.
          costPerFinishedMinuteMicrosUsd: null,
          isPartial: bucket.fullEnd >= period.today || bucket.first !== bucket.start || bucket.last !== bucket.fullEnd,
        };
      }),
    };
  }

  // ---- internals ---------------------------------------------------------------------------------

  private filters(query: ReportQuery, period: ReportPeriod): MoneyFilters {
    return {
      from: period.from,
      to: period.to,
      timeZone: period.timeZone,
      includeTest: query.includeTest ?? false,
      countryCode: query.countryCode,
      platform: query.platform,
      store: query.store,
      providerKey: query.providerKey,
      currency: query.currency,
      source: query.source,
    };
  }

  /** OK, PARTIAL (some days not finalized), NO_DATA, or AWAITING_CONFIGURATION before the first report ever. */
  private adStatus(rows: AdRow[], ever: boolean): MetricStatus {
    if (!ever) return 'AWAITING_CONFIGURATION';
    if (rows.length === 0) return 'NO_DATA';
    return rows.some((row) => row.openRows > 0) ? 'PARTIAL' : 'OK';
  }

  private meta(period: ReportPeriod, includesTest: boolean, now: Date): AnalyticsMeta {
    return {
      from: period.from,
      to: period.to,
      timeZone: period.timeZone,
      includesTest,
      generatedAt: iso(now),
      // The reports read the tables live.
      dataUntil: iso(now),
      money: 'SHOWN',
    };
  }

  /** BR-858: every look at a full report is evidence. */
  private async recordLook(report: string, period: ReportPeriod, query: object): Promise<void> {
    await this.prisma.inTransaction(async (tx) => {
      this.audit.record(tx, {
        action: 'finance.report.view',
        entityType: 'finance_report',
        entityId: null,
        after: { report, from: period.from, to: period.to, timeZone: period.timeZone, query: JSON.parse(JSON.stringify(query)) },
      });
    });
  }
}
