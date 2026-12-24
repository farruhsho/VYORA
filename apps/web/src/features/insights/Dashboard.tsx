'use client';

import type { AnalyticsAlert, MetricKey, MetricMeasured } from '@platform/contracts';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight } from 'lucide-react';
import { Badge, type BadgeVariant } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { ErrorState } from '@/components/ui/ErrorState';
import { Skeleton } from '@/components/ui/Skeleton';
import { StatCard } from '@/components/ui/StatCard';
import { useI18n } from '@/i18n/provider';
import { api, insightsKeys } from './api';
import { ReportMeta, type ReportQuery } from './filters';
import { useInsightsText } from './text';
import { changeOf, formatMetric } from './units';

/** The cards of the dashboard by group, in the order the owner reads them. Unknown keys are not shown. */
export const CARD_GROUPS: readonly {
  title: 'groupPeople' | 'groupWatching' | 'groupUnlocks';
  keys: readonly MetricKey[];
}[] = [
  {
    title: 'groupPeople',
    keys: [
      'dau',
      'wau',
      'mau',
      'new_accounts',
      'retention_d1',
      'retention_d7',
      'total_users',
      'plan_subscribers',
      'free_users',
    ],
  },
  {
    title: 'groupWatching',
    keys: [
      'episode_starts',
      'valid_views',
      'unique_viewers',
      'guest_viewers',
      'watch_seconds',
      'average_watch_seconds',
      'completion_rate',
      'suspicious_views',
      'published_films',
      'published_episodes',
    ],
  },
  { title: 'groupUnlocks', keys: ['rewarded_unlocks', 'coin_unlocks'] },
];

/** More of these is bad news. */
const GOOD_WHEN_DOWN: readonly MetricKey[] = ['suspicious_views'];

/**
 * The people and watching part of the dashboard (A01). Money cards belong to the owner's financial dashboard. Every
 * card shows the server's number; a period without records says "No data" instead of zero.
 */
export function Dashboard({ query }: { query: ReportQuery }) {
  const r = useInsightsText();
  const overview = useQuery({
    queryKey: insightsKeys.overview(query),
    queryFn: ({ signal }) => api.analytics.getOverview({ query }, { signal }),
  });
  if (overview.isError) return <ErrorState error={overview.error} onRetry={() => void overview.refetch()} />;
  const measured = overview.data?.measured;
  return (
    <div className="grid gap-6">
      <ReportMeta meta={overview.data?.meta} />
      {CARD_GROUPS.map((group) => {
        const cards: { key: MetricKey; metric: MetricMeasured | undefined }[] = measured
          ? group.keys.flatMap((key) =>
              measured.filter((metric) => metric.key === key).map((metric) => ({ key, metric })),
            )
          : group.keys.slice(0, 4).map((key) => ({ key, metric: undefined }));
        if (measured && cards.length === 0) return null;
        return (
          <section key={group.title} aria-labelledby={`insights-${group.title}`}>
            <h2 id={`insights-${group.title}`} className="mb-3 type-title-md">
              {r(group.title)}
            </h2>
            {group.title === 'groupPeople' && (
              <p className="-mt-2 mb-3 text-caption text-fg-subtle">{r('utcNote')}</p>
            )}
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
              {cards.map(({ key, metric }) => (
                <MetricCard key={key} metric={metric} metricKey={key} />
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}

function MetricCard({ metric, metricKey }: { metric: MetricMeasured | undefined; metricKey: MetricKey }) {
  const r = useInsightsText();
  const { format } = useI18n();
  const label = r.has(`metric_${metricKey}`) ? r(`metric_${metricKey}` as never) : metricKey;
  if (!metric) return <StatCard label={label} value="" loading />;
  const change = changeOf(format, metric.unit, metric.value, metric.previousValue, (value) =>
    r('percentPoints', { value }),
  );
  return (
    <StatCard
      label={label}
      value={metric.value === null ? r('noData') : formatMetric(format, metric.unit, metric.value)}
      {...(change && metric.previousValue !== null
        ? {
            delta: {
              ...change,
              goodWhen: GOOD_WHEN_DOWN.includes(metric.key) ? 'down' : 'up',
              period: r('previous', { value: formatMetric(format, metric.unit, metric.previousValue) }),
            },
          }
        : {})}
    />
  );
}

const SEVERITY: Record<AnalyticsAlert['severity'], BadgeVariant> = {
  P0: 'danger',
  P1: 'danger',
  P2: 'warning',
  P3: 'info',
};

/** Open problems of the areas this person works in. They go away by themselves once the cause is fixed. */
export function useAlerts(enabled = true) {
  return useQuery({
    queryKey: insightsKeys.alerts,
    queryFn: ({ signal }) => api.analytics.listAlerts(undefined, { signal }),
    enabled,
  });
}

/** The problems in a card of their own. The page of the owner puts them together with what waits for his decision. */
export function Alerts() {
  const r = useInsightsText();
  const alerts = useAlerts();
  return (
    <Card title={r('alertsTitle')}>
      {alerts.isPending ? (
        <Skeleton shape="row" />
      ) : alerts.isError ? (
        <ErrorState compact error={alerts.error} onRetry={() => void alerts.refetch()} />
      ) : alerts.data.items.length === 0 ? (
        <p className="text-body-md text-fg-muted">{r('alertsNone')}</p>
      ) : (
        <AlertList items={alerts.data.items} />
      )}
    </Card>
  );
}

export function AlertList({ items }: { items: readonly AnalyticsAlert[] }) {
  const r = useInsightsText();
  const { format } = useI18n();
  return (
    <ul className="grid gap-3">
      {items.map((alert) => {
        const key = `alert_${alert.kind}`;
        return (
          <li key={alert.id} className="flex flex-wrap items-center justify-between gap-3">
            <span className="grid min-w-0 gap-1">
              <span className="flex flex-wrap items-center gap-2">
                <Badge variant={SEVERITY[alert.severity]} label={r(`severity_${alert.severity}`)} />
                <span className="text-label-lg">
                  {r.has(key) ? r(key, { count: alert.count }) : alert.message}
                </span>
              </span>
              <span className="text-caption text-fg-subtle">
                {r('alertSince', { when: format.relative(alert.since) })}
              </span>
            </span>
            <Button
              variant="secondary"
              size="sm"
              label={r('alertOpen')}
              iconEnd={ArrowRight}
              href={alert.path}
            />
          </li>
        );
      })}
    </ul>
  );
}
