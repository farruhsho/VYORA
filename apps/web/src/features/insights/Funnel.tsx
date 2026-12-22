'use client';

import { useQuery } from '@tanstack/react-query';
import { Card } from '@/components/ui/Card';
import { ErrorState } from '@/components/ui/ErrorState';
import { Skeleton } from '@/components/ui/Skeleton';
import { useI18n } from '@/i18n/provider';
import { api, insightsKeys } from './api';
import type { ReportQuery } from './filters';
import { useInsightsText } from './text';

/** Steps of a funnel as bars with their numbers written out: the width only repeats what the text says. */
export function Funnel({ funnelKey, query }: { funnelKey: 'UNLOCK' | 'GUEST_SIGN_UP'; query: ReportQuery }) {
  const r = useInsightsText();
  const { format } = useI18n();
  const funnel = useQuery({
    queryKey: insightsKeys.funnel(funnelKey, query),
    queryFn: ({ signal }) => api.analytics.getFunnel({ params: { funnelKey }, query }, { signal }),
  });
  const steps = funnel.data?.steps;
  const first = steps?.[0]?.actors ?? 0;
  return (
    <Card title={funnelKey === 'UNLOCK' ? r('funnelTitle') : r('funnelGuestTitle')}>
      {funnel.isError ? (
        <ErrorState compact error={funnel.error} onRetry={() => void funnel.refetch()} />
      ) : !steps ? (
        <Skeleton shape="row" />
      ) : first === 0 ? (
        <p className="text-body-md text-fg-muted">{r('funnelEmpty')}</p>
      ) : (
        <ol className="grid gap-3">
          {steps.map((step, index) => {
            const label = r.has(`funnel_${step.key}`) ? r(`funnel_${step.key}` as never) : step.label;
            const parts = step.parts
              .filter((part) => part.actors > 0)
              .map(
                (part) =>
                  `${format.number(part.actors)} ${r.has(`part_${part.key}`) ? r(`part_${part.key}` as never) : part.key}`,
              );
            return (
              <li key={step.key} className="grid gap-1">
                <span className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="text-label-lg">
                    {index + 1}. {label}
                  </span>
                  <span className="tabular-nums">
                    {format.number(step.actors)}
                    {index > 0 && step.ratio !== null && (
                      <span className="text-fg-muted">
                        {' '}
                        · {r('funnelOfFirst', { share: format.percent(step.ratio, 1) })}
                      </span>
                    )}
                  </span>
                </span>
                <span className="h-2 overflow-hidden rounded-badge bg-surface-2" aria-hidden>
                  <span
                    className="block h-full bg-accent"
                    style={{ width: `${Math.max(2, (step.actors / first) * 100)}%` }}
                  />
                </span>
                {parts.length > 0 && <span className="text-caption text-fg-subtle">{parts.join(' · ')}</span>}
              </li>
            );
          })}
        </ol>
      )}
    </Card>
  );
}
