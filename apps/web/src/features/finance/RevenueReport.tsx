'use client';

import type { AnalyticsGranularity, FinanceRevenueReport } from '@platform/contracts';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { PageHeader } from '@/components/shell/StaffShell';
import { Badge } from '@/components/ui/Badge';
import { Banner } from '@/components/ui/Banner';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { FormField } from '@/components/ui/FormField';
import { Select } from '@/components/ui/Select';
import { useReauth } from '@/features/account/useReauth';
import { useI18n } from '@/i18n/provider';
import { api, financeKeys } from './api';
import {
  MetaLine,
  MoneyCard,
  ReportFilters,
  ReportState,
  Section,
  statusLabel,
  useReportFilters,
} from './report-parts';
import { useFinanceText } from './useFinanceText';

type Point = FinanceRevenueReport['points'][number];
const DIMENSIONS = [
  'CURRENCY',
  'COUNTRY',
  'PROVIDER',
  'STORE',
  'PAYMENT_METHOD',
  'PLATFORM',
  'PRODUCT',
] as const;

/** A24. Captured payments by period, with confirmed and estimated advertising side by side, never added. */
export function RevenueReport() {
  const f = useFinanceText();
  const filters = useReportFilters();
  const granularity = (
    ['WEEK', 'MONTH'].includes(filters.values.step) ? filters.values.step : 'DAY'
  ) as AnalyticsGranularity;
  const { confirmed, dialog } = useReauth();
  const report = useQuery({
    queryKey: [...financeKeys.revenue, filters.query, granularity],
    queryFn: ({ signal }) =>
      confirmed(() => api.finance.getRevenue({ query: { ...filters.query, granularity } }, { signal })),
    placeholderData: keepPreviousData,
    retry: false,
    refetchOnWindowFocus: false,
  });
  return (
    <>
      <PageHeader title={f('revenueTitle')} body={f('revenueBody')} />
      <ReportFilters filters={filters} step />
      <ReportState query={report}>
        {report.data && <RevenueBody data={report.data} />}
        {report.data && <Breakdown query={filters.query} />}
      </ReportState>
      {dialog}
    </>
  );
}

function RevenueBody({ data }: { data: FinanceRevenueReport }) {
  const f = useFinanceText();
  const { format } = useI18n();
  const m = data.measured;
  const columns: Column<Point>[] = [
    {
      id: 'date',
      header: f('revDay'),
      mono: true,
      cell: (row) => (
        <span className="flex flex-wrap items-center gap-1 whitespace-nowrap">
          {format.date(`${row.date}T12:00:00Z`, 'date', 'UTC')}
          {row.isPartial && <Badge variant="neutral" label={f('revPartial')} />}
        </span>
      ),
    },
    { id: 'coins', header: f('revCoins'), align: 'end', cell: (row) => usd(format, row.coinsNetMicrosUsd) },
    {
      id: 'plans',
      header: f('revPlans'),
      align: 'end',
      cell: (row) => usd(format, row.subscriptionsNetMicrosUsd),
    },
    { id: 'refunds', header: f('refunds'), align: 'end', cell: (row) => usd(format, row.refundsMicrosUsd) },
    {
      id: 'recognized',
      header: f('revRecognized'),
      align: 'end',
      cell: (row) => usd(format, row.recognizedCoinsMicrosUsd),
    },
    {
      id: 'adsConfirmed',
      header: f('revAdsConfirmed'),
      align: 'end',
      cell: (row) => usdOrDash(f, format, row.confirmedAdsMicrosUsd),
    },
    {
      id: 'adsEstimated',
      header: f('revAdsEstimated'),
      align: 'end',
      cell: (row) => usdOrDash(f, format, row.estimatedAdsMicrosUsd),
    },
  ];
  const card = (row: Point) => (
    <span className="grid gap-1">
      <span className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-label-lg">{format.date(`${row.date}T12:00:00Z`, 'date', 'UTC')}</span>
        {row.isPartial && <Badge variant="neutral" label={f('revPartial')} />}
      </span>
      <span className="text-body-sm text-fg-muted">
        {f('revCoins')}: {format.usdMicros(row.coinsNetMicrosUsd)} · {f('revPlans')}:{' '}
        {format.usdMicros(row.subscriptionsNetMicrosUsd)}
      </span>
      <span className="text-body-sm text-fg-subtle">
        {f('refunds')}: {format.usdMicros(row.refundsMicrosUsd)}
        {row.confirmedAdsMicrosUsd !== null &&
          ` · ${f('revAdsConfirmed')}: ${format.usdMicros(row.confirmedAdsMicrosUsd)}`}
        {row.estimatedAdsMicrosUsd !== null &&
          ` · ${f('revAdsEstimated')}: ${format.usdMicros(row.estimatedAdsMicrosUsd)}`}
      </span>
    </span>
  );
  return (
    <div data-testid="app-revenue">
      <MetaLine meta={data.meta} />
      {data.unconvertedPayments > 0 && (
        <div className="mb-4">
          <Banner
            variant="warning"
            body={f('revUnconverted', { count: data.unconvertedPayments })}
            action={{ label: f('revUnconvertedAction'), href: '/admin/finance/tax-rates' }}
          />
        </div>
      )}
      <Section title={f('confirmedTitle')} basis="MEASURED">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <MoneyCard label={f('gross')} micros={m.total.grossMicrosUsd} />
          <MoneyCard label={f('fees')} micros={m.total.feesMicrosUsd} />
          <MoneyCard
            label={f('refunds')}
            micros={m.total.refundsMicrosUsd + m.total.chargebacksMicrosUsd}
            note={`${f('chargebacks')}: ${format.usdMicros(m.total.chargebacksMicrosUsd)}`}
          />
          <MoneyCard label={f('net')} micros={m.total.netMicrosUsd} emphasis testId="app-revenue-net" />
          <MoneyCard label={f('revCoins')} micros={m.coins.netMicrosUsd} />
          <MoneyCard label={f('revPlans')} micros={m.subscriptions.netMicrosUsd} />
          <MoneyCard
            label={f('revAdsConfirmed')}
            micros={m.adsConfirmedMicrosUsd}
            missing={f('srcAdNetworks')}
          />
          <MoneyCard
            label={f('revRecognized')}
            micros={m.recognizedCoinsMicrosUsd}
            note={f('revRecognizedHelp')}
          />
        </div>
      </Section>
      <Section
        title={f('estimatedTitle')}
        aside={<span className="text-body-sm text-fg-muted">{f('estimatedNote')}</span>}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <MoneyCard
            label={f('revAdsEstimated')}
            micros={data.estimated.ads?.amountMicrosUsd ?? null}
            missing={f('srcAdNetworks')}
            method={f('methodAds')}
            note={statusLabel(f, data.estimated.adsStatus)}
          />
        </div>
      </Section>
      <Section title={f('revDay')}>
        <DataTable
          caption={f('revenueTitle')}
          columns={columns}
          rows={data.points}
          rowKey={(row) => row.date}
          rowLabel={(row) => row.date}
          renderCard={card}
          density="compact"
          empty={{ title: f('revEmptyTitle'), body: f('revEmptyBody'), variant: 'first-use' }}
        />
      </Section>
    </div>
  );
}

function Breakdown({ query }: { query: ReturnType<typeof useReportFilters>['query'] }) {
  const f = useFinanceText();
  const { format } = useI18n();
  const { confirmed, dialog } = useReauth();
  const [dimension, setDimension] = useState<(typeof DIMENSIONS)[number]>('CURRENCY');
  const breakdown = useQuery({
    queryKey: [...financeKeys.breakdown, query, dimension],
    queryFn: ({ signal }) =>
      confirmed(() => api.finance.getRevenueBreakdown({ query: { ...query, dimension } }, { signal })),
    placeholderData: keepPreviousData,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const rows = breakdown.data?.kind === 'SALES' ? breakdown.data.rows : undefined;
  type Row = NonNullable<typeof rows>[number];
  const columns: Column<Row>[] = [
    { id: 'key', header: f(`dim_${dimension}`), cell: (row) => <bdi>{row.label}</bdi> },
    { id: 'gross', header: f('gross'), align: 'end', cell: (row) => usd(format, row.sales.grossMicrosUsd) },
    { id: 'fees', header: f('fees'), align: 'end', cell: (row) => usd(format, row.sales.feesMicrosUsd) },
    {
      id: 'refunds',
      header: f('refunds'),
      align: 'end',
      cell: (row) => usd(format, row.sales.refundsMicrosUsd + row.sales.chargebacksMicrosUsd),
    },
    { id: 'net', header: f('net'), align: 'end', cell: (row) => usd(format, row.sales.netMicrosUsd) },
  ];
  return (
    <Section
      title={f('breakdownTitle')}
      aside={
        <div className="w-56">
          <FormField label={f('breakdownBy')}>
            <Select
              value={dimension}
              onChange={(next) => setDimension(next as (typeof DIMENSIONS)[number])}
              options={DIMENSIONS.map((value) => ({ value, label: f(`dim_${value}`) }))}
            />
          </FormField>
        </div>
      }
    >
      <DataTable
        caption={f('breakdownTitle')}
        columns={columns}
        rows={rows}
        rowKey={(row) => row.key}
        rowLabel={(row) => row.label}
        renderCard={(row) => (
          <span className="flex flex-wrap items-center justify-between gap-2">
            <bdi className="text-label-lg">{row.label}</bdi>
            <span className="tabular-nums">{format.usdMicros(row.sales.netMicrosUsd)}</span>
          </span>
        )}
        loading={breakdown.isFetching}
        error={breakdown.isError ? breakdown.error : undefined}
        onRetry={() => void breakdown.refetch()}
        empty={{ title: f('breakdownEmpty'), body: f('revEmptyBody'), variant: 'no-results' }}
      />
      {dialog}
    </Section>
  );
}

type Format = ReturnType<typeof useI18n>['format'];
const usd = (format: Format, micros: number) => (
  <span className="tabular-nums">{format.usdMicros(micros)}</span>
);
const usdOrDash = (f: ReturnType<typeof useFinanceText>, format: Format, micros: number | null) =>
  micros === null ? <span className="text-fg-subtle">{f('none')}</span> : usd(format, micros);
