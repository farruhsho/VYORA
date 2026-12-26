'use client';

import type { AnalyticsViewerFunnel, ViewerFunnelCounts, ViewerFunnelGroup } from '@platform/contracts';
import { analyticsRoutes } from '@platform/contracts/dist/routes/analytics.routes';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { clsx } from 'clsx';
import { PageHeader } from '@/components/shell/StaffShell';
import { Chip } from '@/components/ui/Chip';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { LoadingRegion, Skeleton } from '@/components/ui/Skeleton';
import { Tabs } from '@/components/ui/Tabs';
import { MoreDetails } from '@/features/economy/parts';
import { browserTimeZone, localDay, shiftDay } from '@/features/insights/filters';
import { useInsightsText, type InsightsText } from '@/features/insights/text';
import { useI18n } from '@/i18n/provider';
import { apiFor } from '@/lib/api/client';
import { useUrlFilters } from '@/lib/utils/useUrlFilters';
import { ClipLinks } from './ClipLinks';

const api = apiFor({ analytics: analyticsRoutes });

type Row = AnalyticsViewerFunnel['rows'][number];
const PERIODS = ['7', '30', '90'] as const;
const GROUPS = ['DAY', 'SERIES', 'SOURCE', 'CAMPAIGN'] as const satisfies readonly ViewerFunnelGroup[];
const STEPS = [
  'visitors',
  'startedFirst',
  'finishedFirst',
  'reachedLocked',
  'opened',
  'openedByAd',
  'openedByCoins',
  'openedByPlan',
  'signedUp',
  'startedPayment',
  'paid',
] as const satisfies readonly (keyof ViewerFunnelCounts)[];
/** The ways of one step: shown under it, not as steps of their own. */
const PARTS: readonly string[] = ['openedByAd', 'openedByCoins', 'openedByPlan'];
const COLUMNS = STEPS.filter((step) => !PARTS.includes(step)) as Exclude<
  (typeof STEPS)[number],
  'openedByAd' | 'openedByCoins' | 'openedByPlan'
>[];

/** «Воронка»: from the first visit to a payment, for the owner on a phone. One request, one plain table, no charts. */
export function FunnelScreen() {
  const r = useInsightsText();
  const { format } = useI18n();
  const { values, set, pending } = useUrlFilters(['days', 'by', 'series', 'source'] as const);
  const days = PERIODS.find((period) => period === values.days) ?? '7';
  const groupBy = GROUPS.find((group) => group === values.by) ?? 'DAY';
  const today = localDay();
  const period = { from: shiftDay(today, -(Number(days) - 1)), to: today, timeZone: browserTimeZone() };
  const query = {
    ...period,
    groupBy,
    ...(values.series ? { seriesId: values.series } : {}),
    ...(values.source ? { source: values.source } : {}),
  };
  const funnel = useQuery({
    queryKey: ['admin', 'viewer-funnel', query],
    queryFn: ({ signal }) => api.analytics.getViewerFunnel({ query }, { signal }),
    placeholderData: keepPreviousData,
  });
  const report = funnel.data;
  const titleName = useTitleName(values.series, period);

  return (
    <>
      <PageHeader title={r('wayTitle')} body={r('wayBody')} />
      <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label={r('wayPeriod')}>
        {PERIODS.map((n) => (
          <Chip
            key={n}
            label={r('wayDays', { n: Number(n) })}
            selected={n === days}
            onClick={() => set({ days: n === '7' ? '' : n })}
          />
        ))}
        {values.series && (
          <Chip
            label={r('wayFilter_series', { name: titleName ?? '…' })}
            onRemove={() => set({ series: '' })}
          />
        )}
        {values.source && (
          <Chip
            label={r('wayFilter_source', { name: sourceName(r, values.source) })}
            onRemove={() => set({ source: '' })}
          />
        )}
      </div>
      <div className="grid gap-6">
        {funnel.isError && !report ? (
          <ErrorState error={funnel.error} onRetry={() => void funnel.refetch()} />
        ) : !report ? (
          <LoadingRegion className="grid gap-2">
            {Array.from({ length: 6 }, (_, index) => (
              <Skeleton key={index} shape="row" />
            ))}
          </LoadingRegion>
        ) : (
          <div className={clsx('grid gap-6', (pending || funnel.isPlaceholderData) && 'opacity-60')}>
            {report.total.visitors === 0 ? (
              <EmptyState title={r('wayEmpty')} body={r('wayEmptyBody')} variant="first-use" />
            ) : (
              <>
                <Steps counts={report.total} />
                <section className="grid gap-3">
                  <Tabs
                    items={GROUPS.map((id) => ({ id, label: r(`wayBy_${id}`) }))}
                    value={groupBy}
                    onChange={(id) => set({ by: id === 'DAY' ? '' : id })}
                    label={r('wayBy')}
                  >
                    <div className="grid gap-3">
                      <p className="max-w-reading text-body-sm text-fg-muted">{r(`wayHint_${groupBy}`)}</p>
                      <Breakdown
                        report={report}
                        today={today}
                        onOpen={(row) =>
                          set(
                            report.groupBy === 'SERIES'
                              ? { series: row.key ?? '', by: '' }
                              : { source: row.key ?? '', by: '' },
                          )
                        }
                      />
                    </div>
                  </Tabs>
                </section>
              </>
            )}
            {report.unlinkedVisits > 0 && (
              <p className="max-w-reading text-body-sm text-fg-muted">
                {r('wayUnlinked', { n: report.unlinkedVisits })}
              </p>
            )}
          </div>
        )}
        <ClipLinks />
        <MoreDetails label={r('wayHow')}>
          <ul className="grid max-w-reading list-disc gap-2 ps-5 text-body-sm text-fg-muted">
            <li>{r('wayHow1')}</li>
            <li>{r('wayHow2')}</li>
            <li>{r('wayHow3')}</li>
            <li>{r('wayHow4')}</li>
            <li>{r('wayHow5')}</li>
          </ul>
        </MoreDetails>
      </div>
      <p className="sr-only" role="status">
        {report && !funnel.isPlaceholderData
          ? `${r('way_visitors')}: ${format.number(report.total.visitors)}`
          : ''}
      </p>
    </>
  );
}

/** The whole way of the period as a table that fits a phone: the step, the people, their part of all new people. */
function Steps({ counts }: { counts: ViewerFunnelCounts }) {
  const r = useInsightsText();
  const { format } = useI18n();
  return (
    <div className="overflow-hidden rounded-card border border-line-subtle bg-surface-1">
      <table className="w-full text-body-md">
        <caption className="sr-only">{r('wayTotal')}</caption>
        <thead>
          <tr className="text-label-md text-fg-subtle">
            <th scope="col" className="px-4 py-3 text-start font-normal">
              {r('wayStep')}
            </th>
            <th scope="col" className="px-2 py-3 text-end font-normal">
              {r('wayPeople')}
            </th>
            <th scope="col" className="py-3 ps-2 pe-4 text-end font-normal whitespace-nowrap">
              {r('wayShare')}
            </th>
          </tr>
        </thead>
        <tbody>
          {STEPS.map((step) => {
            const count = counts[step];
            const part = PARTS.includes(step);
            // Without the right to finance the API says nothing about payments, and a part of nothing says nothing.
            if (count === null || (part && counts.opened === 0)) return null;
            return (
              <tr key={step} data-step={step}>
                <th
                  scope="row"
                  className={clsx(
                    'border-t border-line-subtle py-2.5 pe-2 text-start font-normal',
                    part ? 'ps-8 text-body-sm text-fg-muted' : 'ps-4',
                  )}
                >
                  {r(`way_${step}`)}
                </th>
                <td className={cell(part, 'px-2')}>{format.number(count)}</td>
                <td className={cell(true, 'ps-2 pe-4')}>{share(format, count, counts.visitors)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
const cell = (quiet: boolean, padding: string) =>
  clsx('border-t border-line-subtle py-2.5 text-end tabular-nums', padding, quiet && 'text-fg-muted');

/** Whole percents, and one digit where a whole one would say 0 or 100 and be wrong. */
function share(format: ReturnType<typeof useI18n>['format'], count: number, all: number): string {
  const part = count / all;
  return format.percent(part, (part > 0 && part < 0.01) || (part > 0.99 && part < 1) ? 1 : 0);
}

function Breakdown({
  report,
  today,
  onOpen,
}: {
  report: AnalyticsViewerFunnel;
  today: string;
  onOpen: (row: Row) => void;
}) {
  const r = useInsightsText();
  const { format } = useI18n();
  const { groupBy } = report;
  // People who opened no title are not a title to open: they are said in a line of their own.
  const noTitle = groupBy === 'SERIES' ? report.rows.find((row) => row.key === null) : undefined;
  const rows = noTitle ? report.rows.filter((row) => row !== noTitle) : report.rows;
  const name = (row: Row): string => {
    switch (groupBy) {
      case 'DAY': {
        const day = format.date(`${row.key}T12:00:00Z`, 'day', 'UTC');
        return row.key === today ? `${day}, ${r('wayToday')}` : day;
      }
      case 'SERIES':
        return row.label || r('untitled');
      case 'SOURCE':
        return sourceName(r, row.key ?? 'unknown');
      case 'CAMPAIGN':
        return row.key ?? r('wayNoCampaign');
    }
  };
  const steps = COLUMNS.filter((step) => report.total[step] !== null);
  const columns: Column<Row>[] = [
    {
      id: 'name',
      header: r(`wayBy_${groupBy}`),
      cell: (row) => <bdi className="wrap-anywhere">{name(row)}</bdi>,
    },
    ...steps.map((step): Column<Row> => ({
      id: step,
      header: r(`wayShort_${step}`),
      align: 'end',
      cell: (row) => (
        <span className="grid">
          <span>{format.number(row[step] ?? 0)}</span>
          {step !== 'visitors' && (
            <span className="text-caption text-fg-subtle">{share(format, row[step] ?? 0, row.visitors)}</span>
          )}
        </span>
      ),
    })),
  ];
  const canOpen = groupBy === 'SOURCE' || groupBy === 'SERIES';
  return (
    <>
      {noTitle && <p className="text-body-md">{r('wayNoSeriesCount', { n: noTitle.visitors })}</p>}
      {rows.length > 0 && (
        <DataTable
          caption={r(`wayBy_${groupBy}`)}
          columns={columns}
          rows={rows}
          rowKey={(row) => row.key ?? ''}
          rowLabel={name}
          onRowOpen={canOpen ? onOpen : undefined}
          empty={{ title: r('wayEmpty'), body: r('wayEmptyBody') }}
          // A phone shows every step at once; a wide table would hide most of them behind a sideways scroll.
          renderCard={(row) => (
            <span className="grid gap-2">
              <span className="flex items-baseline justify-between gap-3">
                <bdi className="min-w-0 text-title-sm wrap-anywhere">{name(row)}</bdi>
                <span className="shrink-0 text-body-sm text-fg-muted">
                  {r('wayShort_visitors')}:{' '}
                  <span className="text-title-sm text-fg tabular-nums">{format.number(row.visitors)}</span>
                </span>
              </span>
              <span className="grid grid-cols-4 gap-x-2 gap-y-3">
                {steps
                  .filter((step) => step !== 'visitors')
                  .map((step) => (
                    <span key={step} className="grid min-w-0 content-end">
                      <span className="text-caption text-fg-subtle">{r(`wayShort_${step}`)} </span>
                      <span className="text-body-md tabular-nums">{format.number(row[step] ?? 0)} </span>
                      <span className="text-caption text-fg-muted tabular-nums">
                        {share(format, row[step] ?? 0, row.visitors)}{' '}
                      </span>
                    </span>
                  ))}
              </span>
            </span>
          )}
        />
      )}
    </>
  );
}

/** `direct` and `unknown` in words; everything else is the label of the link or a host and stays as it is. */
const sourceName = (r: InsightsText, source: string): string =>
  source === 'direct' || source === 'unknown' ? r(`waySource_${source}`) : source;

/** The address holds the id of the title. Its name comes with the report by title. */
function useTitleName(seriesId: string, period: { from: string; to: string; timeZone: string }) {
  const { data } = useQuery({
    queryKey: ['admin', 'viewer-funnel', 'title', seriesId, period],
    queryFn: ({ signal }) =>
      api.analytics.getViewerFunnel({ query: { ...period, groupBy: 'SERIES', seriesId } }, { signal }),
    enabled: seriesId !== '',
  });
  return data?.rows.find((row) => row.key === seriesId)?.label;
}
