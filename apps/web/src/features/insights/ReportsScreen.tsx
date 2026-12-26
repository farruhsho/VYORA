'use client';

import { hasPermission } from '@platform/contracts/dist/permissions';
import { useState } from 'react';
import { PageHeader } from '@/components/shell/StaffShell';
import { Tabs } from '@/components/ui/Tabs';
import { useSession } from '@/lib/session/provider';
import { Alerts, Dashboard } from './Dashboard';
import { ReportFilters, useReportQuery } from './filters';
import { Funnel } from './Funnel';
import { ADS_PERMISSIONS, Monetization, PLANS_PERMISSIONS, REWARDED_PERMISSIONS } from './Monetization';
import { Retention } from './Retention';
import { SeriesPerformance } from './SeriesPerformance';
import { useInsightsText } from './text';
import { Timeseries } from './Timeseries';

type Tab = 'overview' | 'content' | 'monetization';

/** A30 and the non-money part of A01: one period for every report on the page. */
export function ReportsScreen() {
  const r = useInsightsText();
  const { me } = useSession();
  const held = me?.permissions ?? [];
  const filters = useReportQuery();
  const { query } = filters;
  const tabs: { id: Tab; label: string }[] = [
    ...(hasPermission(held, 'analytics.platform.read')
      ? [{ id: 'overview' as const, label: r('tabOverview') }]
      : []),
    ...(hasPermission(held, 'analytics.content.read')
      ? [{ id: 'content' as const, label: r('tabContent') }]
      : []),
    ...(hasPermission(held, [...REWARDED_PERMISSIONS, ...ADS_PERMISSIONS, ...PLANS_PERMISSIONS])
      ? [{ id: 'monetization' as const, label: r('tabMonetization') }]
      : []),
  ];
  const [chosen, setChosen] = useState<Tab | null>(null);
  const tab = tabs.find((item) => item.id === chosen)?.id ?? tabs[0]?.id;
  const funnelGuests = hasPermission(held, 'users.read') || hasPermission(held, 'analytics.platform.read');
  return (
    <>
      <PageHeader title={r('title')} body={r('body')} />
      <ReportFilters filters={filters} />
      {tab === undefined ? (
        <p className="text-body-md text-fg-muted">{r('notPermitted')}</p>
      ) : (
        <Tabs
          items={tabs}
          value={tab}
          onChange={(id) => setChosen(id as Tab)}
          label={r('title')}
          variant="underline"
        >
          <div className="mt-6 grid grid-cols-1 gap-6">
            {tab === 'overview' && (
              <>
                <Alerts />
                <Dashboard query={query} />
                <Timeseries query={query} />
                <div className="grid gap-6 lg:grid-cols-2">
                  <Funnel funnelKey="UNLOCK" query={query} />
                  {funnelGuests && <Funnel funnelKey="GUEST_SIGN_UP" query={query} />}
                </div>
                <Retention query={query} />
              </>
            )}
            {tab === 'content' && <SeriesPerformance query={query} />}
            {tab === 'monetization' && <Monetization query={query} />}
          </div>
        </Tabs>
      )}
    </>
  );
}
