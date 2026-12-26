'use client';

import type { FinanceOwnerOverview } from '@platform/contracts';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { PageHeader } from '@/components/shell/StaffShell';
import { Badge } from '@/components/ui/Badge';
import { Card } from '@/components/ui/Card';
import { ErrorState } from '@/components/ui/ErrorState';
import { useConfirmedQuery } from '@/features/account/useConfirmedQuery';
import { MoreDetails } from '@/features/economy/parts';
import { AlertList, useAlerts } from '@/features/insights/Dashboard';
import { centsUp, useSpendLimits } from '@/features/spend-limits/limits';
import { useI18n } from '@/i18n/provider';
import { useSession } from '@/lib/session/provider';
import { api, financeKeys } from './api';
import { financeWord } from './text';
import { useFinanceText } from './useFinanceText';
import {
  MoneyCard,
  ReportFilters,
  ReportState,
  Section,
  TestDataNotice,
  statusLabel,
  statusVariant,
  useReportFilters,
  zoneCity,
} from './report-parts';

const GRID = 'grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5';

/**
 * A01, money block (brief 6, P3): what came in today, this week, month and year, what it cost, what is estimated, and
 * the work that waits. Every number comes from `finance.getOwnerOverview`; nothing is computed or invented here.
 */
export function OwnerOverview() {
  const f = useFinanceText();
  const { format } = useI18n();
  const filters = useReportFilters();
  const { query: overview, dialog } = useConfirmedQuery({
    queryKey: [...financeKeys.overview, filters.query],
    queryFn: ({ signal }) => api.finance.getOwnerOverview({ query: filters.query }, { signal }),
    placeholderData: keepPreviousData,
    retry: false,
  });
  const day = (value: string) => format.date(`${value}T12:00:00Z`, 'date', 'UTC');
  const meta = overview.data?.meta;
  // The filter line names the period already; its exact days and the rule of conversion wait behind the «?».
  const period =
    meta &&
    f('dashboardPeriod', { from: day(meta.from), to: day(meta.to), city: zoneCity(f, meta.timeZone) });
  return (
    <>
      <PageHeader title={f('dashboardTitle')} body={[f('dashboardBody'), period].filter(Boolean).join(' ')} />
      <ReportFilters filters={filters} />
      <Attention decisions={overview.data?.attention} />
      <ReportState query={overview}>
        {overview.data && <OverviewBody data={overview.data} sliced={Boolean(filters.query.countryCode)} />}
      </ReportState>
      {/* Without the report itself (finance, who may not read it) the coins still have their place. */}
      {!overview.data && <WalletHealthBlock />}
      {dialog}
    </>
  );
}

function OverviewBody({ data, sliced }: { data: FinanceOwnerOverview; sliced: boolean }) {
  const f = useFinanceText();
  const { format } = useI18n();
  const periods = [
    ['periodToday', data.confirmedByPeriod.today],
    ['periodYesterday', data.confirmedByPeriod.yesterday],
    ['periodWeek', data.confirmedByPeriod.thisWeek],
    ['periodMonth', data.confirmedByPeriod.thisMonth],
    ['periodYear', data.confirmedByPeriod.thisYear],
  ] as const;
  const { sales, expenses } = data.confirmed;
  /** Nobody has entered the expenses: that is a step to take, not a fault of the page. */
  const needsExpenses = !sliced && data.confirmed.operatingProfitMicrosUsd === null;
  return (
    <div data-testid="app-owner-overview">
      {data.meta.includesTest && (
        <div className="mb-4">
          <TestDataNotice meta={data.meta} />
        </div>
      )}

      <Section title={f('confirmedTitle')} basis="MEASURED">
        <div className={GRID}>
          {periods.map(([key, income]) => (
            <MoneyCard
              key={key}
              label={`${f(key)} · ${f('net')}`}
              micros={income.netMicrosUsd}
              note={`${f('gross')}: ${format.usdMicros(income.grossMicrosUsd)}`}
              emphasis
              testId={`app-period-${key}`}
            />
          ))}
        </div>
      </Section>

      <Section
        title={f('expensesBlock')}
        aside={
          <Link
            href="/admin/finance/expenses"
            className="text-label-lg text-link underline-offset-4 hover:underline"
          >
            {f(needsExpenses ? 'addExpenses' : 'openReport')}
          </Link>
        }
      >
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <AiCostCard booked={expenses.aiProduction} />
          <MoneyCard label={f('expStorage')} micros={expenses.storageAndDelivery} />
          <MoneyCard label={f('expMarketing')} micros={expenses.marketing} />
          <MoneyCard label={f('expOperating')} micros={expenses.operating} />
          <MoneyCard
            label={f('operatingProfit')}
            micros={data.confirmed.operatingProfitMicrosUsd}
            missingText={f(sliced ? 'profitWholeOnly' : 'profitUnknown')}
            emphasis
          />
        </div>
      </Section>

      <MoreDetails label={f('overviewMore')} testId="app-overview-more">
        <Section title={f('salesTitle')}>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <MoneyCard label={f('gross')} micros={sales.grossMicrosUsd} />
            <MoneyCard label={f('taxes')} micros={sales.taxesMicrosUsd} />
            <MoneyCard label={f('fees')} micros={sales.feesMicrosUsd} />
            <MoneyCard label={f('refunds')} micros={sales.refundsMicrosUsd} />
            <MoneyCard label={f('chargebacks')} micros={sales.chargebacksMicrosUsd} />
            <MoneyCard label={f('net')} micros={sales.netMicrosUsd} emphasis testId="app-sales-net" />
          </div>
        </Section>

        <Section title={f('sourcesTitle')}>
          <ul className="divide-y divide-(--vy-card-border) rounded-card border border-(--vy-card-border) bg-(--vy-card-bg)">
            {data.confirmed.sources.map((row) => (
              <li key={row.source} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                <span className="text-body-md">{financeWord(f, 'source_', row.source)}</span>
                <span className="flex flex-wrap items-center gap-2">
                  <Badge variant={statusVariant(row.status)} label={statusLabel(f, row.status)} />
                  {row.netMicrosUsd === null ? (
                    <span className="text-body-md text-warning">
                      {f('missingSource', { source: f('srcAdNetworks') })}
                    </span>
                  ) : (
                    <span className="type-title-md tabular-nums">{format.usdMicros(row.netMicrosUsd)}</span>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </Section>

        <Section title={f('settlementTitle')}>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <MoneyCard label={f('pendingSettlement')} micros={data.confirmed.pendingSettlementMicrosUsd} />
            <MoneyCard label={f('settled')} micros={data.confirmed.settledMicrosUsd} />
            <MoneyCard label={f('cashIn')} micros={data.confirmed.cashIn} missing={f('srcBank')} />
            <MoneyCard label={f('cashOut')} micros={data.confirmed.cashOut} missing={f('srcBank')} />
          </div>
        </Section>

        <Section
          title={f('estimatedTitle')}
          aside={<span className="text-body-sm text-fg-muted">{f('estimatedNote')}</span>}
        >
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" data-testid="app-estimated">
            <MoneyCard
              label={f('estAds')}
              micros={data.estimated.advertising?.amountMicrosUsd ?? null}
              missing={f('srcAdNetworks')}
              method={f('methodAds')}
              note={statusLabel(f, data.estimated.advertisingStatus)}
            />
            <MoneyCard
              label={f('estRewardedAds')}
              micros={data.estimated.rewardedAdvertising?.amountMicrosUsd ?? null}
              missing={f('srcAdNetworks')}
            />
            <MoneyCard
              label={f('estOpenExpenses')}
              micros={data.estimated.openExpenses?.amountMicrosUsd ?? null}
              missing={f('srcExpenses')}
              method={f('methodExpenses')}
            />
            <MoneyCard
              label={f('estTax')}
              micros={data.estimated.taxLiability?.amountMicrosUsd ?? null}
              missing={f('srcTaxRates')}
              method={f('methodTax')}
            />
            <MoneyCard
              label={f('estProfit')}
              micros={data.estimated.operatingProfit?.amountMicrosUsd ?? null}
              missing={f('srcExpenses')}
              missingText={sliced ? f('profitWholeOnly') : undefined}
              method={f('methodProfit')}
            />
          </div>
        </Section>
        <WalletHealthBlock />
      </MoreDetails>
    </div>
  );
}

/**
 * Everything that waits for the owner, in one place: what he has to decide and what went wrong. «Nothing» stands here only
 * when both answers say so, and a report that cannot be read does not hide a problem.
 */
function Attention({ decisions }: { decisions: FinanceOwnerOverview['attention'] | undefined }) {
  const f = useFinanceText();
  const { format } = useI18n();
  const { can } = useSession();
  const alerts = useAlerts(can('analytics.platform.read'));
  const waiting = (decisions ?? []).filter((item) => item.count > 0);
  const problems = alerts.data?.items ?? [];
  const isEmpty = waiting.length === 0 && problems.length === 0;
  if (isEmpty && !alerts.isError && (!decisions || alerts.isLoading)) return null;
  return (
    <Section title={f('attentionTitle')}>
      <div className="grid gap-4" data-testid="app-attention">
        {waiting.length > 0 && (
          <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {waiting.map((item) => (
              <li key={item.kind}>
                <Link
                  href={item.path}
                  className="flex min-h-11 items-center justify-between gap-3 rounded-card border border-warning bg-(--vy-card-bg) px-4 py-3 hover:bg-(--vy-card-bg-hover)"
                >
                  <span className="text-body-md">{financeWord(f, 'attention_', item.kind)}</span>
                  <span className="flex items-center gap-1 type-title-md tabular-nums">
                    {format.number(item.count)}
                    <ChevronRight size={18} className="flip-rtl" aria-hidden />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        {problems.length > 0 && (
          <Card>
            <AlertList items={problems} />
          </Card>
        )}
        {alerts.isError ? (
          <ErrorState compact error={alerts.error} onRetry={() => void alerts.refetch()} />
        ) : (
          isEmpty && <p className="text-body-md text-fg-muted">{f('attentionNone')}</p>
        )}
      </div>
    </Section>
  );
}

/**
 * What the shooting cost. The report counts booked bills only, so a seller whose bill nobody entered would stand as 0,00
 * on a day with paid shooting: then the card says that, with the sum the limits counted.
 */
function AiCostCard({ booked }: { booked: number }) {
  const f = useFinanceText();
  const { format } = useI18n();
  const { can } = useSession();
  const counted = useSpendLimits(can('ai.budget.read')).monthly?.spentMicrosUsd ?? 0;
  const missing = booked === 0 && counted > 0;
  return (
    <MoneyCard
      label={f('expAi')}
      micros={missing ? null : booked}
      missingText={f('expAiNotBooked')}
      note={missing ? f('expAiCounted', { amount: format.usdMicros(centsUp(counted)) }) : undefined}
      testId="app-cost-ai"
    />
  );
}

/** A18 in short: coins the platform owes and frozen wallets. Finance may see it without the full reports. */
export function WalletHealthBlock() {
  const f = useFinanceText();
  const { format } = useI18n();
  const health = useQuery({
    queryKey: financeKeys.walletHealth,
    queryFn: ({ signal }) => api.finance.getWalletHealth(undefined, { signal }),
    retry: false,
  });
  if (!health.data) return null;
  const h = health.data;
  const cells: [string, string][] = [
    [f('whPurchased'), format.number(h.purchasedOutstanding)],
    [f('whLiability'), format.usdMicros(h.purchasedLiabilityMicrosUsd)],
    [f('whBonus'), format.number(h.bonusOutstanding)],
    [f('whExpiring'), format.number(h.bonusExpiringSoon)],
    [f('whDebt'), format.number(h.totalDebt)],
    [f('whFrozen'), format.number(h.frozenWallets.length)],
  ];
  return (
    <Section title={f('walletHealth')}>
      <dl className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6" data-testid="app-wallet-health">
        {cells.map(([label, value]) => (
          <div
            key={label}
            className="rounded-card border border-(--vy-card-border) bg-(--vy-card-bg) p-(--vy-card-padding)"
          >
            <dt className="text-label-md text-fg-muted">{label}</dt>
            <dd className="mt-1 type-title-md tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
    </Section>
  );
}
