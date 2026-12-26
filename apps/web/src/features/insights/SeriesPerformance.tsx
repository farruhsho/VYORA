'use client';

import type { AnalyticsSeriesRow, ContentType } from '@platform/contracts';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Badge } from '@/components/ui/Badge';
import { Card } from '@/components/ui/Card';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { FormField } from '@/components/ui/FormField';
import { CursorPager } from '@/components/ui/Pagination';
import { Select } from '@/components/ui/Select';
import { useI18n } from '@/i18n/provider';
import { useCursorPages } from '@/lib/utils/useCursorPages';
import { api, insightsKeys } from './api';
import type { ReportQuery } from './filters';
import { useInsightsText } from './text';
import { formatCount, formatSeconds } from './units';

type Sort = 'validViews' | 'starts' | 'watchSeconds' | 'completionRatio' | 'unlocks';
const SORTS: readonly Sort[] = ['validViews', 'starts', 'watchSeconds', 'completionRatio', 'unlocks'];

export const seriesReportHref = (seriesId: string) => `/admin/reports/series/${seriesId}`;

/** Titles with views in the period, most valid views first (BI-003). A creator sees only his own. */
export function SeriesPerformance({ query }: { query: ReportQuery }) {
  const r = useInsightsText();
  const { format } = useI18n();
  const router = useRouter();
  const [sort, setSort] = useState<`${Sort}` | `-${Sort}`>('-validViews');
  const [contentType, setContentType] = useState<ContentType | ''>('');
  const pages = useCursorPages(JSON.stringify({ query, sort, contentType }));
  const request = { ...query, sort, ...(contentType ? { contentType } : {}), cursor: pages.cursor };
  const list = useQuery({
    queryKey: insightsKeys.series(request),
    queryFn: ({ signal }) => api.analytics.listSeriesPerformance({ query: request }, { signal }),
    placeholderData: keepPreviousData,
  });
  const title = (row: AnalyticsSeriesRow) => row.title || r('untitled');
  const ratio = (value: number | null) => (value === null ? '—' : format.percent(value, 1));

  const columns: Column<AnalyticsSeriesRow>[] = [
    {
      id: 'title',
      header: r('colTitle'),
      cell: (row) => (
        <span className="flex flex-wrap items-center gap-2">
          <bdi>{title(row)}</bdi>
          <Badge label={r(`type_${row.contentType}`)} />
        </span>
      ),
    },
    {
      id: 'validViews',
      header: r('colValidViews'),
      align: 'end',
      sortKey: 'validViews',
      cell: (row) => <span className="tabular-nums">{format.number(row.validViews)}</span>,
    },
    {
      id: 'starts',
      header: r('colStarts'),
      align: 'end',
      sortKey: 'starts',
      cell: (row) => <span className="tabular-nums">{format.number(row.starts)}</span>,
    },
    {
      id: 'viewers',
      header: r('colViewers'),
      align: 'end',
      cell: (row) => <span className="tabular-nums">{format.number(row.viewers)}</span>,
    },
    {
      id: 'watch',
      header: r('colWatch'),
      align: 'end',
      sortKey: 'watchSeconds',
      cell: (row) => <span className="tabular-nums">{formatSeconds(format, row.watchSeconds)}</span>,
    },
    {
      id: 'completion',
      header: r('colCompletion'),
      align: 'end',
      sortKey: 'completionRatio',
      cell: (row) => <span className="tabular-nums">{ratio(row.completionRatio)}</span>,
    },
    {
      id: 'unlocks',
      header: r('colUnlocks'),
      align: 'end',
      sortKey: 'unlocks',
      cell: (row) => (
        <span className="tabular-nums">
          {formatCount(format, row.unlocks)}
          <span className="text-fg-subtle">
            {' '}
            ({formatCount(format, row.rewardedUnlocks)} / {formatCount(format, row.coinUnlocks)})
          </span>
        </span>
      ),
    },
    {
      id: 'conversion',
      header: r('colConversion'),
      align: 'end',
      cell: (row) => <span className="tabular-nums">{ratio(row.unlockConversion)}</span>,
    },
  ];

  const card = (row: AnalyticsSeriesRow) => (
    <span className="grid gap-1">
      <span className="flex flex-wrap items-center justify-between gap-2">
        <bdi className="text-label-lg">{title(row)}</bdi>
        <Badge label={r(`type_${row.contentType}`)} />
      </span>
      <span className="text-body-sm tabular-nums">
        {r('colValidViews')}: {format.number(row.validViews)} · {r('colViewers')}:{' '}
        {format.number(row.viewers)}
      </span>
      <span className="text-body-sm text-fg-muted tabular-nums">
        {r('colWatch')}: {formatSeconds(format, row.watchSeconds)} · {r('colCompletion')}:{' '}
        {ratio(row.completionRatio)}
      </span>
      <span className="text-body-sm text-fg-muted tabular-nums">
        {r('colUnlocks')}: {formatCount(format, row.unlocks)} · {r('colConversion')}:{' '}
        {ratio(row.unlockConversion)}
      </span>
    </span>
  );

  return (
    <Card
      title={r('seriesTitle')}
      meta={<span className="text-body-sm text-fg-muted">{r('seriesBody')}</span>}
    >
      <div className="mb-4 grid gap-3 sm:grid-cols-2">
        <FormField label={r('contentType')}>
          <Select
            value={contentType}
            onChange={(value) => setContentType(value as ContentType | '')}
            options={[
              { value: '', label: r('anyContentType') },
              { value: 'SERIES', label: r('type_SERIES') },
              { value: 'FILM', label: r('type_FILM') },
            ]}
          />
        </FormField>
      </div>
      <DataTable
        caption={r('seriesTitle')}
        columns={columns}
        rows={list.data?.items}
        rowKey={(row) => row.seriesId}
        rowLabel={title}
        sort={sort}
        onSortChange={(next) => {
          const field = next.replace(/^-/, '') as Sort;
          if (SORTS.includes(field)) setSort(next as typeof sort);
        }}
        onRowOpen={(row) => router.push(seriesReportHref(row.seriesId))}
        renderCard={card}
        loading={list.isFetching}
        error={list.isError ? list.error : undefined}
        onRetry={() => void list.refetch()}
        empty={{ title: r('noData'), body: r('seriesEmpty'), variant: 'first-use' }}
        footer={
          <CursorPager
            page={pages.page}
            hasPrevious={pages.hasPrevious}
            hasNext={Boolean(list.data?.nextCursor)}
            loading={list.isFetching}
            onPrevious={pages.previous}
            onNext={() => pages.next(list.data?.nextCursor)}
          />
        }
      />
      <p className="mt-3 text-caption text-fg-subtle">{r('revenueNotShown')}</p>
    </Card>
  );
}
