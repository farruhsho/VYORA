'use client';

import type { AdminTicket, SupportTicketStatus } from '@platform/contracts';
import {
  ModerationPrioritySchema,
  SupportTicketCategorySchema,
  SupportTicketStatusSchema,
} from '@platform/contracts/dist/generated/enums';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { PageHeader } from '@/components/shell/StaffShell';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { CursorPager } from '@/components/ui/Pagination';
import { SearchBar } from '@/components/ui/SearchBar';
import { Select } from '@/components/ui/Select';
import { useI18n } from '@/i18n/provider';
import { useCursorPages } from '@/lib/utils/useCursorPages';
import { useUrlFilters } from '@/lib/utils/useUrlFilters';
import { api, trustKeys } from './api';
import { PRIORITY_TONE, TICKET_TONE, priorityText, ticketCategoryText, ticketStatusText } from './labels';

const FILTERS = ['q', 'status', 'category', 'priority', 'assignee'] as const;
/** What still needs an answer or a look. */
export const WAITING: readonly SupportTicketStatus[] = ['OPEN', 'IN_PROGRESS', 'PENDING_USER'];

/** Support tickets (PROF-005, A02): newest first, the open ones by default. */
export function TicketList() {
  const { t, format } = useI18n();
  const router = useRouter();
  const { values, set } = useUrlFilters(FILTERS);
  const pages = useCursorPages(JSON.stringify(values));
  const [search, setSearch] = useState(values.q);
  const status =
    values.status === 'all'
      ? undefined
      : SupportTicketStatusSchema.safeParse(values.status).success
        ? [values.status as SupportTicketStatus]
        : [...WAITING];
  const category = SupportTicketCategorySchema.safeParse(values.category);
  const priority = ModerationPrioritySchema.safeParse(values.priority);
  const assignee = values.assignee === 'ME' || values.assignee === 'NONE' ? values.assignee : undefined;
  const q = values.q.trim();
  const query = useQuery({
    queryKey: [...trustKeys.tickets, values, pages.cursor],
    queryFn: ({ signal }) =>
      api.admin.listTickets(
        {
          query: {
            q: q.length >= 2 ? q : undefined,
            status,
            category: category.success ? [category.data] : undefined,
            priority: priority.success ? [priority.data] : undefined,
            assignee,
            sort: '-createdAt',
            cursor: pages.cursor,
          },
        },
        { signal },
      ),
    placeholderData: keepPreviousData,
  });
  const filtered = FILTERS.some((name) => values[name] !== '');
  const clear = () => {
    setSearch('');
    set({ q: '', status: '', category: '', priority: '', assignee: '' });
  };
  const who = (row: AdminTicket) => row.user?.displayName ?? t('trust.withoutAccount');

  const columns: Column<AdminTicket>[] = [
    { id: 'reference', header: t('trust.reference'), mono: true, cell: (row) => row.reference },
    { id: 'subject', header: t('trust.subject'), cell: (row) => <bdi className="line-clamp-2">{row.subject}</bdi> },
    {
      id: 'person',
      header: t('trust.person'),
      cell: (row) => (
        <span className="grid gap-1">
          <bdi>{who(row)}</bdi>
          {row.user?.isTestAccount && (
            <span>
              <Badge variant="neutral" label={t('trust.testAccount')} />
            </span>
          )}
        </span>
      ),
    },
    { id: 'category', header: t('trust.category'), cell: (row) => ticketCategoryText(t, row.category) },
    {
      id: 'priority',
      header: t('trust.priority'),
      cell: (row) => <Badge variant={PRIORITY_TONE[row.priority]} label={priorityText(t, row.priority)} />,
    },
    {
      id: 'status',
      header: t('trust.status'),
      cell: (row) => <Badge variant={TICKET_TONE[row.status]} label={ticketStatusText(t, row.status)} />,
    },
    {
      id: 'created',
      header: t('trust.received'),
      cell: (row) => <span className="whitespace-nowrap">{format.date(row.createdAt, 'dateTime')}</span>,
    },
    { id: 'assignee', header: t('trust.assignee'), cell: (row) => row.assignee?.displayName ?? t('trust.nobody') },
  ];

  const card = (row: AdminTicket) => (
    <span className="grid gap-1">
      <span className="flex flex-wrap items-center justify-between gap-2">
        <span className="type-mono-md text-caption text-fg-muted">{row.reference}</span>
        <Badge variant={TICKET_TONE[row.status]} label={ticketStatusText(t, row.status)} />
      </span>
      <bdi className="text-label-lg line-clamp-2">{row.subject}</bdi>
      <span className="text-body-sm text-fg-muted">
        <bdi>{who(row)}</bdi> · {ticketCategoryText(t, row.category)} · {priorityText(t, row.priority)}
      </span>
      <span className="text-caption text-fg-muted">{format.date(row.createdAt, 'dateTime')}</span>
    </span>
  );

  return (
    <>
      <PageHeader title={t('trust.ticketsTitle')} body={t('trust.ticketsBody')} />
      <div className="mb-4 grid gap-3 sm:flex sm:flex-wrap sm:items-center">
        <div className="sm:w-72">
          <SearchBar
            variant="filter"
            value={search}
            onChange={setSearch}
            onSubmit={(value) => set({ q: value.trim() })}
            placeholder={t('trust.ticketSearch')}
          />
        </div>
        <div className="sm:w-48">
          <Select
            dense
            ariaLabel={t('trust.status')}
            value={values.status}
            onChange={(next) => set({ status: next })}
            options={[
              { value: '', label: t('trust.ticketStatusWaiting') },
              { value: 'all', label: t('trust.statusAll') },
              ...SupportTicketStatusSchema.options.map((value) => ({ value, label: ticketStatusText(t, value) })),
            ]}
            testId="app-tickets-status"
          />
        </div>
        <div className="sm:w-48">
          <Select
            dense
            ariaLabel={t('trust.category')}
            value={values.category}
            onChange={(next) => set({ category: next })}
            options={[
              { value: '', label: t('trust.categoryAll') },
              ...SupportTicketCategorySchema.options.map((value) => ({ value, label: ticketCategoryText(t, value) })),
            ]}
          />
        </div>
        <div className="sm:w-44">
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
        <div className="sm:w-44">
          <Select
            dense
            ariaLabel={t('trust.assignee')}
            value={values.assignee}
            onChange={(next) => set({ assignee: next })}
            options={[
              { value: '', label: t('trust.assigneeAny') },
              { value: 'ME', label: t('trust.assigneeMe') },
              { value: 'NONE', label: t('trust.assigneeNone') },
            ]}
          />
        </div>
        {filtered && <Button variant="ghost" label={t('trust.clearFilters')} onClick={clear} />}
      </div>
      <DataTable
        caption={t('trust.ticketsTitle')}
        columns={columns}
        rows={query.data?.items}
        rowKey={(row) => row.id}
        rowLabel={(row) => `${row.reference}, ${row.subject}`}
        onRowOpen={(row) => router.push(`/admin/support/${row.id}`)}
        renderCard={card}
        loading={query.isFetching}
        error={query.isError ? query.error : undefined}
        onRetry={() => void query.refetch()}
        empty={{
          title: t(filtered ? 'trust.ticketsEmptyFilteredTitle' : 'trust.ticketsEmptyTitle'),
          body: t(filtered ? 'trust.queueEmptyFilteredBody' : 'trust.ticketsEmptyBody'),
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
