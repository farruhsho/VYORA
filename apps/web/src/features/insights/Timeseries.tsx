'use client';

import type { AnalyticsGranularity, AnalyticsTimeseries, MetricKey } from '@platform/contracts';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { ErrorState } from '@/components/ui/ErrorState';
import { FormField } from '@/components/ui/FormField';
import { Select } from '@/components/ui/Select';
import { Skeleton } from '@/components/ui/Skeleton';
import { useI18n } from '@/i18n/provider';
import { api, insightsKeys } from './api';
import type { ReportQuery } from './filters';
import { useInsightsText } from './text';
import { formatMetric } from './units';

/** Metrics that the server keeps per day (DAILY_METRICS of the backend). */
export const CHART_METRICS = [
  'dau',
  'new_accounts',
  'episode_starts',
  'valid_views',
  'unique_viewers',
  'guest_viewers',
  'watch_seconds',
  'average_watch_seconds',
  'completion_rate',
  'suspicious_views',
  'rewarded_unlocks',
  'coin_unlocks',
] as const satisfies readonly MetricKey[];

type Line = AnalyticsTimeseries['measured'][number];

/** One metric over time: bars with their values, and the same numbers as a table, so no colour is needed to read it. */
export function Timeseries({ query }: { query: ReportQuery }) {
  const r = useInsightsText();
  const [metric, setMetric] = useState<MetricKey>('dau');
  const [granularity, setGranularity] = useState<AnalyticsGranularity>('DAY');
  const [asTable, setAsTable] = useState(false);
  const request = { ...query, metrics: [metric], granularity };
  const series = useQuery({
    queryKey: insightsKeys.timeseries(request),
    queryFn: ({ signal }) => api.analytics.getTimeseries({ query: request }, { signal }),
    placeholderData: keepPreviousData,
  });
  const line = series.data?.measured.find((item) => item.key === metric);
  return (
    <Card
      title={r('chartTitle')}
      actions={
        <Button
          variant="ghost"
          size="sm"
          label={asTable ? r('chartShowChart') : r('chartShowTable')}
          onClick={() => setAsTable((on) => !on)}
        />
      }
    >
      <div className="mb-4 grid gap-3 sm:grid-cols-2">
        <FormField label={r('chartMetric')}>
          <Select
            value={metric}
            onChange={(value) => setMetric(value as MetricKey)}
            options={CHART_METRICS.map((key) => ({ value: key, label: r(`metric_${key}`) }))}
          />
        </FormField>
        <FormField label={r('chartGranularity')}>
          <Select
            value={granularity}
            onChange={(value) => setGranularity(value as AnalyticsGranularity)}
            options={(['DAY', 'WEEK', 'MONTH'] as const).map((value) => ({
              value,
              label: r(`granularity_${value}`),
            }))}
          />
        </FormField>
      </div>
      {series.isError ? (
        <ErrorState compact error={series.error} onRetry={() => void series.refetch()} />
      ) : !line ? (
        <Skeleton shape="cover" />
      ) : asTable ? (
        <SeriesTable line={line} label={r(`metric_${metric}` as never)} />
      ) : (
        <BarChart line={line} label={r(`metric_${metric}` as never)} />
      )}
    </Card>
  );
}

function BarChart({ line, label }: { line: Line; label: string }) {
  const r = useInsightsText();
  const { format } = useI18n();
  const pattern = useId().replace(/:/g, '');
  const values = line.points.map((point) => point.value ?? 0);
  const max = Math.max(...values, 0);
  const top = line.points.reduce<Line['points'][number] | null>(
    (best, point) => (point.value !== null && (!best || point.value > (best.value ?? 0)) ? point : best),
    null,
  );
  const width = 100 / Math.max(1, line.points.length);
  const summary = top
    ? r('chartSummary', {
        metric: label,
        max: formatMetric(format, line.unit, top.value ?? 0),
        date: format.date(`${top.date}T12:00:00Z`, 'date', 'UTC'),
      })
    : `${label}: ${r('noData')}`;
  return (
    <figure className="grid gap-2">
      <svg
        role="img"
        aria-label={summary}
        viewBox="0 0 100 50"
        preserveAspectRatio="none"
        className="h-48 w-full text-accent"
      >
        <defs>
          <pattern
            id={pattern}
            width="2"
            height="2"
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(45)"
          >
            <rect width="1" height="2" fill="currentColor" />
          </pattern>
        </defs>
        {line.points.map((point, index) => {
          const height = point.value === null || max === 0 ? 0 : (point.value / max) * 46;
          const x = index * width + width * 0.15;
          return point.value === null ? (
            <rect key={point.date} x={x} y={49} width={width * 0.7} height={1} className="fill-fg-subtle" />
          ) : (
            <rect
              key={point.date}
              x={x}
              y={50 - height}
              width={width * 0.7}
              height={Math.max(height, 0.5)}
              fill={point.isPartial ? `url(#${pattern})` : 'currentColor'}
              stroke={point.isPartial ? 'currentColor' : undefined}
              strokeWidth={point.isPartial ? 0.3 : undefined}
              vectorEffect="non-scaling-stroke"
            />
          );
        })}
      </svg>
      <figcaption className="flex flex-wrap justify-between gap-2 text-caption text-fg-subtle">
        <span>{line.points[0] && format.date(`${line.points[0].date}T12:00:00Z`, 'date', 'UTC')}</span>
        <span>{summary}</span>
        <span>
          {line.points.at(-1) && format.date(`${line.points.at(-1)!.date}T12:00:00Z`, 'date', 'UTC')}
        </span>
      </figcaption>
      {line.points.some((point) => point.isPartial) && (
        <p className="text-caption text-fg-subtle">{r('chartPartialNote')}</p>
      )}
    </figure>
  );
}

function SeriesTable({ line, label }: { line: Line; label: string }) {
  const r = useInsightsText();
  const { format } = useI18n();
  return (
    <div className="max-h-96 overflow-auto">
      <table className="w-full text-body-sm">
        <caption className="sr-only">{label}</caption>
        <thead>
          <tr className="text-start text-fg-muted">
            <th scope="col" className="py-1 text-start font-normal">
              {r('chartDate')}
            </th>
            <th scope="col" className="py-1 text-end font-normal">
              {r('chartValue')}
            </th>
          </tr>
        </thead>
        <tbody>
          {line.points.map((point) => (
            <tr key={point.date} className="border-t border-line-subtle">
              <th scope="row" className="py-1 text-start font-normal">
                {format.date(`${point.date}T12:00:00Z`, 'date', 'UTC')}
                {point.isPartial && <span className="text-fg-subtle"> · {r('chartPartial')}</span>}
              </th>
              <td className="py-1 text-end tabular-nums">
                {point.value === null ? r('chartNoData') : formatMetric(format, line.unit, point.value)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
