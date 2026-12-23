'use client';

import type { HealthComponent, HealthQueues } from '@platform/contracts';
import { useQuery } from '@tanstack/react-query';
import { Badge } from '@/components/ui/Badge';
import { Banner } from '@/components/ui/Banner';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { ErrorState } from '@/components/ui/ErrorState';
import { StatCard } from '@/components/ui/StatCard';
import { LoadingRegion, Skeleton } from '@/components/ui/Skeleton';
import { PageHeader } from '@/components/shell/StaffShell';
import { Section } from '@/features/economy/parts';
import { useI18n } from '@/i18n/provider';
import { api, systemKeys } from './api';
import { DeadLetters } from './DeadLetters';
import { HEALTH_VARIANT, word } from './labels';
import type { SystemText } from './text';
import { useSystemText } from './useSystemText';

type Queue = HealthQueues['queues'][number];
const REFRESH_MS = 30_000;

/** `STALE:media.sweep` and the other codes of the server, in words. */
function detailText(s: SystemText, detail: string | null): string | null {
  if (detail === null) return null;
  const [code, queue] = detail.split(':');
  if (code && s.has(`detail_${code}`)) return `${word(s, 'detail_', code)}${queue ? ` (${queue})` : ''}`;
  return detail;
}

/** A46: components, the database, queues and dead letters. A number that nothing measures says so. */
export function Health() {
  const s = useSystemText();
  const { format } = useI18n();
  const report = useQuery({
    queryKey: systemKeys.health,
    queryFn: ({ signal }) => api.security.getSystemHealth({ query: {} }, { signal }),
    refetchInterval: REFRESH_MS,
  });
  const queues = useQuery({
    queryKey: systemKeys.queues,
    queryFn: ({ signal }) => api.security.getQueues(undefined, { signal }),
    refetchInterval: REFRESH_MS,
  });
  const data = report.data;
  const queueColumns: Column<Queue>[] = [
    { id: 'name', header: s('queue'), mono: true, cell: (row) => row.name },
    { id: 'group', header: s('group'), width: '8rem', cell: (row) => word(s, 'group_', row.group) },
    { id: 'waiting', header: s('waiting'), align: 'end', cell: (row) => format.number(row.waiting) },
    { id: 'running', header: s('running'), align: 'end', cell: (row) => format.number(row.running) },
    { id: 'failed', header: s('failed'), align: 'end', cell: (row) => format.number(row.failed) },
    {
      id: 'dead',
      header: s('dead'),
      align: 'end',
      cell: (row) =>
        row.deadLetter > 0 ? (
          <Badge variant="warning" label={format.number(row.deadLetter)} />
        ) : (
          format.number(0)
        ),
    },
    {
      id: 'oldest',
      header: s('oldestWaiting'),
      width: '11rem',
      cell: (row) => (row.oldestWaitingSince ? format.date(row.oldestWaitingSince, 'dateTime') : '—'),
    },
  ];
  const connections = data?.database;
  return (
    <>
      <PageHeader title={s('healthTitle')} body={s('healthBody')} />
      <div className="grid gap-8">
        <Section
          id="health-components"
          title={s('componentsTitle')}
          body={data ? s('asOf', { at: format.date(data.asOf, 'dateTime') }) : undefined}
          bodyVisible
        >
          {report.isError && !data ? (
            <ErrorState error={report.error} onRetry={() => void report.refetch()} />
          ) : !data ? (
            <LoadingRegion className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <Skeleton shape="stat" />
              <Skeleton shape="stat" />
              <Skeleton shape="stat" />
            </LoadingRegion>
          ) : (
            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" data-testid="app-health-components">
              {data.components.map((item) => (
                <ComponentCard key={item.component} item={item} />
              ))}
            </ul>
          )}
        </Section>

        <Section id="health-database" title={s('databaseTitle')}>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard
              label={s('connections')}
              value={
                connections && connections.connectionsUsed !== null && connections.connectionsLimit !== null
                  ? s('connectionsValue', {
                      used: format.number(connections.connectionsUsed),
                      limit: format.number(connections.connectionsLimit),
                    })
                  : s('noSamples')
              }
              loading={!data}
            />
          </div>
        </Section>

        <Section id="health-api" title={s('apiTitle')}>
          <Banner variant="info" body={s('apiNotMeasured')} live={false} />
        </Section>

        <Section id="health-queues" title={s('queuesTitle')}>
          <DataTable
            caption={s('queuesTitle')}
            columns={queueColumns}
            rows={queues.data?.queues}
            rowKey={(row) => row.name}
            rowLabel={(row) => row.name}
            density="compact"
            renderCard={(row) => (
              <span className="grid gap-1">
                <span className="flex flex-wrap items-center justify-between gap-2">
                  <span className="type-mono-md text-label-lg">{row.name}</span>
                  <Badge label={word(s, 'group_', row.group)} />
                </span>
                <span className="text-body-sm text-fg-muted tabular-nums">
                  {s('waiting')} {format.number(row.waiting)} · {s('running')} {format.number(row.running)} ·{' '}
                  {s('failed')} {format.number(row.failed)} · {s('dead')} {format.number(row.deadLetter)}
                </span>
              </span>
            )}
            loading={queues.isFetching && !queues.data}
            error={queues.isError ? queues.error : undefined}
            onRetry={() => void queues.refetch()}
            empty={{ title: s('queuesEmpty'), body: s('noSamples'), variant: 'first-use' }}
          />
        </Section>

        <Section id="health-dead-letters" title={s('deadTitle')} body={s('deadBody')} bodyVisible>
          <DeadLetters queues={queues.data?.queues.map((queue) => queue.name) ?? []} />
        </Section>
      </div>
    </>
  );
}

function ComponentCard({ item }: { item: HealthComponent }) {
  const s = useSystemText();
  const { format } = useI18n();
  const detail = detailText(s, item.detail);
  return (
    <li
      className="grid gap-1 rounded-card border border-line-subtle bg-surface-1 p-4"
      data-testid={`app-health-${item.component}`}
    >
      <span className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-label-lg">{word(s, 'component_', item.component)}</span>
        <Badge variant={HEALTH_VARIANT[item.status]} label={word(s, 'health_', item.status)} />
      </span>
      {detail && <span className="text-body-sm text-fg-muted">{detail}</span>}
      {item.lastHeartbeatAt && (
        <span className="text-caption text-fg-subtle">
          {s('lastHeartbeat', { at: format.date(item.lastHeartbeatAt, 'dateTime') })}
        </span>
      )}
    </li>
  );
}
