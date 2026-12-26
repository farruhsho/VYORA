'use client';

import type { AdminDataRequest, AdminResolveDataRequestRequest } from '@platform/contracts';
import { DataRequestStatusSchema, DataRequestTypeSchema } from '@platform/contracts/dist/generated/enums';
import { adminRoutes } from '@platform/contracts/dist/routes/admin.routes';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { PageHeader } from '@/components/shell/StaffShell';
import { Badge, type BadgeVariant } from '@/components/ui/Badge';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { Dialog } from '@/components/ui/Dialog';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { CursorPager } from '@/components/ui/Pagination';
import { Select } from '@/components/ui/Select';
import { Sheet } from '@/components/ui/Sheet';
import { Failure, useOwnerChange } from '@/features/economy/parts';
import { shortId } from '@/features/audit/labels';
import { useI18n } from '@/i18n/provider';
import type { MessageKey } from '@/i18n/messages';
import { apiFor } from '@/lib/api/client';
import { useCursorPages } from '@/lib/utils/useCursorPages';
import { useUrlFilters } from '@/lib/utils/useUrlFilters';

const api = apiFor({ admin: adminRoutes });
const KEY = ['admin', 'data-requests'] as const;

type Request = AdminDataRequest;
type Decision = AdminResolveDataRequestRequest['decision'];
type Status = Request['status'];
type Type = Request['type'];

const OPEN: readonly Status[] = ['PENDING', 'PROCESSING'];
const STATUS_TONE: Record<Status, BadgeVariant> = {
  PENDING: 'warning',
  PROCESSING: 'info',
  COMPLETED: 'success',
  REJECTED: 'danger',
  CANCELLED: 'neutral',
};
const DAY_MS = 24 * 60 * 60 * 1000;
const NOTES_MIN = 10;
const NOTES_MAX = 1000;

const isOpen = (request: Request) => OPEN.includes(request.status);

/** Overdue, due within three days, or nothing. A closed request is never late. */
function urgency(request: Request, now: number): 'overdue' | 'soon' | null {
  if (!isOpen(request)) return null;
  const left = new Date(request.dueAt).getTime() - now;
  return left < 0 ? 'overdue' : left < 3 * DAY_MS ? 'soon' : null;
}

/**
 * What staff may do with a request, as the API allows it: a copy and a deletion are finished only by their jobs, so they
 * can be restarted; a correction is done by hand and closed here; a deletion cannot be refused (only its owner can
 * restore the account).
 */
export function decisionsFor(request: Pick<Request, 'type' | 'status'>): Decision[] {
  if (!OPEN.includes(request.status)) return [];
  if (request.type === 'CORRECTION') return ['COMPLETE', 'REJECT'];
  if (request.type === 'EXPORT') return ['RETRY', 'REJECT'];
  return ['RETRY'];
}

/** A33. Privacy requests and their legal due dates (NFR-PRIV-06). Owner only. */
export function PrivacyRequests() {
  const { t, format } = useI18n();
  const { values, set } = useUrlFilters(['type', 'status']);
  const pages = useCursorPages(JSON.stringify(values));
  // The default view is what needs work: the open requests, the nearest due date first.
  const status: Status[] | undefined =
    values.status === 'all'
      ? undefined
      : DataRequestStatusSchema.safeParse(values.status).success
        ? [values.status as Status]
        : [...OPEN];
  const type = DataRequestTypeSchema.safeParse(values.type).success ? (values.type as Type) : undefined;
  const query = useQuery({
    queryKey: [...KEY, values, pages.cursor],
    queryFn: ({ signal }) =>
      api.admin.listDataRequests(
        { query: { type, status, sort: 'dueAt', cursor: pages.cursor } },
        { signal },
      ),
    placeholderData: keepPreviousData,
  });
  const [open, setOpen] = useState<Request | null>(null);
  const [now] = useState(() => Date.now());
  const filtered = Boolean(values.type || values.status);
  const typeText = (value: Type) => t(`staff.privacyType_${value}` as MessageKey);
  const statusText = (value: Status) => t(`staff.privacyStatus_${value}` as MessageKey);
  const person = (request: Request) =>
    request.user.displayName || t('staff.privacyUnknownPerson', { id: shortId(request.user.id) });

  const due = (request: Request) => {
    const late = urgency(request, now);
    return (
      <span className="grid gap-1">
        <span className={late === 'overdue' ? 'text-danger' : undefined}>
          {format.date(request.dueAt, 'dateTime')}
        </span>
        {late && (
          <span>
            <Badge
              variant={late === 'overdue' ? 'danger' : 'warning'}
              label={t(late === 'overdue' ? 'staff.privacyOverdue' : 'staff.privacyDueSoon')}
            />
          </span>
        )}
      </span>
    );
  };

  const columns: Column<Request>[] = [
    {
      id: 'person',
      header: t('staff.privacyPerson'),
      cell: (row) => (
        <span className="grid gap-1">
          <bdi>{person(row)}</bdi>
          {row.user.isTestAccount && (
            <span>
              <Badge variant="neutral" label={t('staff.privacyTestAccount')} />
            </span>
          )}
        </span>
      ),
    },
    { id: 'type', header: t('staff.privacyType'), cell: (row) => typeText(row.type) },
    {
      id: 'status',
      header: t('staff.privacyStatus'),
      cell: (row) => <Badge variant={STATUS_TONE[row.status]} label={statusText(row.status)} />,
    },
    { id: 'due', header: t('staff.privacyDue'), cell: due },
    {
      id: 'requested',
      header: t('staff.privacyRequested'),
      cell: (row) => <span className="whitespace-nowrap">{format.date(row.requestedAt, 'dateTime')}</span>,
    },
    { id: 'handled', header: t('staff.privacyHandledBy'), cell: (row) => row.handledBy?.displayName },
  ];

  const card = (row: Request) => (
    <span className="grid gap-1">
      <span className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-label-lg">{typeText(row.type)}</span>
        <Badge variant={STATUS_TONE[row.status]} label={statusText(row.status)} />
      </span>
      <span className="text-body-sm text-fg-muted">
        <bdi>{person(row)}</bdi>
      </span>
      <span className="text-caption text-fg-muted">
        {t('staff.privacyDue')}: {due(row)}
      </span>
    </span>
  );

  return (
    <>
      <PageHeader title={t('staff.privacyTitle')} body={t('staff.privacyBody')} bodyVisible />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="w-full sm:w-64">
          <Select
            ariaLabel={t('staff.privacyFilterStatus')}
            value={values.status}
            onChange={(next) => set({ status: next })}
            options={[
              { value: '', label: t('staff.privacyStatusOpen') },
              { value: 'all', label: t('staff.privacyStatusAll') },
              ...DataRequestStatusSchema.options.map((value) => ({ value, label: statusText(value) })),
            ]}
            testId="app-privacy-status"
          />
        </div>
        <div className="w-full sm:w-56">
          <Select
            ariaLabel={t('staff.privacyFilterType')}
            value={values.type}
            onChange={(next) => set({ type: next })}
            options={[
              { value: '', label: t('staff.privacyFilterTypeAll') },
              ...DataRequestTypeSchema.options.map((value) => ({ value, label: typeText(value) })),
            ]}
          />
        </div>
        {filtered && (
          <Button
            variant="ghost"
            label={t('staff.clearFilters')}
            onClick={() => set({ type: '', status: '' })}
          />
        )}
      </div>
      <DataTable
        caption={t('staff.privacyTitle')}
        columns={columns}
        rows={query.data?.items}
        rowKey={(row) => row.id}
        rowLabel={(row) => `${typeText(row.type)}, ${person(row)}`}
        onRowOpen={setOpen}
        renderCard={card}
        loading={query.isFetching}
        error={query.isError ? query.error : undefined}
        onRetry={() => void query.refetch()}
        empty={{
          title: t('staff.privacyEmptyTitle'),
          body: t(filtered ? 'staff.privacyEmptyFilteredBody' : 'staff.privacyEmptyOpenBody'),
          variant: filtered ? 'no-results' : 'cleared',
          action: filtered
            ? {
                label: t('staff.clearFilters'),
                variant: 'secondary',
                onClick: () => set({ type: '', status: '' }),
              }
            : undefined,
        }}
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
      {open && (
        <RequestDetail
          request={open}
          onClose={() => setOpen(null)}
          onChanged={(next) => setOpen(next)}
          typeText={typeText}
          statusText={statusText}
          person={person}
          due={due}
        />
      )}
    </>
  );
}

function RequestDetail({
  request,
  onClose,
  onChanged,
  typeText,
  statusText,
  person,
  due,
}: {
  request: Request;
  onClose: () => void;
  onChanged: (request: Request) => void;
  typeText: (type: Type) => string;
  statusText: (status: Status) => string;
  person: (request: Request) => string;
  due: (request: Request) => ReactNode;
}) {
  const { t, format } = useI18n();
  const [decision, setDecision] = useState<Decision | null>(null);
  const [notes, setNotes] = useState('');
  const change = useOwnerChange({
    run: (body: AdminResolveDataRequestRequest) =>
      api.admin.resolveDataRequest({ params: { requestId: request.id }, body }),
    invalidate: KEY,
    done: (_, body) => t(`staff.privacyDone${body.decision}` as MessageKey),
  });
  const decisions = decisionsFor(request);
  const ready = notes.trim().length >= NOTES_MIN;
  const start = (next: Decision) => {
    setNotes('');
    change.mutation.reset();
    setDecision(next);
  };
  const confirm = () => {
    if (!decision || !ready) return;
    change.mutation.mutate(
      { decision, notes: notes.trim() },
      {
        onSuccess: (updated) => {
          setDecision(null);
          onChanged(updated);
        },
      },
    );
  };
  return (
    <Sheet
      open
      onClose={onClose}
      variant="side"
      title={t('staff.privacyDetailTitle', { type: typeText(request.type), name: person(request) })}
      testId="app-privacy-detail"
    >
      <div className="grid gap-6">
        <dl className="grid gap-x-4 gap-y-2 text-body-sm sm:grid-cols-[minmax(7rem,auto)_1fr]">
          <dt className="text-fg-muted">{t('staff.privacyStatus')}</dt>
          <dd>
            <Badge variant={STATUS_TONE[request.status]} label={statusText(request.status)} />
          </dd>
          <dt className="text-fg-muted">{t('staff.privacyPerson')}</dt>
          <dd>
            <bdi>{person(request)}</bdi>
            {request.user.isTestAccount && (
              <span className="text-fg-muted">{` (${t('staff.privacyTestAccount')})`}</span>
            )}
          </dd>
          <dt className="text-fg-muted">{t('staff.privacyPersonId')}</dt>
          <dd className="type-mono-md break-all">{request.user.id}</dd>
          <dt className="text-fg-muted">{t('staff.privacyRequested')}</dt>
          <dd>{format.date(request.requestedAt, 'dateTime')}</dd>
          <dt className="text-fg-muted">{t('staff.privacyDue')}</dt>
          <dd>{due(request)}</dd>
          {request.completedAt && (
            <>
              <dt className="text-fg-muted">{t('staff.privacyCompleted')}</dt>
              <dd>{format.date(request.completedAt, 'dateTime')}</dd>
            </>
          )}
          <dt className="text-fg-muted">{t('staff.privacyHandledBy')}</dt>
          <dd>{request.handledBy?.displayName ?? t('common.none')}</dd>
          <dt className="text-fg-muted">{t('staff.privacyNotes')}</dt>
          <dd className="whitespace-pre-wrap">{request.notes ?? t('common.none')}</dd>
        </dl>
        {decisions.length > 0 ? (
          <div className="grid gap-3">
            <p className="text-body-sm text-fg-muted">{t('staff.privacyHowItWorks')}</p>
            {request.type === 'DELETION' && <Banner variant="info" body={t('staff.privacyDeletionNote')} />}
            <div className="flex flex-wrap gap-3">
              {decisions.map((next) => (
                <Button
                  key={next}
                  variant={next === 'REJECT' ? 'danger' : 'secondary'}
                  label={t(`staff.privacyAction${next}` as MessageKey)}
                  onClick={() => start(next)}
                  testId={`app-privacy-${next.toLowerCase()}`}
                />
              ))}
            </div>
          </div>
        ) : (
          <p className="text-body-sm text-fg-muted">{t('staff.privacyClosed')}</p>
        )}
      </div>
      {decision && (
        <Dialog
          open
          onClose={() => setDecision(null)}
          dismissible={!change.mutation.isPending}
          size="sm"
          title={t(`staff.privacyConfirm${decision}` as MessageKey)}
          description={t(`staff.privacyConfirmBody${decision}` as MessageKey)}
          secondaryAction={{
            label: t('common.cancel'),
            onClick: () => setDecision(null),
            disabled: change.mutation.isPending,
          }}
          primaryAction={{
            label: t(`staff.privacyAction${decision}` as MessageKey),
            variant: decision === 'REJECT' ? 'danger' : 'primary',
            disabled: !ready,
            loading: change.mutation.isPending,
            onClick: confirm,
          }}
          testId="app-privacy-confirm"
        >
          <div className="grid gap-3">
            <FormField
              label={t('staff.privacyNotesLabel')}
              required
              helper={t('staff.privacyNotesHelper', { n: NOTES_MIN })}
              counter={{ current: notes.length, max: NOTES_MAX }}
            >
              <Input multiline value={notes} onChange={setNotes} maxLength={NOTES_MAX} />
            </FormField>
            <Failure error={change.failure} explain={{ INVALID_STATE: t('staff.privacyInvalidState') }} />
          </div>
        </Dialog>
      )}
      {change.dialog}
    </Sheet>
  );
}
