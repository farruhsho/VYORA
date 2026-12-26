import { routes } from '@platform/contracts';
import type { Payment } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { TestApp, type SignedIn } from '../../../test/harness';
import { DAY, MINUTE, addMs } from '../../kernel/util/time';
import { FinanceModule } from './finance.module';
import { addDays, buckets } from './report-period';

const { finance } = routes;

let app: TestApp;
let owner: SignedIn;
let manager: SignedIn;
let support: SignedIn;
let buyer: { id: string };

/** Noon UTC of the real day, so that "today" of the reports is stable while the test runs. */
const NOW = new Date(`${new Date().toISOString().slice(0, 10)}T12:00:00Z`);
const TODAY = NOW.toISOString().slice(0, 10);
const at = (daysAgo: number) => addMs(NOW, -daysAgo * DAY);

interface Seed {
  kind: Payment['kind'];
  currency: string;
  gross: number;
  tax: number;
  fee: number;
  usdGross: number | null;
  daysAgo: number;
  country: string;
  isTest?: boolean;
  status?: Payment['status'];
}

/** The rows of the report, as the database holds them. */
const seeds: Seed[] = [
  { kind: 'COIN_PACK', currency: 'KGS', gross: 50_000, tax: 6_000, fee: 1_250, usdGross: 5_712_345, daysAgo: 0, country: 'KG' },
  { kind: 'COIN_PACK', currency: 'KZT', gross: 250_000, tax: 30_000, fee: 7_000, usdGross: 4_801_234, daysAgo: 2, country: 'KZ', status: 'CHARGEBACK_LOST' },
  { kind: 'SUBSCRIPTION_INITIAL', currency: 'USD', gross: 799, tax: 0, fee: 52, usdGross: 7_990_000, daysAgo: 1, country: 'KG' },
  { kind: 'SUBSCRIPTION_RENEWAL', currency: 'USD', gross: 799, tax: 96, fee: 52, usdGross: 7_990_000, daysAgo: 3, country: 'US' },
  // Left out: a test payment, one without a rate, one outside the period.
  { kind: 'COIN_PACK', currency: 'USD', gross: 999, tax: 0, fee: 0, usdGross: 9_990_000, daysAgo: 1, country: 'KG', isTest: true },
  { kind: 'COIN_PACK', currency: 'UZS', gross: 1_000_000, tax: 0, fee: 0, usdGross: null, daysAgo: 1, country: 'UZ' },
  { kind: 'COIN_PACK', currency: 'USD', gross: 499, tax: 0, fee: 0, usdGross: 4_990_000, daysAgo: 20, country: 'KG' },
];
const payments: Payment[] = [];
const REFUND_USD = 1_142_469;
const CHARGEBACK_USD = 4_801_234;

const floorShare = (part: number, seed: Seed) => Math.floor((part * seed.usdGross!) / seed.gross);
const inPeriod = (seed: Seed) => !seed.isTest && seed.usdGross !== null && seed.daysAgo <= 6;

async function seedPayment(seed: Seed): Promise<Payment> {
  const when = at(seed.daysAgo);
  return app.prisma.payment.create({
    data: {
      userId: buyer.id,
      provider: 'GATEWAY',
      providerKey: 'bank',
      kind: seed.kind,
      providerTransactionId: randomUUID(),
      status: seed.status ?? 'COMPLETED',
      environment: seed.isTest ? 'SANDBOX' : 'PRODUCTION',
      isTest: seed.isTest ?? false,
      settlementStatus: seed.isTest ? 'NOT_EXPECTED' : 'PENDING',
      authorizedAt: when,
      capturedAt: when,
      verifiedAt: when,
      grossMinor: seed.gross,
      taxMinor: seed.tax,
      feeMinor: seed.fee,
      netMinor: seed.gross - seed.fee,
      currency: seed.currency,
      usdGrossMicros: seed.usdGross === null ? null : BigInt(seed.usdGross),
      usdNetMicros: seed.usdGross === null ? null : BigInt(seed.usdGross - floorShare(seed.fee, seed)),
      storefrontCountry: seed.country,
      purchasedAt: when,
    },
  });
}

beforeAll(async () => {
  app = await TestApp.start({ imports: [FinanceModule] });
  app.clock.set(NOW);
  owner = await app.make.staff('owner');
  manager = await app.make.staff('finance');
  support = await app.make.staff('support_agent');
  buyer = await app.make.user();
  for (const seed of seeds) payments.push(await seedPayment(seed));
  await app.prisma.refund.create({
    data: {
      paymentId: payments[0]!.id,
      provider: 'GATEWAY',
      providerKey: 'bank',
      providerRefundId: randomUUID(),
      kind: 'REFUND',
      status: 'SUCCEEDED',
      initiator: 'FINANCE',
      amountMinor: 10_000,
      currency: 'KGS',
      usdMicros: BigInt(REFUND_USD),
      occurredAt: at(0),
    },
  });
  await app.prisma.refund.create({
    data: {
      paymentId: payments[1]!.id,
      provider: 'GATEWAY',
      providerKey: 'bank',
      refundReference: `cb-${randomUUID().slice(0, 8)}`,
      kind: 'CHARGEBACK',
      status: 'SUCCEEDED',
      initiator: 'PSP',
      amountMinor: 250_000,
      currency: 'KZT',
      usdMicros: BigInt(CHARGEBACK_USD),
      occurredAt: at(1),
    },
  });
  const ad = (date: string, format: 'REWARDED' | 'INTERSTITIAL', estimated: number, confirmed: number | null, isTest = false) =>
    app.prisma.adRevenueDaily.create({
      data: {
        date: new Date(`${date}T00:00:00Z`),
        network: 'ADMOB',
        platform: 'ANDROID',
        adUnitId: `unit-${format}-${isTest}`,
        countryCode: 'KG',
        format,
        estimatedEarningsMicros: BigInt(estimated),
        confirmedEarningsMicros: confirmed === null ? null : BigInt(confirmed),
        confirmedAt: confirmed === null ? null : NOW,
        currency: 'USD',
        isTest,
      },
    });
  await ad(addDays(TODAY, -2), 'REWARDED', 3_100_000, 3_000_000);
  await ad(addDays(TODAY, -1), 'INTERSTITIAL', 900_000, null);
  await ad(addDays(TODAY, -1), 'REWARDED', 5_000_000, 5_000_000, true);
});
afterAll(() => app.close());

/** The owner confirms the password again: the reports want a confirmation of the last 30 minutes. */
const fresh = async (): Promise<SignedIn> => {
  owner = await app.make.signIn(owner.user, {}, true);
  return owner;
};

const UTC = { timeZone: 'UTC' } as const;

describe('the owner overview', () => {
  it('is a sum over the rows: captured payments, refunds, chargebacks and finalized ads, without test rows', async () => {
    const { client } = await fresh();
    const overview = await client.call(finance.getOwnerOverview, { query: UTC });
    const rows = seeds.filter(inPeriod);
    const gross = rows.reduce((total, seed) => total + seed.usdGross!, 0);
    const taxes = rows.reduce((total, seed) => total + floorShare(seed.tax, seed), 0);
    const fees = rows.reduce((total, seed) => total + floorShare(seed.fee, seed), 0);
    expect(overview.confirmed.sales).toEqual({
      grossMicrosUsd: gross,
      taxesMicrosUsd: taxes,
      feesMicrosUsd: fees,
      refundsMicrosUsd: REFUND_USD,
      chargebacksMicrosUsd: CHARGEBACK_USD,
      netMicrosUsd: gross - taxes - fees - REFUND_USD - CHARGEBACK_USD,
    });
    expect(overview.meta).toMatchObject({ from: addDays(TODAY, -6), to: TODAY, timeZone: 'UTC', includesTest: false, money: 'SHOWN' });

    const source = (name: string) => overview.confirmed.sources.find((row) => row.source === name);
    const coins = rows.filter((seed) => seed.kind === 'COIN_PACK');
    expect(source('COINS')).toEqual({
      source: 'COINS',
      status: 'OK',
      netMicrosUsd:
        coins.reduce((total, seed) => total + seed.usdGross! - floorShare(seed.tax, seed) - floorShare(seed.fee, seed), 0) -
        REFUND_USD -
        CHARGEBACK_USD,
    });
    // Finalized and open advertising never share a number (TV-49).
    expect(source('REWARDED_ADS')).toEqual({ source: 'REWARDED_ADS', netMicrosUsd: 3_000_000, status: 'PARTIAL' });
    expect(overview.estimated.advertising).toMatchObject({ amountMicrosUsd: 900_000, basis: 'ESTIMATED' });
    expect(overview.estimated.rewardedAdvertising).toBeNull();
    expect(overview.estimated.advertisingStatus).toBe('PARTIAL');

    // Today: the first payment and its refund.
    const first = seeds[0]!;
    const todayNet = first.usdGross! - floorShare(first.tax, first) - floorShare(first.fee, first) - REFUND_USD;
    expect(overview.confirmedByPeriod.today).toEqual({ grossMicrosUsd: first.usdGross, netMicrosUsd: todayNet });

    // Missing sources are null, never zero (BR-890, BR-894).
    expect(overview.confirmed.operatingProfitMicrosUsd).toBeNull();
    expect(overview.confirmed.cashIn).toBeNull();
    expect(overview.estimated.taxLiability).toBeNull();
    expect(overview.estimated.operatingProfit).toBeNull();
    expect(overview.confirmed.pendingSettlementMicrosUsd).toBeGreaterThan(0);
  });

  it('applies the filters of the query and counts test rows only on request', async () => {
    const { client } = await fresh();
    const kg = await client.call(finance.getOwnerOverview, { query: { ...UTC, countryCode: ['KG'] } });
    const kgRows = seeds.filter((seed) => inPeriod(seed) && seed.country === 'KG');
    expect(kg.confirmed.sales.grossMicrosUsd).toBe(kgRows.reduce((total, seed) => total + seed.usdGross!, 0));
    expect(kg.confirmed.sales.chargebacksMicrosUsd).toBe(0);

    const plans = await client.call(finance.getOwnerOverview, { query: { ...UTC, source: ['SUBSCRIPTIONS'] } });
    expect(plans.confirmed.sources.map((row) => row.source)).toEqual(['SUBSCRIPTIONS']);
    expect(plans.confirmed.sales.grossMicrosUsd).toBe(7_990_000 * 2);

    const withTest = await client.call(finance.getOwnerOverview, { query: { ...UTC, includeTest: true } });
    expect(withTest.meta.includesTest).toBe(true);
    const all = seeds.filter(inPeriod).reduce((total, seed) => total + seed.usdGross!, 0);
    expect(withTest.confirmed.sales.grossMicrosUsd).toBe(all + 9_990_000);
    expect(withTest.confirmed.sources.find((row) => row.source === 'REWARDED_ADS')?.netMicrosUsd).toBe(8_000_000);
  });

  it('opens only for the owner with a fresh confirmation, and every look is audited (BR-858)', async () => {
    const { client } = await fresh();
    const before = await app.prisma.auditLog.count({ where: { action: 'finance.report.view', actorUserId: owner.user.id } });
    await client.call(finance.getRevenue, { query: UTC });
    expect(await app.prisma.auditLog.count({ where: { action: 'finance.report.view', actorUserId: owner.user.id } })).toBe(
      before + 1,
    );
    for (const person of [manager, support]) {
      expect((await person.client.fail(finance.getOwnerOverview, { query: UTC })).status).toBe(403);
      expect((await person.client.fail(finance.getRevenue, { query: UTC })).status).toBe(403);
    }
    // A session whose last confirmation is 31 minutes old.
    const stale = await app.make.signIn(owner.user, {}, true);
    await app.prisma.session.update({ where: { id: stale.sessionId }, data: { authenticatedAt: addMs(NOW, -31 * MINUTE) } });
    expect((await stale.client.fail(finance.getOwnerOverview, { query: UTC })).code).toBe('REAUTH_REQUIRED');
  });
});

describe('revenue', () => {
  it('splits coins and plans by day, keeps ads apart and counts payments without a rate', async () => {
    const { client } = await fresh();
    const report = await client.call(finance.getRevenue, { query: { ...UTC, granularity: 'DAY' } });
    expect(report.unconvertedPayments).toBe(1);
    expect(report.measured.adsConfirmedMicrosUsd).toBe(3_000_000);
    expect(report.estimated.ads).toMatchObject({ amountMicrosUsd: 900_000 });
    expect(report.points).toHaveLength(7);
    expect(report.points.at(-1)).toMatchObject({ date: TODAY, isPartial: true, refundsMicrosUsd: REFUND_USD });
    const total = report.points.reduce((sum, point) => sum + point.coinsNetMicrosUsd + point.subscriptionsNetMicrosUsd, 0);
    expect(total).toBe(report.measured.total.netMicrosUsd);
    expect(report.measured.coins.netMicrosUsd + report.measured.subscriptions.netMicrosUsd).toBe(report.measured.total.netMicrosUsd);
  });

  it('breaks sales down by currency, largest first', async () => {
    const { client } = await fresh();
    const breakdown = await client.call(finance.getRevenueBreakdown, { query: { ...UTC, dimension: 'CURRENCY' } });
    expect(breakdown.kind).toBe('SALES');
    if (breakdown.kind !== 'SALES') return;
    expect(breakdown.rows.map((row) => row.key)).toEqual(['USD', 'KGS', 'KZT']);
    expect(breakdown.rows[0]!.sales.grossMicrosUsd).toBe(7_990_000 * 2);
    const refused = await client.fail(finance.getRevenueBreakdown, { query: { ...UTC, dimension: 'SERIES' } });
    expect(refused.code).toBe('INVALID_STATE');
  });

  it('buckets weeks and months inside the period', () => {
    expect(buckets({ from: '2026-12-01', to: '2026-12-21' }, 'WEEK').map((bucket) => bucket.start)).toEqual([
      '2026-11-30',
      '2026-12-07',
      '2026-12-14',
      '2026-12-21',
    ]);
    expect(buckets({ from: '2026-11-20', to: '2026-12-02' }, 'MONTH')).toEqual([
      { start: '2026-11-01', first: '2026-11-20', last: '2026-11-30', fullEnd: '2026-11-30' },
      { start: '2026-12-01', first: '2026-12-01', last: '2026-12-02', fullEnd: '2026-12-31' },
    ]);
  });
});

describe('tax rates', () => {
  it('turn the null estimate into rate x gross, end the rate before, and refuse the past', async () => {
    const { client } = await fresh();
    const created = await client.call(finance.createTaxRate, {
      body: { countryCode: 'KG', kind: 'VAT', rateBps: 1200, effectiveFrom: addDays(TODAY, -30), source: 'Tax Code of the Kyrgyz Republic, art. 1' },
    });
    expect(created).toMatchObject({ rateBps: 1200, effectiveTo: null, createdBy: { id: owner.user.id } });
    const overview = await client.call(finance.getOwnerOverview, { query: UTC });
    const kg = seeds.filter((seed) => inPeriod(seed) && seed.country === 'KG');
    expect(overview.estimated.taxLiability).toMatchObject({
      basis: 'ESTIMATED',
      amountMicrosUsd: kg.reduce((total, seed) => total + Math.floor((seed.usdGross! * 1200) / 10_000), 0),
    });

    await client.call(finance.createTaxRate, {
      body: { countryCode: 'KG', kind: 'VAT', rateBps: 1000, effectiveFrom: addDays(TODAY, 10), source: 'Change of the Tax Code' },
    });
    const { items } = await manager.client.call(finance.listTaxRates);
    expect(items.find((row) => row.id === created.id)?.effectiveTo).toBe(addDays(TODAY, 9));
    const past = await client.fail(finance.createTaxRate, {
      body: { countryCode: 'KG', kind: 'VAT', rateBps: 500, effectiveFrom: addDays(TODAY, -60), source: 'An older rate' },
    });
    expect(past.code).toBe('CONFLICT');
    expect(await app.prisma.auditLog.count({ where: { action: 'finance.tax_rate.create', actorUserId: owner.user.id } })).toBe(2);
    expect((await support.client.fail(finance.listTaxRates)).status).toBe(403);
  });
});

describe('booked costs', () => {
  it('need a rate of the day, book in USD, and are cancelled by a negative record once', async () => {
    const { client } = await app.make.signIn(manager.user, {}, true);
    const body = {
      category: 'AI_GENERATION' as const,
      vendor: 'Model host',
      incurredOn: addDays(TODAY, -1),
      amountMinor: 120_000,
      currency: 'EUR',
      basis: 'MEASURED' as const,
    };
    expect((await client.fail(finance.createExpenseRecord, { body })).code).toBe('INVALID_STATE');
    await client.call(finance.createFxRate, {
      body: { rateDate: addDays(TODAY, -2), currency: 'EUR', usdPerUnit: '1.0425', source: 'ECB' },
    });
    const duplicate = await client.fail(finance.createFxRate, {
      body: { rateDate: addDays(TODAY, -2), currency: 'EUR', usdPerUnit: '1.05', source: 'ECB' },
    });
    expect(duplicate.code).toBe('UNIQUE_CONSTRAINT');
    const record = await client.call(finance.createExpenseRecord, { body });
    expect(record).toMatchObject({ usdMicros: 1_251_000_000, amount: { amountMinor: 120_000, currency: 'EUR' }, isTest: false });

    const overview = await (await fresh()).client.call(finance.getOwnerOverview, { query: UTC });
    expect(overview.confirmed.expenses.aiProduction).toBe(1_251_000_000);
    expect(overview.confirmed.operatingProfitMicrosUsd).toBe(
      overview.confirmed.sales.netMicrosUsd + 3_000_000 - 1_251_000_000,
    );

    // An estimate until the invoice arrives: open while it stands, gone once it is cancelled.
    const estimate = await client.call(finance.createExpenseRecord, {
      body: { ...body, amountMinor: 40_000, basis: 'ESTIMATED' as const },
    });
    const open = await (await fresh()).client.call(finance.getOwnerOverview, { query: UTC });
    expect(open.estimated.openExpenses).toMatchObject({ amountMicrosUsd: 417_000_000, basis: 'ESTIMATED' });
    expect(open.confirmed.operatingProfitMicrosUsd).toBeNull();
    await client.call(finance.reverseExpenseRecord, {
      params: { expenseId: estimate.id },
      body: { reasonText: 'The invoice is booked instead' },
    });
    const settled = await (await fresh()).client.call(finance.getOwnerOverview, { query: UTC });
    expect(settled.estimated.openExpenses).toBeNull();
    expect(settled.confirmed.operatingProfitMicrosUsd).toBe(overview.confirmed.operatingProfitMicrosUsd);
    const report = await (await fresh()).client.call(finance.getExpenses, { query: { ...UTC, granularity: 'DAY' } });
    expect(report.estimated).toEqual([]);

    // Costs are the whole platform's: no profit for one country's income.
    const kg = await (await fresh()).client.call(finance.getOwnerOverview, { query: { ...UTC, countryCode: ['KG'] } });
    expect(kg.confirmed.operatingProfitMicrosUsd).toBeNull();
    expect(kg.estimated.operatingProfit).toBeNull();

    const reversal = await client.call(finance.reverseExpenseRecord, {
      params: { expenseId: record.id },
      body: { reasonText: 'Booked twice by mistake' },
    });
    expect(reversal).toMatchObject({ reversesId: record.id, usdMicros: -1_251_000_000 });
    const again = await client.fail(finance.reverseExpenseRecord, {
      params: { expenseId: record.id },
      body: { reasonText: 'Booked twice by mistake' },
    });
    expect(again.code).toBe('INVALID_STATE');
    const page = await client.call(finance.listExpenseRecords, { query: {} });
    expect(page.items.find((row) => row.id === record.id)?.reversedById).toBe(reversal.id);
    expect(await app.prisma.auditLog.count({ where: { action: 'finance.expense.reverse', entityId: record.id } })).toBe(1);
  });
});

describe('reconciliation', () => {
  it('records a capture whose event shows another amount, and a person closes it with an explanation', async () => {
    const { client } = await app.make.signIn(manager.user, {}, true);
    const payment = payments[0]!;
    await app.prisma.paymentEvent.create({
      data: {
        paymentId: payment.id,
        type: 'CAPTURED',
        amountMinor: payment.grossMinor + 500,
        currency: payment.currency,
        actorType: 'SYSTEM',
        dedupeKey: `${payment.id}:CAPTURED:test`,
        occurredAt: NOW,
      },
    });
    const run = await client.call(finance.startReconciliation, { body: { kind: 'GATEWAY_PAYMENTS' } });
    expect(run).toMatchObject({ kind: 'GATEWAY_PAYMENTS', status: 'SUCCEEDED' });
    expect(run.checkedCount).toBe(seeds.filter((seed) => !seed.isTest && seed.daysAgo <= 7).length);
    const items = await client.call(finance.listReconciliationItems, { query: { runId: run.id } });
    const mismatch = items.items.find((item) => item.entityId === payment.id && item.issue === 'AMOUNT_MISMATCH');
    expect(mismatch).toMatchObject({ differenceMinor: 500, currency: 'KGS', status: 'OPEN', kind: 'GATEWAY_PAYMENTS' });
    // Nothing about the money changed.
    expect(await app.prisma.payment.findUniqueOrThrow({ where: { id: payment.id } })).toMatchObject({
      grossMinor: payment.grossMinor,
      status: payment.status,
    });

    const unsupported = await client.fail(finance.startReconciliation, { body: { kind: 'BANK_STATEMENTS' } });
    expect(unsupported.code).toBe('INTEGRATION_AWAITING_CONFIGURATION');

    const closed = await client.call(finance.resolveReconciliationItem, {
      params: { itemId: mismatch!.id },
      body: { status: 'ACCEPTED', resolution: 'The bank added a surcharge that we keep' },
    });
    expect(closed).toMatchObject({ status: 'ACCEPTED', resolvedBy: { id: manager.user.id } });
    const twice = await client.fail(finance.resolveReconciliationItem, {
      params: { itemId: mismatch!.id },
      body: { status: 'RESOLVED', resolution: 'The bank added a surcharge that we keep' },
    });
    expect(twice.code).toBe('INVALID_STATE');
    expect(await app.prisma.auditLog.count({ where: { action: 'finance.reconciliation.resolve', entityId: mismatch!.id } })).toBe(1);
    expect((await support.client.fail(finance.listReconciliationItems, { query: {} })).status).toBe(403);
    const runs = await client.call(finance.listReconciliationRuns, { query: {} });
    expect(runs.items[0]!.id).toBe(run.id);
  });

  it('shows coins owed and open mismatches to finance', async () => {
    const health = await manager.client.call(finance.getWalletHealth);
    expect(health.openMismatches).toBe(await app.prisma.reconciliationItem.count({ where: { status: 'OPEN' } }));
    expect(health.purchasedOutstanding).toBeGreaterThanOrEqual(0);
    expect((await support.client.fail(finance.getWalletHealth)).status).toBe(403);
  });
});
