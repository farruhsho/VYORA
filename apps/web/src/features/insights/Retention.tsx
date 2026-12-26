'use client';

import { useQuery } from '@tanstack/react-query';
import { Card } from '@/components/ui/Card';
import { ErrorState } from '@/components/ui/ErrorState';
import { Skeleton } from '@/components/ui/Skeleton';
import { useI18n } from '@/i18n/provider';
import { api, insightsKeys } from './api';
import type { ReportQuery } from './filters';
import { useInsightsText } from './text';

/** First-visit cohorts by week and the share that came back. A day that has not come yet says so instead of 0 %. */
export function Retention({ query }: { query: ReportQuery }) {
  const r = useInsightsText();
  const { format } = useI18n();
  const request = { ...query, granularity: 'WEEK' as const };
  const retention = useQuery({
    queryKey: insightsKeys.retention(request),
    queryFn: ({ signal }) => api.analytics.getRetention({ query: request }, { signal }),
  });
  const cohorts = retention.data?.cohorts;
  const days = cohorts?.[0]?.days.map((d) => d.day) ?? [];
  return (
    <Card
      title={r('retentionTitle')}
      meta={<span className="text-body-sm text-fg-muted">{r('retentionBody')}</span>}
    >
      {retention.isError ? (
        <ErrorState compact error={retention.error} onRetry={() => void retention.refetch()} />
      ) : !cohorts ? (
        <Skeleton shape="row" />
      ) : cohorts.length === 0 ? (
        <p className="text-body-md text-fg-muted">{r('retentionEmpty')}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[28rem] text-body-sm">
            <caption className="sr-only">{r('retentionTitle')}</caption>
            <thead>
              <tr className="text-fg-muted">
                <th scope="col" className="py-1 text-start font-normal">
                  {r('retentionCohort')}
                </th>
                <th scope="col" className="py-1 text-end font-normal">
                  {r('retentionSize')}
                </th>
                {days.map((day) => (
                  <th key={day} scope="col" className="py-1 text-end font-normal">
                    {r('retentionDay', { day })}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {cohorts.map((cohort) => (
                <tr key={cohort.start} className="border-t border-line-subtle">
                  <th scope="row" className="py-1 text-start font-normal">
                    {format.date(`${cohort.start}T12:00:00Z`, 'date', 'UTC')}
                  </th>
                  <td className="py-1 text-end tabular-nums">{format.number(cohort.size)}</td>
                  {cohort.days.map((cell) => (
                    <td key={cell.day} className="py-1 text-end tabular-nums">
                      {cell.ratio === null ? (
                        <span className="text-fg-subtle">{r('retentionNotYet')}</span>
                      ) : (
                        format.percent(cell.ratio, 1)
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
