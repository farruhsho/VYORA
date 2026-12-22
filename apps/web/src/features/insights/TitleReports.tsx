'use client';

import type { AnalyticsSeriesReport, AnalyticsViewsByAccess } from '@platform/contracts';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { PageHeader } from '@/components/shell/StaffShell';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { Skeleton } from '@/components/ui/Skeleton';
import { StatCard } from '@/components/ui/StatCard';
import { useI18n } from '@/i18n/provider';
import { ApiError } from '@/lib/api/errors';
import { api, insightsKeys } from './api';
import { ReportFilters, ReportMeta, useReportQuery } from './filters';
import { platformLabel, useInsightsText } from './text';
import { formatCount, formatSeconds } from './units';

const ACCESS: readonly (keyof AnalyticsViewsByAccess)[] = ['free', 'rewardedAd', 'coins', 'plan', 'granted'];

const isNotFound = (error: unknown) =>
  error instanceof ApiError && (error.status === 404 || error.is('NOT_FOUND'));

function Back() {
  const r = useInsightsText();
  return (
    <Button
      variant="ghost"
      size="sm"
      iconStart={ArrowLeft}
      label={r('backToReports')}
      href="/admin/reports"
    />
  );
}

function NotFound() {
  const r = useInsightsText();
  return (
    <EmptyState
      variant="no-results"
      title={r('notFoundTitle')}
      body={r('notFoundBody')}
      action={{ label: r('backToReports'), href: '/admin/reports', variant: 'secondary' }}
    />
  );
}

/** Starts, watch time and unlocks of each day, under column headers. */
function DailyTable({ rows, withYear }: { rows: AnalyticsSeriesReport['daily']; withYear: boolean }) {
  const r = useInsightsText();
  const { format } = useI18n();
  return (
    <Card title={r('daily')}>
      {rows.length === 0 ? (
        <p className="text-body-md text-fg-muted">{r('noRows')}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-body-sm">
            <caption className="sr-only">{r('daily')}</caption>
            <thead>
              <tr className="text-fg-muted">
                <th scope="col" className="py-1 text-start font-normal">
                  {r('dailyDate')}
                </th>
                <th scope="col" className="py-1 ps-3 text-end font-normal">
                  {r('colStarts')}
                </th>
                <th scope="col" className="py-1 ps-3 text-end font-normal">
                  {r('colWatch')}
                </th>
                <th scope="col" className="py-1 ps-3 text-end font-normal">
                  {r('colUnlocks')}
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.date} className="border-t border-line-subtle">
                  <th scope="row" className="py-1 text-start font-normal whitespace-nowrap">
                    {format.date(`${row.date}T12:00:00Z`, withYear ? 'date' : 'day', 'UTC')}
                  </th>
                  <td className="py-1 ps-3 text-end tabular-nums">{format.number(row.starts)}</td>
                  <td className="py-1 ps-3 text-end tabular-nums">
                    {formatSeconds(format, row.watchSeconds)}
                  </td>
                  <td className="py-1 ps-3 text-end tabular-nums">{formatCount(format, row.unlocks)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

function Rows({ title, rows }: { title: string; rows: readonly [string, string][] }) {
  const r = useInsightsText();
  return (
    <Card title={title}>
      {rows.length === 0 ? (
        <p className="text-body-md text-fg-muted">{r('noRows')}</p>
      ) : (
        <dl className="grid gap-1 text-body-sm">
          {rows.map(([label, value]) => (
            <div
              key={label}
              className="flex justify-between gap-3 border-t border-line-subtle py-1 first:border-t-0"
            >
              <dt className="[overflow-wrap:anywhere]">{label}</dt>
              <dd className="text-end tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
      )}
    </Card>
  );
}

/** One title by day, episode, country, platform and audio language (A05, A30). */
export function SeriesReportScreen({ seriesId }: { seriesId: string }) {
  const r = useInsightsText();
  const { format } = useI18n();
  const filters = useReportQuery();
  const { query } = filters;
  const report = useQuery({
    queryKey: insightsKeys.seriesReport(seriesId, query),
    queryFn: ({ signal }) => api.analytics.getSeriesReport({ params: { seriesId }, query }, { signal }),
  });
  if (report.isError && isNotFound(report.error)) return <NotFound />;
  const data = report.data;
  const ratio = (value: number | null) => (value === null ? '—' : format.percent(value, 1));
  return (
    <>
      <Back />
      <PageHeader title={data?.series.title || r('seriesTitle')} body={r('seriesReportBody')} />
      <ReportFilters filters={filters} />
      {report.isError ? (
        <ErrorState error={report.error} onRetry={() => void report.refetch()} />
      ) : !data ? (
        <Skeleton shape="stat" />
      ) : (
        <div className="grid gap-6">
          <ReportMeta meta={data.meta} />
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <StatCard label={r('colValidViews')} value={format.number(data.series.validViews)} />
            <StatCard label={r('colViewers')} value={format.number(data.series.viewers)} />
            <StatCard label={r('colWatch')} value={formatSeconds(format, data.series.watchSeconds)} />
            <StatCard label={r('colCompletion')} value={ratio(data.series.completionRatio)} />
            <StatCard label={r('colStarts')} value={format.number(data.series.starts)} />
            <StatCard label={r('colUnlocks')} value={formatCount(format, data.series.unlocks)} />
            <StatCard label={r('colConversion')} value={ratio(data.series.unlockConversion)} />
            <StatCard
              label={r('metric_suspicious_views')}
              value={format.number(data.series.suspiciousViews)}
            />
          </div>
          <Rows
            title={r('viewsByAccess')}
            rows={ACCESS.map((key) => [r(`access_${key}`), format.number(data.series.viewsByAccess[key])])}
          />
          <Card title={r('episodes')}>
            {data.episodes.length === 0 ? (
              <p className="text-body-md text-fg-muted">{r('noRows')}</p>
            ) : (
              <ul className="grid gap-2">
                {data.episodes.map((row) => (
                  <li
                    key={row.episode.id}
                    className="border-t border-line-subtle pt-2 first:border-t-0 first:pt-0"
                  >
                    <Link
                      href={`/admin/reports/episodes/${row.episode.id}`}
                      className="grid gap-1 rounded-control focus-visible:outline-2"
                    >
                      <span className="text-label-lg">
                        {r('episodeLabel', {
                          season: row.episode.seasonNumber,
                          episode: row.episode.episodeNumber,
                        })}
                        {row.episode.title && (
                          <>
                            {' '}
                            · <bdi>{row.episode.title}</bdi>
                          </>
                        )}
                      </span>
                      <span className="text-body-sm text-fg-muted tabular-nums">
                        {r('colValidViews')}: {format.number(row.validViews)} · {r('colCompletion')}:{' '}
                        {ratio(row.completionRatio)} · {r('colUnlocks')}: {formatCount(format, row.unlocks)}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <DailyTable rows={data.daily} withYear={data.meta.from.slice(0, 4) !== data.meta.to.slice(0, 4)} />
          {data.series.unlocks === null && (
            <p className="text-caption text-fg-subtle">{r('unlocksFiltered')}</p>
          )}
          <div className="grid gap-6 md:grid-cols-3">
            <Rows
              title={r('countries')}
              rows={data.countries.map((row) => [row.countryCode, format.number(row.validViews)])}
            />
            <Rows
              title={r('platforms')}
              rows={data.platforms.map((row) => [
                platformLabel(r, row.platform),
                format.number(row.validViews),
              ])}
            />
            <Rows
              title={r('languages')}
              rows={data.languages.map((row) => [
                row.languageCode,
                `${r('colStarts')}: ${format.number(row.starts)} · ${r('colCompletion')}: ${ratio(row.completionRatio)}`,
              ])}
            />
          </div>
          <p className="text-caption text-fg-subtle">{r('revenueNotShown')}</p>
        </div>
      )}
    </>
  );
}

/** One episode and where its viewers stop watching. */
export function EpisodeReportScreen({ episodeId }: { episodeId: string }) {
  const r = useInsightsText();
  const { format } = useI18n();
  const filters = useReportQuery();
  const { query } = filters;
  const report = useQuery({
    queryKey: insightsKeys.episodeReport(episodeId, query),
    queryFn: ({ signal }) => api.analytics.getEpisodeReport({ params: { episodeId }, query }, { signal }),
  });
  if (report.isError && isNotFound(report.error)) return <NotFound />;
  const data = report.data;
  const ratio = (value: number | null) => (value === null ? '—' : format.percent(value, 1));
  const title = data
    ? `${data.episode.seriesTitle || r('untitled')} · ${r('episodeLabel', {
        season: data.episode.seasonNumber,
        episode: data.episode.episodeNumber,
      })}`
    : r('episodes');
  return (
    <>
      <Back />
      <PageHeader title={title} body={r('episodeReportBody')} />
      <ReportFilters filters={filters} />
      {report.isError ? (
        <ErrorState error={report.error} onRetry={() => void report.refetch()} />
      ) : !data ? (
        <Skeleton shape="stat" />
      ) : (
        <div className="grid gap-6">
          <ReportMeta meta={data.meta} />
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <StatCard label={r('colValidViews')} value={format.number(data.validViews)} />
            <StatCard label={r('colViewers')} value={format.number(data.viewers)} />
            <StatCard label={r('colCompletion')} value={ratio(data.completionRatio)} />
            <StatCard label={r('colUnlocks')} value={formatCount(format, data.unlocks)} />
          </div>
          <Card
            title={r('dropOffTitle')}
            meta={<span className="text-body-sm text-fg-muted">{r('dropOffBody')}</span>}
          >
            {data.dropOff.length === 0 ? (
              <p className="text-body-md text-fg-muted">{r('noRows')}</p>
            ) : (
              <div className="grid gap-3">
                <p className="text-label-lg">
                  {data.dropOffPercent === null
                    ? r('dropOffTooFew')
                    : r('dropOffAt', { percent: format.percent(data.dropOffPercent / 100) })}
                </p>
                <ol className="grid gap-1">
                  {data.dropOff.map((step) => (
                    <li
                      key={step.atPercent}
                      className="grid grid-cols-[4rem_1fr_4rem] items-center gap-2 text-body-sm"
                    >
                      <span className="tabular-nums text-fg-muted">
                        {format.percent(step.atPercent / 100)}
                      </span>
                      <span className="h-2 overflow-hidden rounded-badge bg-surface-2" aria-hidden>
                        <span
                          className={
                            step.atPercent === data.dropOffPercent
                              ? 'block h-full bg-warning'
                              : 'block h-full bg-accent'
                          }
                          style={{ width: `${Math.round(step.ratio * 100)}%` }}
                        />
                      </span>
                      <span className="text-end tabular-nums">
                        <span className="sr-only">
                          {r('reached', { at: format.percent(step.atPercent / 100) })}:{' '}
                        </span>
                        {format.percent(step.ratio)}
                        {step.atPercent === data.dropOffPercent && ' ▼'}
                      </span>
                    </li>
                  ))}
                </ol>
              </div>
            )}
          </Card>
        </div>
      )}
    </>
  );
}
