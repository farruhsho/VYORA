'use client';

import type { DeadLetterStatus, HealthDeadLetter } from '@platform/contracts';
import { DeadLetterStatusSchema } from '@platform/contracts/dist/generated/enums';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { FormField } from '@/components/ui/FormField';
import { CursorPager } from '@/components/ui/Pagination';
import { Select } from '@/components/ui/Select';
import { Sheet } from '@/components/ui/Sheet';
import { useToast } from '@/components/ui/Toast';
import { useI18n } from '@/i18n/provider';
import { ApiError } from '@/lib/api/errors';
import { useSession } from '@/lib/session/provider';
import { newId } from '@/lib/utils/id';
import { useCursorPages } from '@/lib/utils/useCursorPages';
import { api, systemKeys } from './api';
import { DEAD_VARIANT, Facts, NoteDialog, shortId, word } from './labels';
import type { SystemKey } from './text';
import { useSystemText } from './useSystemText';

/** The same rule as the server: these queues are not run again from this screen. */
export function noReplayReason(queue: string): SystemKey | null {
  if (queue.startsWith('ai.') || queue === 'studio.stage' || queue === 'localization.step')
    return 'deadNoReplay_PAID_AI_JOB';
  if (queue === 'billing.renew') return 'deadNoReplay_CHARGES_AGAIN';
  if (queue === 'marketing.publish') return 'deadNoReplay_POSTS_AGAIN';
  return null;
}

/** A46 dead letters (BR-1231): jobs that used up their retries wait for a person, who runs them again or closes them. */
export function DeadLetters({ queues }: { queues: readonly string[] }) {
  const s = useSystemText();
  const { format } = useI18n();
  const [status, setStatus] = useState<DeadLetterStatus>('OPEN');
  const [queue, setQueue] = useState('');
  const [open, setOpen] = useState<HealthDeadLetter | null>(null);
  const filters = { status, queue };
  const pages = useCursorPages(JSON.stringify(filters));
  const query = useQuery({
    queryKey: [...systemKeys.deadLetters, filters, pages.cursor],
    queryFn: ({ signal }) =>
      api.security.listDeadLetters(
        { query: { status, queue: queue || undefined, cursor: pages.cursor } },
        { signal },
      ),
    placeholderData: keepPreviousData,
  });
  const columns: Column<HealthDeadLetter>[] = [
    {
      id: 'time',
      header: s('deadCreated'),
      mono: true,
      width: '11rem',
      cell: (row) => <span className="whitespace-nowrap">{format.date(row.createdAt, 'dateTime')}</span>,
    },
    { id: 'queue', header: s('queue'), mono: true, cell: (row) => row.queue },
    {
      id: 'error',
      header: s('deadError'),
      cell: (row) => <span className="line-clamp-2 break-all">{row.errorCode ?? row.errorMessage ?? '—'}</span>,
    },
    { id: 'attempts', header: s('attempts'), align: 'end', width: '6rem', cell: (row) => row.attempts },
    {
      id: 'status',
      header: s('status'),
      width: '9rem',
      cell: (row) => <Badge variant={DEAD_VARIANT[row.status]} label={word(s, 'dead_', row.status)} />,
    },
  ];
  return (
    <div className="grid gap-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <FormField label={s('status')}>
          <Select
            value={status}
            onChange={(next) => setStatus(next as DeadLetterStatus)}
            options={DeadLetterStatusSchema.options.map((value: DeadLetterStatus) => ({
              value,
              label: word(s, 'dead_', value),
            }))}
          />
        </FormField>
        <FormField label={s('queue')}>
          <Select
            value={queue}
            onChange={setQueue}
            options={[{ value: '', label: s('anyQueue') }, ...queues.map((name) => ({ value: name, label: name }))]}
          />
        </FormField>
      </div>
      <DataTable
        caption={s('deadTitle')}
        columns={columns}
        rows={query.data?.items}
        rowKey={(row) => row.id}
        rowLabel={(row) => `${row.queue} ${format.date(row.createdAt, 'dateTime')}`}
        onRowOpen={setOpen}
        renderCard={(row) => (
          <span className="grid gap-1">
            <span className="flex flex-wrap items-center justify-between gap-2">
              <span className="type-mono-md text-label-lg">{row.queue}</span>
              <Badge variant={DEAD_VARIANT[row.status]} label={word(s, 'dead_', row.status)} />
            </span>
            <span className="line-clamp-2 text-body-sm break-all text-fg-muted">
              {row.errorCode ?? row.errorMessage ?? '—'}
            </span>
            <span className="text-caption text-fg-subtle">{format.date(row.createdAt, 'dateTime')}</span>
          </span>
        )}
        loading={query.isFetching}
        error={query.isError ? query.error : undefined}
        onRetry={() => void query.refetch()}
        empty={{ title: s('deadEmptyTitle'), body: s('deadEmptyBody'), variant: 'first-use' }}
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
      {open && <DeadLetterSheet row={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

function DeadLetterSheet({ row, onClose }: { row: HealthDeadLetter; onClose: () => void }) {
  const s = useSystemText();
  const { format } = useI18n();
  const { can } = useSession();
  const toast = useToast();
  const client = useQueryClient();
  const [action, setAction] = useState<'replay' | 'discard' | null>(null);
  const key = useRef(newId());
  const resolve = useMutation({
    mutationFn: (note: string) =>
      action === 'replay'
        ? api.security.replayDeadLetter({
            params: { deadLetterId: row.id },
            body: { note },
            idempotencyKey: key.current,
          })
        : api.security.discardDeadLetter({ params: { deadLetterId: row.id }, body: { note } }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ['admin', 'system'] });
      void client.invalidateQueries({ queryKey: systemKeys.overview });
      toast.show({ message: s('deadDone'), variant: 'success' });
      setAction(null);
      onClose();
    },
    onError: (error) => {
      if (error instanceof ApiError) key.current = newId();
    },
  });
  const refused = noReplayReason(row.queue);
  const mayAct = can('platform.infra.manage');
  return (
    <Sheet open onClose={onClose} variant="side" title={s('deadTitle')} testId="app-dead-letter-detail">
      <div className="grid gap-4">
        <Facts
          rows={[
            [s('queue'), <span key="queue" className="type-mono-md">{row.queue}</span>],
            [s('status'), <Badge key="status" variant={DEAD_VARIANT[row.status]} label={word(s, 'dead_', row.status)} />],
            [s('deadCreated'), format.date(row.createdAt, 'dateTime')],
            [s('attempts'), row.attempts],
            [
              s('deadEntity'),
              row.entityType ? (
                <span key="entity" title={row.entityId ?? undefined}>
                  {row.entityType} {row.entityId ? shortId(row.entityId) : ''}
                </span>
              ) : (
                '—'
              ),
            ],
            [
              s('deadError'),
              <span key="error" className="type-mono-md break-all">
                {[row.errorCode, row.errorMessage].filter(Boolean).join(': ') || '—'}
              </span>,
            ],
            ...(row.resolvedAt
              ? ([
                  [
                    word(s, 'dead_', row.status),
                    s('deadResolved', {
                      name: row.resolvedBy?.displayName ?? '—',
                      at: format.date(row.resolvedAt, 'dateTime'),
                      note: row.resolutionNote ?? '',
                    }),
                  ],
                ] as const)
              : []),
          ]}
        />
        {row.status === 'OPEN' &&
          (mayAct ? (
            <div className="grid gap-2">
              {refused && <p className="text-body-sm text-fg-muted">{s(refused)}</p>}
              <div className="flex flex-wrap gap-2">
                {!refused && <Button variant="primary" label={s('deadReplay')} onClick={() => setAction('replay')} />}
                <Button variant="secondary" label={s('deadDiscard')} onClick={() => setAction('discard')} />
              </div>
            </div>
          ) : (
            <p className="text-body-sm text-fg-muted">{s('notAllowedToAct')}</p>
          ))}
      </div>
      {action && (
        <NoteDialog
          title={s(action === 'replay' ? 'deadReplayTitle' : 'deadDiscardTitle')}
          body={s(action === 'replay' ? 'deadReplayBody' : 'deadDiscardBody')}
          label={s('deadNote')}
          helper={s('deadNoteHelper')}
          confirmLabel={s(action === 'replay' ? 'deadReplay' : 'deadDiscard')}
          danger={action === 'discard'}
          loading={resolve.isPending}
          error={resolve.error}
          onConfirm={(note) => resolve.mutate(note)}
          onClose={() => {
            resolve.reset();
            setAction(null);
          }}
          testId="app-dead-letter-dialog"
        />
      )}
    </Sheet>
  );
}
