'use client';

import type { AnalyticsMeta, AnalyticsRewardedUnlockReport, PermissionName } from '@platform/contracts';
import { ApiError } from '@platform/contracts/dist/client';
import { hasPermission } from '@platform/contracts/dist/permissions';
import { useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { Banner } from '@/components/ui/Banner';
import { Card } from '@/components/ui/Card';
import { ErrorState } from '@/components/ui/ErrorState';
import { Skeleton } from '@/components/ui/Skeleton';
import { StatCard } from '@/components/ui/StatCard';
import { useReauth } from '@/features/account/useReauth';
import { useI18n } from '@/i18n/provider';
import { useSession } from '@/lib/session/provider';
import { api, insightsKeys } from './api';
import { ReportMeta, type ReportQuery } from './filters';
import { codeLabel, failureLabel, platformLabel, useInsightsText } from './text';

export const REWARDED_PERMISSIONS: readonly PermissionName[] = [
  'platform.ads.edit',
  'economy.reward_limit.edit',
  'finance.operations.read',
];
export const ADS_PERMISSIONS: readonly PermissionName[] = ['platform.ads.edit', 'finance.operations.read'];
export const PLANS_PERMISSIONS: readonly PermissionName[] = [
  'economy.config.read',
  'economy.config.edit',
  'finance.operations.read',
];

/** Rewarded unlocks, ads and plans, each for whoever may read it. */
export function Monetization({ query }: { query: ReportQuery }) {
  const { me } = useSession();
  const held = me?.permissions ?? [];
  return (
    <div className="grid gap-6">
      {hasPermission(held, REWARDED_PERMISSIONS) && <RewardedUnlocks query={query} />}
      {hasPermission(held, ADS_PERMISSIONS) && <Ads query={query} />}
      {hasPermission(held, PLANS_PERMISSIONS) && <Plans query={query} />}
    </div>
  );
}

/**
 * Asks the owner for the password when a report hides its money until then (meta.money). The report itself says
 * whether money is still hidden: asked again after the password, it shows it.
 */
function useMoneyPrompt<T extends { meta: AnalyticsMeta }>(
  queryKey: QueryKey,
  reload: () => Promise<T>,
  routeId: string,
): ReactNode {
  const r = useInsightsText();
  const client = useQueryClient();
  const { confirmed, dialog } = useReauth();
  const ask = () =>
    void confirmed(async () => {
      const fresh = await reload();
      if (fresh.meta.money === 'REAUTH_REQUIRED') {
        throw new ApiError({ code: 'REAUTH_REQUIRED', message: '', status: 401, routeId });
      }
      client.setQueryData(queryKey, fresh);
      await client.invalidateQueries({ queryKey: insightsKeys.all });
    }).catch(() => undefined);
  return (
    <>
      <Banner
        variant="info"
        body={r('incomeReauth')}
        action={{ label: r('incomeConfirm'), onClick: ask }}
        live={false}
      />
      {dialog}
    </>
  );
}

function Figures({ items }: { items: readonly [string, string][] }) {
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
      {items.map(([label, value]) => (
        <StatCard key={label} label={label} value={value} />
      ))}
    </div>
  );
}

function RewardedUnlocks({ query }: { query: ReportQuery }) {
  const r = useInsightsText();
  const { format } = useI18n();
  const report = useQuery({
    queryKey: insightsKeys.rewarded(query),
    queryFn: ({ signal }) => api.analytics.getRewardedUnlockReport({ query }, { signal }),
  });
  if (report.isError) return <ErrorState error={report.error} onRetry={() => void report.refetch()} />;
  const data = report.data;
  const average = (value: number | null) =>
    value === null ? '—' : format.number(value, { maximumFractionDigits: 1 });
  return (
    <Card
      title={r('rewardedTitle')}
      meta={<span className="text-body-sm text-fg-muted">{r('rewardedBody')}</span>}
    >
      {!data ? (
        <Skeleton shape="stat" />
      ) : (
        <div className="grid gap-5">
          <ReportMeta meta={data.meta} />
          {data.requests === 0 && <p className="text-body-md text-fg-muted">{r('rewardedEmpty')}</p>}
          <section aria-label={r('threeFigures')} className="grid gap-2">
            <h3 className="type-title-sm">{r('threeFigures')}</h3>
            <p className="text-body-sm text-fg-muted">{r('threeFiguresBody')}</p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <StatCard label={r('rewardedImpressions')} value={format.number(data.impressions)} />
              <StatCard label={r('rewardedVerified')} value={format.number(data.verified)} />
              <Income report={data} query={query} />
            </div>
          </section>
          <Figures
            items={[
              [r('rewardedRequests'), format.number(data.requests)],
              [r('rewardedUnlocked'), format.number(data.unlocked)],
              [r('rewardedUsers'), format.number(data.users)],
              [r('rewardedReachedLimit'), format.number(data.reachedDailyLimit)],
              [r('rewardedSuspicious'), format.number(data.suspicious)],
              [r('rewardedReversed'), format.number(data.reversed)],
              [r('rewardedPerUser'), average(data.averagePerUser)],
              [r('rewardedPerDay'), average(data.averagePerDay)],
            ]}
          />
          {data.failures.length > 0 && (
            <List
              title={r('rewardedFailures')}
              rows={data.failures.map((row) => [failureLabel(r, row.code), format.number(row.count)])}
            />
          )}
          {data.titles.length > 0 && (
            <List
              title={r('rewardedTitles')}
              rows={data.titles.map((row) => [row.title || r('untitled'), format.number(row.unlocked)])}
            />
          )}
        </div>
      )}
    </Card>
  );
}

/** The income of rewarded ads: confirmed and estimated apart, and only for the owner after a fresh password. */
function Income({ report, query }: { report: AnalyticsRewardedUnlockReport; query: ReportQuery }) {
  const r = useInsightsText();
  const { format } = useI18n();
  const prompt = useMoneyPrompt(
    insightsKeys.rewarded(query),
    () => api.analytics.getRewardedUnlockReport({ query }),
    'analytics.getRewardedUnlockReport',
  );
  const label = r('incomeConfirmed');
  if (report.meta.money === 'NOT_PERMITTED')
    return <StatCard label={label} value={r('incomeNotPermitted')} />;
  if (report.meta.money === 'REAUTH_REQUIRED') return prompt;
  const revenue = report.revenue;
  const note =
    revenue?.status === 'AWAITING_CONFIGURATION'
      ? r('incomeAwaiting')
      : revenue?.status === 'NO_DATA'
        ? r('incomeNoData')
        : revenue?.status === 'PARTIAL'
          ? r('incomePartial')
          : null;
  return (
    <div className="grid gap-1">
      <StatCard
        label={label}
        value={
          revenue?.confirmedMicrosUsd == null ? r('noData') : format.usdMicros(revenue.confirmedMicrosUsd)
        }
      />
      {revenue?.estimated && (
        <p className="text-body-sm text-fg-muted">
          {r('incomeEstimated')}: {format.usdMicros(revenue.estimated.amountMicrosUsd)}
        </p>
      )}
      {note && <p className="text-caption text-fg-subtle">{note}</p>}
    </div>
  );
}

function List({ title, rows }: { title: string; rows: readonly [string, string][] }) {
  return (
    <section className="grid gap-2">
      {title && <h3 className="type-title-sm">{title}</h3>}
      <dl className="grid gap-1 text-body-sm">
        {rows.map(([label, value]) => (
          <div key={label} className="flex justify-between gap-3 border-t border-line-subtle py-1">
            <dt className="[overflow-wrap:anywhere]">{label}</dt>
            <dd className="tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function Ads({ query }: { query: ReportQuery }) {
  const r = useInsightsText();
  const { format } = useI18n();
  const report = useQuery({
    queryKey: insightsKeys.ads(query),
    queryFn: ({ signal }) => api.analytics.getAdsReport({ query }, { signal }),
  });
  const prompt = useMoneyPrompt(
    insightsKeys.ads(query),
    () => api.analytics.getAdsReport({ query }),
    'analytics.getAdsReport',
  );
  if (report.isError) return <ErrorState error={report.error} onRetry={() => void report.refetch()} />;
  const data = report.data;
  const earnings = data?.earnings ?? null;
  const status = earnings?.status;
  return (
    <Card title={r('adsTitle')}>
      {!data ? (
        <Skeleton shape="stat" />
      ) : (
        <div className="grid gap-5">
          <Figures
            items={[
              [r('adsRequests'), format.number(data.measured.requests)],
              [r('adsImpressions'), format.number(data.measured.impressions)],
              [
                r('adsFill'),
                data.measured.fillRatio === null ? '—' : format.percent(data.measured.fillRatio, 1),
              ],
              [r('adsCompletions'), format.number(data.measured.completions)],
              [r('adsVerified'), format.number(data.measured.verifiedRewards)],
              [r('adsCredited'), format.number(data.measured.creditedRewards)],
            ]}
          />
          {data.measured.rejections.length > 0 && (
            <List
              title={r('adsRejections')}
              rows={data.measured.rejections.map((row) => [
                failureLabel(r, row.reason),
                format.number(row.count),
              ])}
            />
          )}
          <section className="grid gap-2">
            <h3 className="type-title-sm">{r('adsNetworks')}</h3>
            {/* What the networks earned is the owner's money, behind a fresh password like the card above. */}
            {data.meta.money === 'NOT_PERMITTED' ? (
              <p className="text-body-md text-fg-muted">{r('incomeNotPermitted')}</p>
            ) : data.meta.money === 'REAUTH_REQUIRED' ? (
              prompt
            ) : !earnings || earnings.networks.length === 0 ? (
              <p className="text-body-md text-fg-muted">
                {status === 'AWAITING_CONFIGURATION' ? r('incomeAwaiting') : r('incomeNoData')}
              </p>
            ) : (
              <List
                title=""
                rows={earnings.networks.map((row) => [
                  `${codeLabel(r, 'network_', row.network)} · ${platformLabel(r, row.platform)}`,
                  [
                    row.confirmedMicrosUsd === null
                      ? null
                      : `${r('incomeConfirmed')}: ${format.usdMicros(row.confirmedMicrosUsd)}`,
                    row.estimate
                      ? `${r('incomeEstimated')}: ${format.usdMicros(row.estimate.amountMicrosUsd)}`
                      : null,
                  ]
                    .filter(Boolean)
                    .join(' · '),
                ])}
              />
            )}
            {status === 'PARTIAL' && <p className="text-caption text-fg-subtle">{r('incomePartial')}</p>}
          </section>
        </div>
      )}
    </Card>
  );
}

function Plans({ query }: { query: ReportQuery }) {
  const r = useInsightsText();
  const { format } = useI18n();
  const report = useQuery({
    queryKey: insightsKeys.plans(query),
    queryFn: ({ signal }) => api.analytics.getSubscriptionsReport({ query }, { signal }),
  });
  if (report.isError) return <ErrorState error={report.error} onRetry={() => void report.refetch()} />;
  const data = report.data;
  return (
    <Card title={r('plansTitle')}>
      {!data ? (
        <Skeleton shape="stat" />
      ) : (
        <div className="grid gap-5">
          <Figures
            items={[
              [r('plansStarted'), format.number(data.started)],
              [r('plansTrials'), format.number(data.trialsStarted)],
              [r('plansConverted'), format.number(data.trialsConverted)],
              [r('plansEnded'), format.number(data.ended)],
              [r('plansChurn'), data.churnRatio === null ? '—' : format.percent(data.churnRatio, 1)],
              [r('plansRecovered'), format.number(data.recovered)],
            ]}
          />
          {data.states.length > 0 && (
            <List
              title={r('plansStates')}
              rows={data.states.map((row) => [
                r.has(`state_${row.state}`) ? r(`state_${row.state}` as never) : row.state,
                format.number(row.count),
              ])}
            />
          )}
          <p className="text-caption text-fg-subtle">{r('plansMrrNotShown')}</p>
        </div>
      )}
    </Card>
  );
}
