'use client';

import type { SecurityEventType, SecurityLogItem, SecuritySeverity } from '@platform/contracts';
import { SecurityEventTypeSchema, SecuritySeveritySchema } from '@platform/contracts/dist/generated/enums';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import type { EmptyStateProps } from '@/components/ui/EmptyState';
import { Button } from '@/components/ui/Button';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { FormField } from '@/components/ui/FormField';
import { CursorPager } from '@/components/ui/Pagination';
import { Select } from '@/components/ui/Select';
import { Sheet } from '@/components/ui/Sheet';
import { DateField } from '@/features/finance/DateField';
import { useI18n } from '@/i18n/provider';
import { useCursorPages } from '@/lib/utils/useCursorPages';
import { api, systemKeys } from './api';
import { Facts, SeverityBadge, shortId, word } from './labels';
import { useSystemText } from './useSystemText';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
export const EVENT_FILTERS = ['type', 'severity', 'from', 'to'] as const;
type Filter = (typeof EVENT_FILTERS)[number];

const isType = (value: string): value is SecurityEventType =>
  (SecurityEventTypeSchema.options as readonly string[]).includes(value);
const isSeverity = (value: string): value is SecuritySeverity =>
  (SecuritySeveritySchema.options as readonly string[]).includes(value);

/** A45 events: everything the kernel recorded, newest first, filtered in the address. */
export function EventList({
  values,
  set,
}: {
  values: Record<Filter, string>;
  set: (changes: Partial<Record<Filter, string>>) => void;
}) {
  const s = useSystemText();
  const filters = { type: values.type, severity: values.severity, from: values.from, to: values.to };
  const pages = useCursorPages(JSON.stringify(filters));
  const query = useQuery({
    queryKey: [...systemKeys.events, filters, pages.cursor],
    queryFn: ({ signal }) =>
      api.security.listEvents(
        {
          query: {
            type: isType(values.type) ? [values.type] : undefined,
            severity: isSeverity(values.severity) ? [values.severity] : undefined,
            from: DAY.test(values.from) ? values.from : undefined,
            to: DAY.test(values.to) ? values.to : undefined,
            cursor: pages.cursor,
          },
        },
        { signal },
      ),
    placeholderData: keepPreviousData,
  });
  const filtered = EVENT_FILTERS.some((name) => values[name]);
  const clearAll = () => set({ type: '', severity: '', from: '', to: '' });
  return (
    <div className="grid gap-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <FormField label={s('type')}>
          <Select
            value={values.type}
            onChange={(type) => set({ type })}
            options={[
              { value: '', label: s('anyType') },
              ...SecurityEventTypeSchema.options.map((value: SecurityEventType) => ({
                value,
                label: word(s, 'event_', value),
              })),
            ]}
            testId="app-security-event-type"
          />
        </FormField>
        <FormField label={s('severity')}>
          <Select
            value={values.severity}
            onChange={(severity) => set({ severity })}
            options={[
              { value: '', label: s('anySeverity') },
              ...SecuritySeveritySchema.options.map((value: SecuritySeverity) => ({
                value,
                label: word(s, 'severity_', value),
              })),
            ]}
          />
        </FormField>
        <DateField label={s('from')} value={values.from} onChange={(from) => set({ from })} />
        <DateField label={s('to')} value={values.to} onChange={(to) => set({ to })} />
        {filtered && (
          <div className="sm:col-span-2 lg:col-span-4">
            <Button variant="ghost" label={s('clearFilters')} onClick={clearAll} />
          </div>
        )}
      </div>
      <EventRows
        caption={s('eventsAll')}
        rows={query.data?.items}
        loading={query.isFetching}
        error={query.isError ? query.error : undefined}
        onRetry={() => void query.refetch()}
        empty={
          filtered
            ? {
                title: s('eventsEmptyTitle'),
                body: s('eventsEmptyBody'),
                variant: 'no-results',
                action: { label: s('clearFilters'), variant: 'secondary', onClick: clearAll },
              }
            : { title: s('eventsEmptyTitle'), body: s('eventsEmptyBody'), variant: 'first-use' }
        }
        footer={
          <CursorPager
            page={pages.page}
            hasPrevious={pages.hasPrevious}
            hasNext={Boolean(query.data?.nextCursor)}
            loading={query.isFetching}
            onPrevious={pages.previous}
            onNext={() => pages.next(query.data?.nextCursor)}
          />
        }
      />
    </div>
  );
}

/** The table of events, cards on a phone; a row opens its detail. Also the latest important events of the overview. */
export function EventRows({
  caption,
  rows,
  loading,
  error,
  onRetry,
  empty,
  footer,
}: {
  caption: string;
  rows: readonly SecurityLogItem[] | undefined;
  loading: boolean;
  error?: unknown;
  onRetry?: () => void;
  empty: EmptyStateProps;
  footer?: React.ReactNode;
}) {
  const s = useSystemText();
  const { format } = useI18n();
  const [open, setOpen] = useState<SecurityLogItem | null>(null);
  const who = (row: SecurityLogItem) => row.user?.displayName ?? s('nobody');
  const columns: Column<SecurityLogItem>[] = [
    {
      id: 'time',
      header: s('time'),
      mono: true,
      width: '11rem',
      cell: (row) => <span className="whitespace-nowrap">{format.date(row.occurredAt, 'dateTime')}</span>,
    },
    { id: 'type', header: s('type'), cell: (row) => word(s, 'event_', row.type) },
    { id: 'severity', header: s('severity'), width: '9rem', cell: (row) => <SeverityBadge value={row.severity} /> },
    { id: 'person', header: s('person'), cell: (row) => <bdi>{who(row)}</bdi> },
    {
      id: 'network',
      header: s('network'),
      mono: true,
      width: '8rem',
      cell: (row) => [row.networkRef, row.countryCode].filter(Boolean).join(' · ') || '—',
    },
  ];
  return (
    <>
      <DataTable
        caption={caption}
        columns={columns}
        rows={rows}
        rowKey={(row) => row.id}
        rowLabel={(row) => `${word(s, 'event_', row.type)} ${format.date(row.occurredAt, 'dateTime')}`}
        onRowOpen={setOpen}
        renderCard={(row) => (
          <span className="grid gap-1">
            <span className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-label-lg">{word(s, 'event_', row.type)}</span>
              <SeverityBadge value={row.severity} />
            </span>
            <span className="text-body-sm text-fg-muted">
              <bdi>{who(row)}</bdi>
              {row.networkRef ? ` · ${row.networkRef}` : ''}
              {row.countryCode ? ` · ${row.countryCode}` : ''}
            </span>
            <span className="type-mono-md text-caption text-fg-subtle">{format.date(row.occurredAt, 'dateTime')}</span>
          </span>
        )}
        loading={loading}
        error={error}
        onRetry={onRetry}
        empty={empty}
        footer={footer}
      />
      {open && <EventDetail event={open} onClose={() => setOpen(null)} />}
    </>
  );
}

function EventDetail({ event, onClose }: { event: SecurityLogItem; onClose: () => void }) {
  const s = useSystemText();
  const { format } = useI18n();
  const signals = event.signals ? Object.entries(event.signals) : [];
  return (
    <Sheet open onClose={onClose} variant="side" title={s('eventDetail')} testId="app-security-event-detail">
      <div className="grid gap-4">
        <Facts
          rows={[
            [s('type'), word(s, 'event_', event.type)],
            [s('severity'), <SeverityBadge key="severity" value={event.severity} />],
            [s('time'), format.date(event.occurredAt, 'dateTime')],
            [s('person'), event.user?.displayName ?? s('nobody')],
            [s('network'), <span key="network" title={s('networkHelp')}>{event.networkRef ?? '—'}</span>],
            [s('country'), event.countryCode ?? '—'],
            [s('route'), <span key="route" className="type-mono-md">{event.route ?? '—'}</span>],
            [s('userAgent'), event.userAgent ?? '—'],
            [s('device'), event.deviceId ? <span key="device" title={event.deviceId}>{shortId(event.deviceId)}</span> : '—'],
            [s('session'), event.sessionId ? <span key="session" title={event.sessionId}>{shortId(event.sessionId)}</span> : '—'],
            [s('requestId'), <span key="request" className="type-mono-md break-all">{event.requestId ?? '—'}</span>],
          ]}
        />
        <p className="text-caption text-fg-subtle">{s('networkHelp')}</p>
        {signals.length > 0 && (
          <section className="grid gap-2">
            <h3 className="text-label-lg">{s('signals')}</h3>
            <Facts
              rows={signals.map(([key, value]) => [
                key,
                <span key={key} className="type-mono-md break-all">
                  {typeof value === 'object' ? JSON.stringify(value) : String(value)}
                </span>,
              ])}
            />
          </section>
        )}
      </div>
    </Sheet>
  );
}
