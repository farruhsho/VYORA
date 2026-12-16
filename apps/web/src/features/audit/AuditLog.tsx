'use client';

import type { AdminAuditRecord } from '@platform/contracts';
import { adminRoutes } from '@platform/contracts/dist/routes/admin.routes';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Badge, type BadgeVariant } from '@/components/ui/Badge';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { CursorPager } from '@/components/ui/Pagination';
import { SearchBar } from '@/components/ui/SearchBar';
import { Select } from '@/components/ui/Select';
import { PageHeader } from '@/components/shell/StaffShell';
import { useI18n } from '@/i18n/provider';
import { apiFor } from '@/lib/api/client';
import { useCursorPages } from '@/lib/utils/useCursorPages';
import { useUrlFilters } from '@/lib/utils/useUrlFilters';

const api = apiFor({ admin: adminRoutes });

type Result = AdminAuditRecord['result'];
const RESULT: Record<
  Result,
  { variant: BadgeVariant; text: 'staff.success' | 'staff.denied' | 'staff.failed' }
> = {
  SUCCESS: { variant: 'success', text: 'staff.success' },
  DENIED: { variant: 'warning', text: 'staff.denied' },
  FAILED: { variant: 'danger', text: 'staff.failed' },
};
const isResult = (value: string): value is Result => value in RESULT;

/** A31. Read only: the log has no edit and no delete anywhere in the product. */
export function AuditLog() {
  const { t, format } = useI18n();
  const { values, set } = useUrlFilters(['action', 'result', 'requestId']);
  const pages = useCursorPages(JSON.stringify(values));
  const query = useQuery({
    queryKey: ['admin', 'audit', values, pages.cursor],
    queryFn: ({ signal }) =>
      api.admin.listAuditLogs(
        {
          query: {
            action: values.action || undefined,
            result: isResult(values.result) ? values.result : undefined,
            requestId: values.requestId || undefined,
            cursor: pages.cursor,
          },
        },
        { signal },
      ),
    placeholderData: keepPreviousData,
  });
  const filtered = Object.values(values).some(Boolean);

  const columns: Column<AdminAuditRecord>[] = [
    {
      id: 'time',
      header: t('staff.time'),
      mono: true,
      cell: (row) => format.date(row.occurredAt, 'dateTime'),
    },
    {
      id: 'actor',
      header: t('staff.actor'),
      cell: (row) => (
        <>
          <bdi>
            {row.actor.displayName ?? (row.actor.type === 'SYSTEM' ? t('staff.systemActor') : row.actor.type)}
          </bdi>
          {row.actor.roles.length > 0 && (
            <span className="block text-caption text-fg-subtle">{row.actor.roles.join(', ')}</span>
          )}
        </>
      ),
    },
    { id: 'action', header: t('staff.action'), mono: true, cell: (row) => row.action },
    {
      id: 'entity',
      header: t('staff.entity'),
      mono: true,
      cell: (row) => (row.entityId ? `${row.entityType} ${row.entityId}` : row.entityType),
    },
    {
      id: 'result',
      header: t('staff.result'),
      cell: (row) => (
        <span className="flex flex-wrap gap-1">
          <Badge variant={RESULT[row.result].variant} label={t(RESULT[row.result].text)} />
          {row.flagged && <Badge variant="warning" label={t('staff.selfApproved')} />}
        </span>
      ),
    },
    {
      id: 'reason',
      header: t('staff.reason'),
      width: '18rem',
      cell: (row) => [row.reasonCode, row.reasonText].filter(Boolean).join(': '),
    },
    { id: 'request', header: t('staff.requestId'), mono: true, cell: (row) => row.requestId ?? '' },
  ];

  return (
    <>
      <PageHeader title={t('staff.auditTitle')} body={t('staff.auditBody')} />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="w-full sm:w-72">
          <SearchBar
            variant="filter"
            placeholder={t('staff.filterActionHint')}
            value={values.action}
            onChange={(action) => set({ action })}
          />
        </div>
        <div className="w-44">
          <Select
            dense
            ariaLabel={t('staff.filterResult')}
            value={values.result}
            onChange={(result) => set({ result })}
            options={[
              { value: '', label: `${t('staff.filterResult')}: ${t('staff.any')}` },
              ...Object.entries(RESULT).map(([value, { text }]) => ({ value, label: t(text) })),
            ]}
          />
        </div>
      </div>
      <DataTable
        caption={t('staff.auditTitle')}
        columns={columns}
        rows={query.data?.items}
        rowKey={(row) => row.id}
        rowLabel={(row) => `${row.action} ${row.seq}`}
        density="compact"
        loading={query.isFetching}
        error={query.isError ? query.error : undefined}
        onRetry={() => void query.refetch()}
        empty={{
          title: t('staff.auditEmptyTitle'),
          body: t('staff.auditEmptyBody'),
          variant: 'no-results',
          action: filtered
            ? {
                label: t('staff.clearFilters'),
                variant: 'secondary',
                onClick: () => set({ action: '', result: '', requestId: '' }),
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
    </>
  );
}
