'use client';

import { PageHeader } from '@/components/shell/StaffShell';
import { Tabs } from '@/components/ui/Tabs';
import { useSession } from '@/lib/session/provider';
import { useUrlFilters } from '@/lib/utils/useUrlFilters';
import { EventList } from './EventList';
import { RiskFlags } from './RiskFlags';
import { SecurityOverview } from './SecurityOverview';
import { Webhooks } from './Webhooks';
import { useSystemText } from './useSystemText';

const FILTERS = ['tab', 'type', 'severity', 'from', 'to', 'kind', 'status', 'source'] as const;
type Tab = 'overview' | 'events' | 'risk' | 'webhooks';

/** A45. The tab and its filters live in the address, so a view can be shared and survives a reload. */
export function SecurityScreen() {
  const s = useSystemText();
  const { can } = useSession();
  const { values, set } = useUrlFilters(FILTERS);
  // Moderators and finance read the risk queue without the rest of the center: they see that tab only.
  const center = can(['security.center']);
  const risk = can(['security.risk.read', 'security.risk.payment.read']);
  const tabs: Tab[] = center
    ? ['overview', 'events', ...(risk ? (['risk'] as const) : []), 'webhooks']
    : risk
      ? ['risk']
      : [];
  const first: Tab | undefined = tabs[0];
  const tab: Tab | undefined = (tabs as string[]).includes(values.tab) ? (values.tab as Tab) : first;
  // Every tab keeps only its own filters, so a status of the risk tab never filters callbacks.
  const open = (next: string, changes: Partial<Record<(typeof FILTERS)[number], string>> = {}) =>
    set({
      ...Object.fromEntries(FILTERS.map((name) => [name, ''])),
      tab: next === first ? '' : next,
      ...changes,
    });
  const label: Record<Tab, Parameters<typeof s>[0]> = {
    overview: 'tabOverview',
    events: 'tabEvents',
    risk: 'tabRisk',
    webhooks: 'tabWebhooks',
  };
  return (
    <>
      <PageHeader title={s('securityTitle')} body={s('securityBody')} />
      {tabs.length > 1 && tab && (
        <div className="mb-6 overflow-x-auto">
          <Tabs
            label={s('securityTitle')}
            variant="pill"
            value={tab}
            onChange={(next) => open(next)}
            items={tabs.map((id) => ({ id, label: s(label[id]) }))}
          />
        </div>
      )}
      {tab === 'overview' && <SecurityOverview onOpenEvents={(type) => open('events', type ? { type } : {})} />}
      {tab === 'events' && (
        <EventList
          values={{ type: values.type, severity: values.severity, from: values.from, to: values.to }}
          set={set}
        />
      )}
      {tab === 'risk' && <RiskFlags values={{ kind: values.kind, status: values.status }} set={set} />}
      {tab === 'webhooks' && <Webhooks values={{ source: values.source, status: values.status }} set={set} />}
    </>
  );
}
