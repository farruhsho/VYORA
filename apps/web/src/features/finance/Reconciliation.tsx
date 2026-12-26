'use client';

import type {
  FinanceReconciliationItem,
  FinanceReconciliationRun,
  ReconciliationItemStatus,
} from '@platform/contracts';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { PageHeader } from '@/components/shell/StaffShell';
import { Badge } from '@/components/ui/Badge';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { RadioGroup } from '@/components/ui/Choice';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { Dialog } from '@/components/ui/Dialog';
import { ErrorState } from '@/components/ui/ErrorState';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { CursorPager } from '@/components/ui/Pagination';
import { Select } from '@/components/ui/Select';
import { Tabs } from '@/components/ui/Tabs';
import { useToast } from '@/components/ui/Toast';
import { useReauth, visibleError } from '@/features/account/useReauth';
import { useI18n } from '@/i18n/provider';
import { describeError } from '@/lib/api/errors';
import { useSession } from '@/lib/session/provider';
import { newId } from '@/lib/utils/id';
import { useCursorPages } from '@/lib/utils/useCursorPages';
import { useUrlFilters } from '@/lib/utils/useUrlFilters';
import { api, financeKeys } from './api';
import { WalletHealthBlock } from './OwnerOverview';
import { financeWord } from './text';
import { useFinanceText } from './useFinanceText';

const FILTERS = ['tab', 'status'] as const;
const ITEM_VARIANT = { OPEN: 'warning', RESOLVED: 'success', ACCEPTED: 'neutral' } as const;
const RUN_VARIANT = { RUNNING: 'info', SUCCEEDED: 'success', FAILED: 'danger' } as const;

/** Differences between sources of the same money (BR-358, BR-892). Closing one changes no money. */
export function Reconciliation() {
  const f = useFinanceText();
  const { can } = useSession();
  const { values, set } = useUrlFilters(FILTERS);
  const tab = values.tab === 'runs' ? 'runs' : 'items';
  const manage = can('finance.reconciliation.manage');
  return (
    <>
      <PageHeader
        title={f('reconciliationTitle')}
        body={f('reconciliationBody')}
        actions={manage ? <StartCheck /> : undefined}
      />
      <div className="mb-4">
        <Banner variant="info" body={f('recNotConnected')} live={false} />
      </div>
      <Tabs
        label={f('reconciliationTitle')}
        value={tab}
        onChange={(next) => set({ tab: next === 'items' ? '' : next })}
        variant="pill"
        items={[
          { id: 'items', label: f('recItems') },
          { id: 'runs', label: f('recRuns') },
        ]}
      >
        <div className="mt-4">
          {tab === 'items' ? (
            <Items
              status={(values.status || 'OPEN') as ReconciliationItemStatus}
              onStatus={(status) => set({ status: status === 'OPEN' ? '' : status })}
              manage={manage}
            />
          ) : (
            <Runs />
          )}
        </div>
      </Tabs>
      <div className="mt-8">
        <WalletHealthBlock />
      </div>
    </>
  );
}

function StartCheck() {
  const f = useFinanceText();
  const { t } = useI18n();
  const toast = useToast();
  const client = useQueryClient();
  const start = useMutation({
    mutationFn: () =>
      api.finance.startReconciliation({ body: { kind: 'GATEWAY_PAYMENTS' }, idempotencyKey: newId() }),
    onSuccess: async (run) => {
      await client.invalidateQueries({ queryKey: financeKeys.all });
      toast.show({
        variant: 'success',
        message: f('recStarted', { checked: run.checkedCount, mismatches: run.mismatchCount }),
      });
    },
    onError: (error) => toast.show({ variant: 'error', message: describeError(t, error).message }),
  });
  return (
    <Button
      label={f('recStart')}
      iconStart={RefreshCw}
      variant="secondary"
      loading={start.isPending}
      onClick={() => start.mutate()}
      testId="app-reconciliation-start"
    />
  );
}

function Items({
  status,
  onStatus,
  manage,
}: {
  status: ReconciliationItemStatus;
  onStatus: (status: string) => void;
  manage: boolean;
}) {
  const f = useFinanceText();
  const { format } = useI18n();
  const pages = useCursorPages(status);
  const [open, setOpen] = useState<FinanceReconciliationItem | null>(null);
  const items = useQuery({
    queryKey: [...financeKeys.reconciliationItems, status, pages.cursor],
    queryFn: ({ signal }) =>
      api.finance.listReconciliationItems({ query: { status, cursor: pages.cursor } }, { signal }),
    placeholderData: keepPreviousData,
  });
  const difference = (row: FinanceReconciliationItem) =>
    row.differenceMinor === null
      ? f('none')
      : row.currency
        ? format.money({ amountMinor: row.differenceMinor, currency: row.currency })
        : format.number(row.differenceMinor);
  const columns: Column<FinanceReconciliationItem>[] = [
    {
      id: 'seen',
      header: f('recSeen'),
      mono: true,
      width: '11rem',
      cell: (row) => format.date(row.lastSeenAt, 'dateTime'),
    },
    { id: 'kind', header: f('recKind'), cell: (row) => financeWord(f, 'kind_', row.kind) },
    { id: 'issue', header: f('recIssue'), cell: (row) => financeWord(f, 'issue_', row.issue) },
    {
      id: 'entity',
      header: f('recEntity'),
      mono: true,
      cell: (row) => (
        <span className="[overflow-wrap:anywhere]">
          {row.entityType} {row.entityId?.slice(-8) ?? row.providerReference}
        </span>
      ),
    },
    {
      id: 'diff',
      header: f('recDifference'),
      align: 'end',
      cell: (row) => <span className="tabular-nums">{difference(row)}</span>,
    },
    {
      id: 'status',
      header: f('recStatus'),
      cell: (row) => (
        <Badge variant={ITEM_VARIANT[row.status]} label={financeWord(f, 'itemStatus_', row.status)} />
      ),
    },
  ];
  return (
    <>
      <div className="mb-3 w-56">
        <FormField label={f('recStatus')}>
          <Select
            value={status}
            onChange={onStatus}
            options={(['OPEN', 'RESOLVED', 'ACCEPTED'] as const).map((value) => ({
              value,
              label: financeWord(f, 'itemStatus_', value),
            }))}
          />
        </FormField>
      </div>
      <DataTable
        caption={f('recItems')}
        columns={columns}
        rows={items.data?.items}
        rowKey={(row) => row.id}
        rowLabel={(row) => `${financeWord(f, 'issue_', row.issue)} ${row.entityId ?? ''}`}
        onRowOpen={setOpen}
        renderCard={(row) => (
          <span className="grid gap-1">
            <span className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-label-lg">{financeWord(f, 'issue_', row.issue)}</span>
              <Badge variant={ITEM_VARIANT[row.status]} label={financeWord(f, 'itemStatus_', row.status)} />
            </span>
            <span className="text-body-sm text-fg-muted">
              {financeWord(f, 'kind_', row.kind)} · {difference(row)}
            </span>
            <span className="text-caption text-fg-subtle">{format.date(row.lastSeenAt, 'dateTime')}</span>
          </span>
        )}
        loading={items.isFetching}
        error={items.isError ? items.error : undefined}
        onRetry={() => void items.refetch()}
        empty={{
          title: f('recEmptyTitle'),
          body: f('recEmptyBody'),
          variant: status === 'OPEN' ? 'cleared' : 'no-results',
        }}
        footer={
          <CursorPager
            page={pages.page}
            hasPrevious={pages.hasPrevious}
            hasNext={Boolean(items.data?.nextCursor)}
            loading={items.isFetching}
            onPrevious={pages.previous}
            onNext={() => pages.next(items.data?.nextCursor)}
          />
        }
      />
      {open && <ItemDialog item={open} manage={manage} onClose={() => setOpen(null)} />}
    </>
  );
}

function ItemDialog({
  item,
  manage,
  onClose,
}: {
  item: FinanceReconciliationItem;
  manage: boolean;
  onClose: () => void;
}) {
  const f = useFinanceText();
  const { format } = useI18n();
  const toast = useToast();
  const client = useQueryClient();
  const { confirmed, dialog } = useReauth();
  const [status, setStatus] = useState<'RESOLVED' | 'ACCEPTED'>('RESOLVED');
  const [resolution, setResolution] = useState('');
  const [checked, setChecked] = useState(false);
  const resolve = useMutation({
    mutationFn: () =>
      confirmed(() =>
        api.finance.resolveReconciliationItem({
          params: { itemId: item.id },
          body: { status, resolution: resolution.trim() },
        }),
      ),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: financeKeys.all });
      toast.show({ variant: 'success', message: f('recResolveDone') });
      onClose();
    },
  });
  const ok = resolution.trim().length >= 10;
  const canResolve = manage && item.status === 'OPEN';
  const rows: [string, string][] = [
    [f('recKind'), financeWord(f, 'kind_', item.kind)],
    [f('recIssue'), financeWord(f, 'issue_', item.issue)],
    [f('recEntity'), `${item.entityType} ${item.entityId ?? item.providerReference ?? ''}`],
    [f('recExpected'), JSON.stringify(item.expected ?? {})],
    [f('recActual'), JSON.stringify(item.actual ?? {})],
    [f('recSeen'), format.date(item.lastSeenAt, 'dateTime')],
    ...(item.resolution
      ? ([
          [f('recResolution'), item.resolution],
          [f('recResolvedBy'), item.resolvedBy?.displayName ?? f('none')],
        ] as [string, string][])
      : []),
  ];
  return (
    <>
      <Dialog
        open
        onClose={onClose}
        dismissible={!resolve.isPending}
        title={canResolve ? f('recResolveTitle') : financeWord(f, 'issue_', item.issue)}
        description={canResolve ? f('recResolveBody') : undefined}
        testId="app-reconciliation-item"
        secondaryAction={{ label: f('cancel'), onClick: onClose }}
        primaryAction={
          canResolve
            ? {
                label: f('recResolve'),
                loading: resolve.isPending,
                onClick: () => {
                  setChecked(true);
                  if (ok) resolve.mutate();
                },
              }
            : undefined
        }
      >
        <div className="grid gap-4">
          <dl className="grid gap-x-4 gap-y-1 text-body-sm sm:grid-cols-[minmax(8rem,auto)_1fr]">
            {rows.map(([label, value]) => (
              <div key={label} className="contents">
                <dt className="text-fg-muted">{label}</dt>
                <dd className="font-mono [overflow-wrap:anywhere]">{value}</dd>
              </div>
            ))}
          </dl>
          {canResolve && (
            <>
              <RadioGroup
                label={f('recStatus')}
                value={status}
                onChange={(next) => setStatus(next as 'RESOLVED' | 'ACCEPTED')}
                options={[
                  { value: 'RESOLVED', label: f('recResolved') },
                  { value: 'ACCEPTED', label: f('recAccepted') },
                ]}
              />
              <FormField
                label={f('recResolution')}
                required
                helper={f('recResolutionHelp')}
                error={checked && !ok ? f('recResolutionHelp') : undefined}
              >
                <Input
                  value={resolution}
                  onChange={setResolution}
                  multiline
                  maxLength={1000}
                  testId="app-resolution"
                />
              </FormField>
              {resolve.isError && visibleError(resolve.error) !== null && (
                <ErrorState error={resolve.error} compact />
              )}
            </>
          )}
        </div>
      </Dialog>
      {dialog}
    </>
  );
}

function Runs() {
  const f = useFinanceText();
  const { format } = useI18n();
  const pages = useCursorPages('runs');
  const runs = useQuery({
    queryKey: [...financeKeys.reconciliationRuns, pages.cursor],
    queryFn: ({ signal }) =>
      api.finance.listReconciliationRuns({ query: { cursor: pages.cursor } }, { signal }),
    placeholderData: keepPreviousData,
  });
  const columns: Column<FinanceReconciliationRun>[] = [
    {
      id: 'started',
      header: f('recStartedAt'),
      mono: true,
      width: '11rem',
      cell: (row) => format.date(row.startedAt, 'dateTime'),
    },
    { id: 'kind', header: f('recKind'), cell: (row) => financeWord(f, 'kind_', row.kind) },
    { id: 'checked', header: f('recChecked'), align: 'end', cell: (row) => format.number(row.checkedCount) },
    {
      id: 'mismatches',
      header: f('recMismatches'),
      align: 'end',
      cell: (row) => format.number(row.mismatchCount),
    },
    {
      id: 'status',
      header: f('recStatus'),
      cell: (row) => (
        <Badge variant={RUN_VARIANT[row.status]} label={financeWord(f, 'runStatus_', row.status)} />
      ),
    },
  ];
  return (
    <DataTable
      caption={f('recRuns')}
      columns={columns}
      rows={runs.data?.items}
      rowKey={(row) => row.id}
      rowLabel={(row) => `${financeWord(f, 'kind_', row.kind)} ${row.startedAt}`}
      renderCard={(row) => (
        <span className="grid gap-1">
          <span className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-label-lg">{financeWord(f, 'kind_', row.kind)}</span>
            <Badge variant={RUN_VARIANT[row.status]} label={financeWord(f, 'runStatus_', row.status)} />
          </span>
          <span className="text-body-sm text-fg-muted">
            {f('recChecked')}: {format.number(row.checkedCount)} · {f('recMismatches')}:{' '}
            {format.number(row.mismatchCount)}
          </span>
          <span className="text-caption text-fg-subtle">{format.date(row.startedAt, 'dateTime')}</span>
        </span>
      )}
      loading={runs.isFetching}
      error={runs.isError ? runs.error : undefined}
      onRetry={() => void runs.refetch()}
      empty={{ title: f('recRunsEmpty'), body: f('recEmptyBody'), variant: 'first-use' }}
      footer={
        <CursorPager
          page={pages.page}
          hasPrevious={pages.hasPrevious}
          hasNext={Boolean(runs.data?.nextCursor)}
          loading={runs.isFetching}
          onPrevious={pages.previous}
          onNext={() => pages.next(runs.data?.nextCursor)}
        />
      }
    />
  );
}
