'use client';

import type { AdminApproval, ApprovalStatus } from '@platform/contracts';
import { adminRoutes } from '@platform/contracts/dist/routes/admin.routes';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { PageHeader } from '@/components/shell/StaffShell';
import { Badge, type BadgeVariant } from '@/components/ui/Badge';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { Dialog } from '@/components/ui/Dialog';
import { ErrorState } from '@/components/ui/ErrorState';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { CursorPager } from '@/components/ui/Pagination';
import { LoadingRegion, Skeleton } from '@/components/ui/Skeleton';
import { Tabs } from '@/components/ui/Tabs';
import { useToast } from '@/components/ui/Toast';
import { useReauth, visibleError } from '@/features/account/useReauth';
import { useI18n } from '@/i18n/provider';
import { apiFor } from '@/lib/api/client';
import { newId } from '@/lib/utils/id';
import { useCursorPages } from '@/lib/utils/useCursorPages';
import { useUrlFilters } from '@/lib/utils/useUrlFilters';
import { financeKeys } from './api';
import { financeWord } from './text';
import { useFinanceText } from './useFinanceText';

const api = apiFor({ admin: adminRoutes });
const VIEWS = ['TO_DECIDE', 'MINE', 'ALL'] as const;
const STATUS_VARIANT: Record<ApprovalStatus, BadgeVariant> = {
  PENDING: 'warning',
  APPROVED: 'info',
  REJECTED: 'danger',
  EXPIRED: 'neutral',
  EXECUTED: 'success',
  FAILED: 'danger',
  CANCELLED: 'neutral',
};

/** Four eyes (BR-853): requests that wait for a second person, decided with a fresh confirmation and audited. */
export function Approvals() {
  const f = useFinanceText();
  const { format } = useI18n();
  const { values, set } = useUrlFilters(['view'] as const);
  const view = (VIEWS as readonly string[]).includes(values.view) ? (values.view as (typeof VIEWS)[number]) : 'TO_DECIDE';
  const pages = useCursorPages(view);
  const [open, setOpen] = useState<string | null>(null);
  const list = useQuery({
    queryKey: [...financeKeys.approvals, view, pages.cursor],
    queryFn: ({ signal }) => api.admin.listApprovals({ query: { view, cursor: pages.cursor } }, { signal }),
    placeholderData: keepPreviousData,
  });
  const status = (row: AdminApproval) => (
    <Badge variant={STATUS_VARIANT[row.status]} label={financeWord(f, 'apprStatus_', row.status)} />
  );
  const columns: Column<AdminApproval>[] = [
    { id: 'when', header: f('apprWhen'), mono: true, width: '11rem', cell: (row) => format.date(row.createdAt, 'dateTime') },
    {
      id: 'action',
      header: f('apprAction'),
      cell: (row) => (
        <span className="grid">
          <span>{financeWord(f, 'action_', row.action)}</span>
          <span className="text-body-sm text-fg-muted [overflow-wrap:anywhere]">{row.summary}</span>
        </span>
      ),
    },
    { id: 'target', header: f('apprTarget'), cell: (row) => <bdi>{row.targetUser?.displayName ?? f('none')}</bdi> },
    { id: 'by', header: f('apprRequestedBy'), cell: (row) => <bdi>{row.requestedBy.displayName}</bdi> },
    { id: 'expires', header: f('apprExpires'), mono: true, cell: (row) => format.date(row.expiresAt, 'dateTime') },
    { id: 'status', header: f('apprStatus'), cell: status },
  ];
  return (
    <>
      <PageHeader title={f('approvalsTitle')} body={f('approvalsBody')} />
      <Tabs
        label={f('approvalsTitle')}
        value={view}
        variant="pill"
        onChange={(next) => set({ view: next === 'TO_DECIDE' ? '' : next })}
        items={VIEWS.map((id) => ({ id, label: f(`apprView_${id}`) }))}
      >
        <div className="mt-4">
          <DataTable
            caption={f('approvalsTitle')}
            columns={columns}
            rows={list.data?.items}
            rowKey={(row) => row.id}
            rowLabel={(row) => `${financeWord(f, 'action_', row.action)} ${row.summary}`}
            onRowOpen={(row) => setOpen(row.id)}
            renderCard={(row) => (
              <span className="grid gap-1">
                <span className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-label-lg">{financeWord(f, 'action_', row.action)}</span>
                  {status(row)}
                </span>
                <span className="text-body-sm text-fg-muted [overflow-wrap:anywhere]">{row.summary}</span>
                <span className="text-caption text-fg-subtle">
                  <bdi>{row.requestedBy.displayName}</bdi> · {format.date(row.createdAt, 'dateTime')}
                </span>
              </span>
            )}
            loading={list.isFetching}
            error={list.isError ? list.error : undefined}
            onRetry={() => void list.refetch()}
            empty={{ title: f('apprEmptyTitle'), body: f('apprEmptyBody'), variant: view === 'TO_DECIDE' ? 'cleared' : 'first-use' }}
            footer={
              <CursorPager
                page={pages.page}
                hasPrevious={pages.hasPrevious}
                hasNext={Boolean(list.data?.nextCursor)}
                loading={list.isFetching}
                onPrevious={pages.previous}
                onNext={() => pages.next(list.data?.nextCursor)}
              />
            }
          />
        </div>
      </Tabs>
      {open && <ApprovalDialog id={open} onClose={() => setOpen(null)} />}
    </>
  );
}

function ApprovalDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const f = useFinanceText();
  const { format } = useI18n();
  const toast = useToast();
  const client = useQueryClient();
  const { confirmed, dialog } = useReauth();
  const key = useRef(newId());
  const [note, setNote] = useState('');
  const [rejecting, setRejecting] = useState(false);
  const detail = useQuery({
    queryKey: [...financeKeys.approvals, 'detail', id],
    queryFn: ({ signal }) => api.admin.getApproval({ params: { approvalId: id } }, { signal }),
  });
  const done = async (message: string) => {
    await client.invalidateQueries({ queryKey: financeKeys.approvals });
    toast.show({ variant: 'success', message });
    onClose();
  };
  const decide = useMutation({
    mutationFn: (decision: 'APPROVE' | 'REJECT') =>
      confirmed(() =>
        api.admin.decideApproval({
          params: { approvalId: id },
          body: decision === 'APPROVE' ? { decision, note: note.trim() || undefined } : { decision, note: note.trim() },
          idempotencyKey: key.current,
        }),
      ),
    onSuccess: () => done(f('apprDecided')),
  });
  const cancel = useMutation({
    mutationFn: () => api.admin.cancelApproval({ params: { approvalId: id } }),
    onSuccess: () => done(f('apprCancelled')),
  });
  const data = detail.data;
  const decidable = data !== undefined && data.status === 'PENDING' && data.blockedBy === null;
  const own = data?.blockedBy === 'OWN_REQUEST';
  const noteOk = !rejecting || note.trim().length >= 10;
  const busy = decide.isPending || cancel.isPending;
  return (
    <>
      <Dialog
        open
        onClose={onClose}
        dismissible={!busy}
        size="lg"
        title={data ? financeWord(f, 'action_', data.action) : f('apprDetail')}
        description={data?.summary}
        testId="app-approval"
        secondaryAction={
          decidable
            ? {
                label: f('apprReject'),
                variant: 'danger',
                loading: decide.isPending && decide.variables === 'REJECT',
                disabled: busy,
                onClick: () => {
                  setRejecting(true);
                  if (note.trim().length >= 10) decide.mutate('REJECT');
                },
              }
            : own && data?.status === 'PENDING'
              ? { label: f('apprCancel'), loading: cancel.isPending, onClick: () => cancel.mutate() }
              : { label: f('cancel'), onClick: onClose }
        }
        primaryAction={
          decidable
            ? {
                label: f('apprApprove'),
                loading: decide.isPending && decide.variables === 'APPROVE',
                disabled: busy,
                onClick: () => decide.mutate('APPROVE'),
              }
            : undefined
        }
      >
        {detail.isError ? (
          <ErrorState error={detail.error} compact onRetry={() => void detail.refetch()} />
        ) : !data ? (
          <LoadingRegion className="grid gap-2">
            <Skeleton shape="row" />
            <Skeleton shape="row" />
          </LoadingRegion>
        ) : (
          <div className="grid gap-4">
            <dl className="grid gap-x-4 gap-y-1 text-body-sm sm:grid-cols-[minmax(8rem,auto)_1fr]">
              {(
                [
                  [f('apprStatus'), financeWord(f, 'apprStatus_', data.status)],
                  [f('apprTarget'), data.targetUser?.displayName ?? f('none')],
                  [f('apprRequestedBy'), data.requestedBy.displayName],
                  [f('apprReason'), data.requestReason],
                  [f('apprWhen'), format.date(data.createdAt, 'dateTime')],
                  [f('apprExpires'), format.date(data.expiresAt, 'dateTime')],
                  ...(data.decidedBy ? [[f('apprDecidedBy'), `${data.decidedBy.displayName} · ${data.decisionNote ?? ''}`]] : []),
                ] as [string, string][]
              ).map(([label, value]) => (
                <div key={label} className="contents">
                  <dt className="text-fg-muted">{label}</dt>
                  <dd className="[overflow-wrap:anywhere]">{value}</dd>
                </div>
              ))}
            </dl>
            {data.changes.length > 0 && (
              <div>
                <p className="mb-1 text-label-lg">{f('apprPayload')}</p>
                <ul className="grid gap-1 text-body-sm">
                  {data.changes.map((change, index) => (
                    <li key={index} className="font-mono [overflow-wrap:anywhere]">
                      {JSON.stringify(change)}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {own && <p className="text-body-sm text-fg-muted">{f('apprOwn')}</p>}
            {decidable && (
              <FormField
                label={f('apprNote')}
                required={rejecting}
                helper={f('apprNoteHelp')}
                error={!noteOk ? f('recResolutionHelp') : undefined}
              >
                <Input value={note} onChange={setNote} multiline maxLength={1000} />
              </FormField>
            )}
            {decide.isError && visibleError(decide.error) !== null && <ErrorState error={decide.error} compact />}
            {cancel.isError && <ErrorState error={cancel.error} compact />}
          </div>
        )}
      </Dialog>
      {dialog}
    </>
  );
}
