'use client';

import type {
  SecurityWebhookEvent,
  SecurityWebhookSource,
  WebhookProcessingStatus,
  WebhookSource,
} from '@platform/contracts';
import { WebhookProcessingStatusSchema, WebhookSourceSchema } from '@platform/contracts/dist/generated/enums';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { ConfirmDialog } from '@/components/ui/Dialog';
import { FormField } from '@/components/ui/FormField';
import { CursorPager } from '@/components/ui/Pagination';
import { Select } from '@/components/ui/Select';
import { Sheet } from '@/components/ui/Sheet';
import { useToast } from '@/components/ui/Toast';
import { Failure, Section } from '@/features/economy/parts';
import { useI18n } from '@/i18n/provider';
import { useSession } from '@/lib/session/provider';
import { newId } from '@/lib/utils/id';
import { useCursorPages } from '@/lib/utils/useCursorPages';
import { api, systemKeys } from './api';
import { Facts, WEBHOOK_VARIANT, word } from './labels';
import { useSystemText } from './useSystemText';

export const WEBHOOK_FILTERS = ['source', 'status'] as const;
type Filter = (typeof WEBHOOK_FILTERS)[number];

const isSource = (value: string): value is WebhookSource =>
  (WebhookSourceSchema.options as readonly string[]).includes(value);
const isStatus = (value: string): value is WebhookProcessingStatus =>
  (WebhookProcessingStatusSchema.options as readonly string[]).includes(value);

/** A45 webhooks: providers and the callbacks they sent. The stored body never reaches the browser. */
export function Webhooks({
  values,
  set,
}: {
  values: Record<Filter, string>;
  set: (changes: Partial<Record<Filter, string>>) => void;
}) {
  const s = useSystemText();
  return (
    <div className="grid gap-8">
      <Section id="webhook-sources" title={s('sourcesTitle')} body={s('sourcesBody')}>
        <Sources onPick={(source) => set({ source })} />
      </Section>
      <Section id="webhook-events" title={s('webhookEventsTitle')}>
        <Events values={values} set={set} />
      </Section>
    </div>
  );
}

function Sources({ onPick }: { onPick: (source: string) => void }) {
  const s = useSystemText();
  const { format } = useI18n();
  const query = useQuery({
    queryKey: systemKeys.webhookSources,
    queryFn: ({ signal }) => api.security.listWebhookSources(undefined, { signal }),
  });
  const name = (row: SecurityWebhookSource) =>
    `${word(s, 'source_', row.source)}${row.providerKey ? ` · ${row.providerKey}` : ''}`;
  const duplicates = (row: SecurityWebhookSource) =>
    row.last24Hours.duplicatesIgnored === null ? s('notMeasured') : format.number(row.last24Hours.duplicatesIgnored);
  const columns: Column<SecurityWebhookSource>[] = [
    {
      id: 'source',
      header: s('source'),
      cell: (row) => (
        <span className="grid justify-items-start gap-1 py-1">
          <span>{name(row)}</span>
          <Badge
            variant={row.isConfigured ? 'success' : 'neutral'}
            label={s(row.isConfigured ? 'configured' : 'notConfigured')}
          />
        </span>
      ),
    },
    {
      id: 'verified',
      header: s('lastVerified'),
      width: '11rem',
      cell: (row) => (row.lastVerifiedAt ? format.date(row.lastVerifiedAt, 'dateTime') : s('never')),
    },
    { id: 'received', header: s('received'), align: 'end', cell: (row) => format.number(row.last24Hours.received) },
    {
      id: 'signature',
      header: s('signatureFailures'),
      align: 'end',
      cell: (row) => format.number(row.last24Hours.signatureFailures),
    },
    { id: 'duplicates', header: s('duplicates'), align: 'end', cell: duplicates },
    { id: 'failed', header: s('failed'), align: 'end', cell: (row) => format.number(row.last24Hours.failed) },
    { id: 'dead', header: s('dead'), align: 'end', cell: (row) => format.number(row.dead) },
  ];
  return (
    <DataTable
      caption={s('sourcesTitle')}
      columns={columns}
      rows={query.data?.items}
      rowKey={(row) => `${row.source}:${row.providerKey ?? ''}`}
      rowLabel={name}
      onRowOpen={(row) => onPick(row.source)}
      density="compact"
      renderCard={(row) => (
        <span className="grid gap-1">
          <span className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-label-lg">{name(row)}</span>
            <Badge
              variant={row.isConfigured ? 'success' : 'neutral'}
              label={s(row.isConfigured ? 'configured' : 'notConfigured')}
            />
          </span>
          <span className="text-body-sm text-fg-muted tabular-nums">
            {s('received')} {format.number(row.last24Hours.received)} · {s('signatureFailures')}{' '}
            {format.number(row.last24Hours.signatureFailures)} · {s('failed')} {format.number(row.last24Hours.failed)}{' '}
            · {s('dead')} {format.number(row.dead)}
          </span>
          <span className="text-caption text-fg-subtle">
            {s('lastVerified')}: {row.lastVerifiedAt ? format.date(row.lastVerifiedAt, 'dateTime') : s('never')}
          </span>
        </span>
      )}
      loading={query.isFetching}
      error={query.isError ? query.error : undefined}
      onRetry={() => void query.refetch()}
      empty={{ title: s('webhookEmptyTitle'), body: s('webhookEmptyBody'), variant: 'first-use' }}
    />
  );
}

function Events({
  values,
  set,
}: {
  values: Record<Filter, string>;
  set: (changes: Partial<Record<Filter, string>>) => void;
}) {
  const s = useSystemText();
  const { format } = useI18n();
  const filters = { source: values.source, status: values.status };
  const pages = useCursorPages(JSON.stringify(filters));
  const [open, setOpen] = useState<SecurityWebhookEvent | null>(null);
  const query = useQuery({
    queryKey: [...systemKeys.webhookEvents, filters, pages.cursor],
    queryFn: ({ signal }) =>
      api.security.listWebhookEvents(
        {
          query: {
            source: isSource(values.source) ? [values.source] : undefined,
            status: isStatus(values.status) ? [values.status] : undefined,
            cursor: pages.cursor,
          },
        },
        { signal },
      ),
    placeholderData: keepPreviousData,
  });
  const filtered = WEBHOOK_FILTERS.some((name) => values[name]);
  const clearAll = () => set({ source: '', status: '' });
  const columns: Column<SecurityWebhookEvent>[] = [
    {
      id: 'time',
      header: s('received'),
      mono: true,
      width: '11rem',
      cell: (row) => <span className="whitespace-nowrap">{format.date(row.receivedAt, 'dateTime')}</span>,
    },
    { id: 'source', header: s('source'), cell: (row) => word(s, 'source_', row.source) },
    { id: 'type', header: s('eventType'), cell: (row) => row.eventType ?? '—' },
    { id: 'attempts', header: s('attempts'), align: 'end', width: '6rem', cell: (row) => row.attempts },
    {
      id: 'status',
      header: s('status'),
      width: '11rem',
      cell: (row) => (
        <span className="flex flex-wrap gap-1">
          <Badge variant={WEBHOOK_VARIANT[row.status]} label={word(s, 'webhook_', row.status)} />
          {row.isTest && <Badge variant="info" label={s('testRow')} />}
        </span>
      ),
    },
  ];
  return (
    <div className="grid gap-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <FormField label={s('source')}>
          <Select
            value={values.source}
            onChange={(source) => set({ source })}
            options={[
              { value: '', label: s('anySource') },
              ...WebhookSourceSchema.options.map((value: WebhookSource) => ({
                value,
                label: word(s, 'source_', value),
              })),
            ]}
          />
        </FormField>
        <FormField label={s('status')}>
          <Select
            value={values.status}
            onChange={(status) => set({ status })}
            options={[
              { value: '', label: s('anyStatus') },
              ...WebhookProcessingStatusSchema.options.map((value: WebhookProcessingStatus) => ({
                value,
                label: word(s, 'webhook_', value),
              })),
            ]}
          />
        </FormField>
        {filtered && (
          <div className="flex items-end">
            <Button variant="ghost" label={s('clearFilters')} onClick={clearAll} />
          </div>
        )}
      </div>
      <DataTable
        caption={s('webhookEventsTitle')}
        columns={columns}
        rows={query.data?.items}
        rowKey={(row) => row.id}
        rowLabel={(row) => `${word(s, 'source_', row.source)} ${row.providerEventId}`}
        onRowOpen={setOpen}
        renderCard={(row) => (
          <span className="grid gap-1">
            <span className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-label-lg">{word(s, 'source_', row.source)}</span>
              <Badge variant={WEBHOOK_VARIANT[row.status]} label={word(s, 'webhook_', row.status)} />
            </span>
            <span className="text-body-sm text-fg-muted">
              {row.eventType ?? '—'} · {s('attempts')} {row.attempts}
            </span>
            <span className="text-caption text-fg-subtle">{format.date(row.receivedAt, 'dateTime')}</span>
          </span>
        )}
        loading={query.isFetching}
        error={query.isError ? query.error : undefined}
        onRetry={() => void query.refetch()}
        empty={
          filtered
            ? {
                title: s('webhookEmptyTitle'),
                body: s('webhookEmptyBody'),
                variant: 'no-results',
                action: { label: s('clearFilters'), variant: 'secondary', onClick: clearAll },
              }
            : { title: s('webhookEmptyTitle'), body: s('webhookEmptyBody'), variant: 'first-use' }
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
      {open && <WebhookEventSheet event={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

function WebhookEventSheet({ event, onClose }: { event: SecurityWebhookEvent; onClose: () => void }) {
  const s = useSystemText();
  const { format } = useI18n();
  const { can } = useSession();
  const toast = useToast();
  const client = useQueryClient();
  const [asking, setAsking] = useState(false);
  const key = useRef(newId());
  const replay = useMutation({
    mutationFn: () => api.security.replayWebhookEvent({ params: { eventId: event.id }, idempotencyKey: key.current }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ['admin', 'security', 'webhooks'] });
      toast.show({ message: s('replayed'), variant: 'success' });
      setAsking(false);
      onClose();
    },
    onError: () => {
      key.current = newId();
    },
  });
  const replayable = event.status === 'FAILED' || event.status === 'DEAD';
  const date = (value: string | null) => (value ? format.date(value, 'dateTime') : '—');
  return (
    <Sheet open onClose={onClose} variant="side" title={word(s, 'source_', event.source)} testId="app-webhook-detail">
      <div className="grid gap-4">
        <Facts
          rows={[
            [s('status'), <Badge key="status" variant={WEBHOOK_VARIANT[event.status]} label={word(s, 'webhook_', event.status)} />],
            [s('eventType'), event.eventType ?? '—'],
            [s('providerEventId'), <span key="id" className="type-mono-md break-all">{event.providerEventId}</span>],
            [s('signatureValid'), event.isSignatureValid ? '✓' : '✗'],
            [s('received'), date(event.receivedAt)],
            [s('attempts'), event.attempts],
            [s('lastError'), <span key="error" className="type-mono-md break-all">{event.lastError ?? '—'}</span>],
          ]}
        />
        {replayable &&
          (can('platform.infra.manage') ? (
            <div>
              <Button variant="secondary" label={s('replay')} onClick={() => setAsking(true)} />
            </div>
          ) : (
            <p className="text-body-sm text-fg-muted">{s('notAllowedToAct')}</p>
          ))}
        {replay.error ? <Failure error={replay.error} /> : null}
      </div>
      <ConfirmDialog
        open={asking}
        onClose={() => setAsking(false)}
        onConfirm={() => replay.mutate()}
        title={s('replayTitle')}
        body={s('replayBody')}
        confirmLabel={s('replay')}
        loading={replay.isPending}
      />
    </Sheet>
  );
}
