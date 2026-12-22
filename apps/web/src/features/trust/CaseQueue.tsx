'use client';

import type { ModerationCase, ModerationCaseStatus } from '@platform/contracts';
import {
  ModerationCaseStatusSchema,
  ModerationPrioritySchema,
  ReportCategorySchema,
} from '@platform/contracts/dist/generated/enums';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { PageHeader } from '@/components/shell/StaffShell';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { CursorPager } from '@/components/ui/Pagination';
import { Select } from '@/components/ui/Select';
import { useI18n } from '@/i18n/provider';
import { useCursorPages } from '@/lib/utils/useCursorPages';
import { useUrlFilters } from '@/lib/utils/useUrlFilters';
import { api, trustKeys } from './api';
import {
  CASE_TONE,
  PRIORITY_TONE,
  caseStatusText,
  categoryText,
  priorityText,
  targetText,
  targetTypeText,
} from './labels';

const FILTERS = ['status', 'priority', 'category', 'assignee', 'due'] as const;
const OPEN: readonly ModerationCaseStatus[] = ['OPEN', 'IN_REVIEW'];

/** A16. The moderation queue: most urgent first, by priority and then by due time (BR-1310). */
export function CaseQueue() {
  const { t, format } = useI18n();
  const router = useRouter();
  const { values, set } = useUrlFilters(FILTERS);
  const pages = useCursorPages(JSON.stringify(values));
  const status =
    values.status === 'all'
      ? undefined
      : ModerationCaseStatusSchema.safeParse(values.status).success
        ? [values.status as ModerationCaseStatus]
        : [...OPEN];
  const priority = ModerationPrioritySchema.safeParse(values.priority);
  const category = ReportCategorySchema.safeParse(values.category);
  const assignee = values.assignee === 'me' || values.assignee === 'none' ? values.assignee : undefined;
  const query = useQuery({
    queryKey: [...trustKeys.cases, values, pages.cursor],
    queryFn: ({ signal }) =>
      api.moderation.listCases(
        {
          query: {
            status,
            priority: priority.success ? [priority.data] : undefined,
            category: category.success ? [category.data] : undefined,
            assignee,
            overdue: values.due === 'overdue' ? true : undefined,
            sort: 'urgency',
            cursor: pages.cursor,
          },
        },
        { signal },
      ),
    placeholderData: keepPreviousData,
  });
  const filtered = FILTERS.some((name) => values[name] !== '');
  const clear = () => set({ status: '', priority: '', category: '', assignee: '', due: '' });
  const open = (row: ModerationCase) => router.push(`/admin/moderation/${row.id}`);

  const due = (row: ModerationCase) => (
    <span className="grid gap-1">
      <span className={row.isOverdue ? 'text-danger' : undefined}>{format.date(row.slaDueAt, 'dateTime')}</span>
      {row.isOverdue && (
        <span>
          <Badge variant="danger" label={t('trust.overdue')} />
        </span>
      )}
    </span>
  );
  const reasons = (row: ModerationCase) =>
    row.categories
      .slice(0, 2)
      .map(({ category: value, count }) => `${categoryText(t, value)} (${count})`)
      .join(', ');

  const columns: Column<ModerationCase>[] = [
    {
      id: 'target',
      header: t('trust.target'),
      cell: (row) => (
        <span className="grid gap-0.5">
          <span className="text-caption text-fg-muted">{targetTypeText(t, row.target)}</span>
          <bdi className="line-clamp-2">{targetText(t, row.target)}</bdi>
        </span>
      ),
    },
    {
      id: 'priority',
      header: t('trust.priority'),
      cell: (row) => <Badge variant={PRIORITY_TONE[row.priority]} label={priorityText(t, row.priority)} />,
    },
    { id: 'reasons', header: t('trust.reasons'), cell: reasons },
    { id: 'reports', header: t('trust.reportCount'), align: 'end', cell: (row) => format.number(row.reportCount) },
    { id: 'due', header: t('trust.due'), cell: due },
    {
      id: 'status',
      header: t('trust.status'),
      cell: (row) => <Badge variant={CASE_TONE[row.status]} label={caseStatusText(t, row.status)} />,
    },
    { id: 'assignee', header: t('trust.assignee'), cell: (row) => row.assignedTo?.displayName ?? t('trust.nobody') },
  ];

  const card = (row: ModerationCase) => (
    <span className="grid gap-1">
      <span className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-caption text-fg-muted">{targetTypeText(t, row.target)}</span>
        <span className="flex gap-1">
          <Badge variant={PRIORITY_TONE[row.priority]} label={priorityText(t, row.priority)} />
          <Badge variant={CASE_TONE[row.status]} label={caseStatusText(t, row.status)} />
        </span>
      </span>
      <bdi className="text-label-lg line-clamp-2">{targetText(t, row.target)}</bdi>
      <span className="text-body-sm text-fg-muted">
        {reasons(row)} · {t('trust.reportsN', { n: row.reportCount })}
      </span>
      <span className="text-caption text-fg-muted">
        {t('trust.due')}: {due(row)}
      </span>
    </span>
  );

  return (
    <>
      <PageHeader title={t('trust.queueTitle')} body={t('trust.queueBody')} />
      <div className="mb-4 grid gap-3 sm:flex sm:flex-wrap sm:items-center">
        <div className="sm:w-48">
          <Select
            dense
            ariaLabel={t('trust.status')}
            value={values.status}
            onChange={(next) => set({ status: next })}
            options={[
              { value: '', label: t('trust.statusOpen') },
              { value: 'all', label: t('trust.statusAll') },
              ...ModerationCaseStatusSchema.options.map((value) => ({ value, label: caseStatusText(t, value) })),
            ]}
            testId="app-cases-status"
          />
        </div>
        <div className="sm:w-48">
          <Select
            dense
            ariaLabel={t('trust.priority')}
            value={values.priority}
            onChange={(next) => set({ priority: next })}
            options={[
              { value: '', label: t('trust.priorityAll') },
              ...ModerationPrioritySchema.options.map((value) => ({ value, label: priorityText(t, value) })),
            ]}
          />
        </div>
        <div className="sm:w-56">
          <Select
            dense
            ariaLabel={t('trust.category')}
            value={values.category}
            onChange={(next) => set({ category: next })}
            options={[
              { value: '', label: t('trust.categoryAll') },
              ...ReportCategorySchema.options.map((value) => ({ value, label: categoryText(t, value) })),
            ]}
          />
        </div>
        <div className="sm:w-48">
          <Select
            dense
            ariaLabel={t('trust.assignee')}
            value={values.assignee}
            onChange={(next) => set({ assignee: next })}
            options={[
              { value: '', label: t('trust.assigneeAny') },
              { value: 'me', label: t('trust.assigneeMe') },
              { value: 'none', label: t('trust.assigneeNone') },
            ]}
          />
        </div>
        <div className="sm:w-48">
          <Select
            dense
            ariaLabel={t('trust.due')}
            value={values.due}
            onChange={(next) => set({ due: next })}
            options={[
              { value: '', label: t('trust.dueAny') },
              { value: 'overdue', label: t('trust.dueOverdue') },
            ]}
          />
        </div>
        {filtered && <Button variant="ghost" label={t('trust.clearFilters')} onClick={clear} />}
      </div>
      <DataTable
        caption={t('trust.queueTitle')}
        columns={columns}
        rows={query.data?.items}
        rowKey={(row) => row.id}
        rowLabel={(row) => `${targetTypeText(t, row.target)}: ${targetText(t, row.target)}`}
        onRowOpen={open}
        renderCard={card}
        loading={query.isFetching}
        error={query.isError ? query.error : undefined}
        onRetry={() => void query.refetch()}
        empty={{
          title: t(filtered ? 'trust.queueEmptyFilteredTitle' : 'trust.queueEmptyTitle'),
          body: t(filtered ? 'trust.queueEmptyFilteredBody' : 'trust.queueEmptyBody'),
          variant: filtered ? 'no-results' : 'cleared',
          action: filtered ? { label: t('trust.clearFilters'), variant: 'secondary', onClick: clear } : undefined,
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
