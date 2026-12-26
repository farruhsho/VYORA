'use client';

import type { SecurityCenterOverview } from '@platform/contracts';
import { useQuery } from '@tanstack/react-query';
import { Badge } from '@/components/ui/Badge';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { ErrorState } from '@/components/ui/ErrorState';
import { StatCard } from '@/components/ui/StatCard';
import { Section } from '@/features/economy/parts';
import { useI18n } from '@/i18n/provider';
import { api, systemKeys } from './api';
import { EventRows } from './EventList';
import { SeverityBadge, word } from './labels';
import { useSystemText } from './useSystemText';

type Count = SecurityCenterOverview['eventCounts'][number];

/** A45 overview: the numbers that need attention, the audit chain, the scanner and the events by type. */
export function SecurityOverview({ onOpenEvents }: { onOpenEvents: (type?: string) => void }) {
  const s = useSystemText();
  const { format } = useI18n();
  const query = useQuery({
    queryKey: systemKeys.overview,
    queryFn: ({ signal }) => api.security.getOverview(undefined, { signal }),
  });
  if (query.isError && !query.data) {
    return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  }
  const data = query.data;
  const loading = !data;
  const number = (value: number | undefined) => (value === undefined ? '' : format.number(value));
  const attention = (value: number | undefined): 'warning' | 'ok' => (value ? 'warning' : 'ok');
  const chain = data?.auditChain;
  const scanner = data?.uploadScanner;

  const columns: Column<Count>[] = [
    { id: 'type', header: s('type'), cell: (row) => word(s, 'event_', row.type) },
    { id: 'severity', header: s('severity'), width: '9rem', cell: (row) => <SeverityBadge value={row.severity} /> },
    {
      id: 'day',
      header: s('last24'),
      align: 'end',
      width: '7rem',
      cell: (row) => <span className="tabular-nums">{format.number(row.last24Hours)}</span>,
    },
    {
      id: 'week',
      header: s('last7'),
      align: 'end',
      width: '7rem',
      cell: (row) => <span className="tabular-nums">{format.number(row.last7Days)}</span>,
    },
  ];

  return (
    <div className="grid gap-8" data-testid="app-security-overview">
      <Section id="security-attention" title={s('attentionTitle')}>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard
            label={s('staffWithoutMfa')}
            value={number(data?.staffWithoutMfa)}
            status={loading ? undefined : data.staffWithoutMfa > 0 ? 'critical' : 'ok'}
            loading={loading}
          />
          <StatCard
            label={s('lockedSignIns')}
            value={number(data?.lockedSignIns)}
            status={loading ? undefined : attention(data.lockedSignIns)}
            loading={loading}
          />
          <StatCard
            label={s('openRiskFlags')}
            value={number(data?.openRiskFlags)}
            status={loading ? undefined : attention(data.openRiskFlags)}
            href="/admin/security?tab=risk&status=OPEN"
            loading={loading}
          />
          <StatCard
            label={s('openDeadLetters')}
            value={number(data?.openDeadLetters)}
            status={loading ? undefined : attention(data.openDeadLetters)}
            href="/admin/system/health"
            loading={loading}
          />
          <StatCard
            label={s('infectedFiles')}
            value={number(data?.infectedFiles)}
            status={loading ? undefined : data.infectedFiles > 0 ? 'critical' : 'ok'}
            loading={loading}
          />
          <StatCard
            label={s('auditChain')}
            value={
              loading
                ? ''
                : chain
                  ? s(chain.isIntact ? 'auditIntact' : 'auditBroken', {
                      at: format.date(chain.verifiedAt, 'dateTime'),
                    })
                  : s('auditNever')
            }
            status={loading || !chain ? undefined : chain.isIntact ? 'ok' : 'critical'}
            href="/admin/audit"
            loading={loading}
          />
          <StatCard
            label={s('scanner')}
            value={scanner ? word(s, 'scanner_', scanner.status) : ''}
            unit={scanner?.engine ? `${scanner.engine}${scanner.signatureVersion ? ` · ${scanner.signatureVersion}` : ''}` : undefined}
            status={
              !scanner ? undefined : scanner.status === 'OK' ? 'ok' : scanner.status === 'DOWN' ? 'critical' : 'warning'
            }
            loading={loading}
          />
        </div>
      </Section>

      <Section id="security-important" title={s('importantTitle')}>
        <EventRows
          rows={data?.latestCriticalEvents}
          loading={query.isFetching}
          empty={{ title: s('importantEmpty'), body: s('importantEmptyBody'), variant: 'first-use' }}
          caption={s('importantTitle')}
        />
      </Section>

      <Section id="security-counts" title={s('countsTitle')} body={s('countsBody')}>
        <DataTable
          caption={s('countsTitle')}
          columns={columns}
          rows={data?.eventCounts}
          rowKey={(row) => `${row.type}:${row.severity}`}
          rowLabel={(row) => word(s, 'event_', row.type)}
          onRowOpen={(row) => onOpenEvents(row.type)}
          renderCard={(row) => (
            <span className="grid gap-1">
              <span className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-label-lg">{word(s, 'event_', row.type)}</span>
                <SeverityBadge value={row.severity} />
              </span>
              <span className="flex gap-4 text-body-sm text-fg-muted tabular-nums">
                <span>
                  {s('last24')}: <Badge label={format.number(row.last24Hours)} />
                </span>
                <span>
                  {s('last7')}: <Badge label={format.number(row.last7Days)} />
                </span>
              </span>
            </span>
          )}
          loading={query.isFetching}
          empty={{ title: s('countsEmpty'), body: s('countsEmptyBody'), variant: 'first-use' }}
        />
      </Section>
    </div>
  );
}
