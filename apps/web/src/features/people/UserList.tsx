'use client';

import type { AdminUserListItem, UserStatus } from '@platform/contracts';
import { UserStatusSchema } from '@platform/contracts/dist/generated/enums';
import { ROLE_KEYS } from '@platform/contracts/dist/permissions';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { PageHeader } from '@/components/shell/StaffShell';
import { Badge, type BadgeVariant } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { DataTable, RESTRICTED, type Column } from '@/components/ui/DataTable';
import { CursorPager } from '@/components/ui/Pagination';
import { SearchBar } from '@/components/ui/SearchBar';
import { Select } from '@/components/ui/Select';
import { useI18n } from '@/i18n/provider';
import type { MessageKey } from '@/i18n/messages';
import { useCursorPages } from '@/lib/utils/useCursorPages';
import { useUrlFilters } from '@/lib/utils/useUrlFilters';
import { api, keys } from './api';

type Row = AdminUserListItem;
const FILTERS = ['q', 'status', 'kind', 'plan', 'role', 'sort'] as const;
const SORTS = ['-createdAt', 'createdAt', '-lastActiveAt', 'lastActiveAt'] as const;
type Sort = (typeof SORTS)[number];

export const STATUS_TONE: Record<UserStatus, BadgeVariant> = {
  ACTIVE: 'success',
  SUSPENDED: 'danger',
  PENDING_DELETION: 'warning',
  DELETED: 'neutral',
};

/** The name of a role key; a role made in the database later shows its key. */
export function useRoleName() {
  const { t } = useI18n();
  return (key: string) => {
    const id = `people.role_${key}` as MessageKey;
    return t.has(id) ? t(id) : key;
  };
}

/** Two role names and how many more: a staff member with ten roles stays one line in a list. */
export function useRoleSummary() {
  const roleName = useRoleName();
  return (roles: readonly string[]) =>
    roles.length > 2 ? `${roles.slice(0, 2).map(roleName).join(', ')} +${roles.length - 2}` : roles.map(roleName).join(', ');
}

/** A02. Search of accounts with the filters in the address, so a colleague opens the same list from a link. */
export function UserList() {
  const { t, format } = useI18n();
  const router = useRouter();
  const roleName = useRoleName();
  const roleSummary = useRoleSummary();
  const { values, set } = useUrlFilters(FILTERS);
  // An e-mail address is personal data: it stays in this page and never goes into the address bar, the browser history
  // or a shared link. Names, ids and store transaction ids do, so a colleague opens the same list from a link.
  const [privateQ, setPrivateQ] = useState('');
  const searchText = privateQ || values.q;
  const search = (next: string) => {
    const isEmail = next.includes('@');
    setPrivateQ(isEmail ? next : '');
    set({ q: isEmail ? '' : next });
  };
  const pages = useCursorPages(JSON.stringify({ ...values, q: searchText }));
  const q = searchText.trim();
  const status = UserStatusSchema.safeParse(values.status).success ? [values.status as UserStatus] : undefined;
  const sort: Sort = (SORTS as readonly string[]).includes(values.sort) ? (values.sort as Sort) : '-createdAt';
  const query = useQuery({
    queryKey: [...keys.users, { ...values, q: searchText }, pages.cursor],
    queryFn: ({ signal }) =>
      api.admin.listUsers(
        {
          query: {
            q: q.length >= 2 ? q : undefined,
            status,
            isTestAccount: values.kind === 'test' ? true : values.kind === 'real' ? false : undefined,
            isPremium: values.plan === 'premium' ? true : values.plan === 'free' ? false : undefined,
            roleKey: values.role || undefined,
            sort,
            cursor: pages.cursor,
          },
        },
        { signal },
      ),
    placeholderData: keepPreviousData,
  });
  const filtered = Boolean(searchText || values.status || values.kind || values.plan || values.role);
  const clear = () => {
    setPrivateQ('');
    set({ q: '', status: '', kind: '', plan: '', role: '' });
  };
  const statusText = (value: UserStatus) => t(`people.status_${value}` as MessageKey);
  const when = (iso: string | null) => (iso ? format.date(iso, 'dateTime') : t('people.never'));
  const masked = query.data?.items.some((row) => row.isEmailMasked);

  const columns: Column<Row>[] = [
    {
      id: 'person',
      header: t('people.colPerson'),
      cell: (row) => (
        <span className="grid gap-1">
          <bdi className="font-medium">{row.displayName}</bdi>
          {row.isTestAccount && (
            <span>
              <Badge variant="info" label={t('people.testAccount')} />
            </span>
          )}
        </span>
      ),
    },
    { id: 'email', header: t('people.colEmail'), cell: (row) => <span className="break-all">{row.email}</span> },
    {
      id: 'status',
      header: t('people.colStatus'),
      cell: (row) => <Badge variant={STATUS_TONE[row.status]} label={statusText(row.status)} />,
    },
    { id: 'roles', header: t('people.colRoles'), cell: (row) => <span title={row.roles.map(roleName).join(', ')}>{roleSummary(row.roles)}</span> },
    {
      id: 'plan',
      header: t('people.colPlan'),
      cell: (row) =>
        row.isPremium ? <Badge variant="premium" label={t('people.premium')} /> : t('people.free'),
    },
    {
      id: 'coins',
      header: t('people.colCoins'),
      align: 'end',
      cell: (row) => (row.coinBalance === null ? RESTRICTED : format.number(row.coinBalance)),
    },
    {
      id: 'created',
      header: t('people.colCreated'),
      sortKey: 'createdAt',
      cell: (row) => <span className="whitespace-nowrap">{format.date(row.createdAt, 'dateTime')}</span>,
    },
    {
      id: 'active',
      header: t('people.colLastActive'),
      sortKey: 'lastActiveAt',
      cell: (row) => <span className="whitespace-nowrap">{when(row.lastActiveAt)}</span>,
    },
  ];

  const card = (row: Row) => (
    <span className="grid gap-1">
      <span className="flex flex-wrap items-center justify-between gap-2">
        <bdi className="text-label-lg">{row.displayName}</bdi>
        <Badge variant={STATUS_TONE[row.status]} label={statusText(row.status)} />
      </span>
      {row.email && <span className="break-all text-body-sm text-fg-muted">{row.email}</span>}
      <span className="flex flex-wrap gap-2">
        {row.isTestAccount && <Badge variant="info" label={t('people.testAccount')} />}
        {row.isPremium && <Badge variant="premium" label={t('people.premium')} />}
        {row.roles.length > 0 && <Badge variant="neutral" label={roleSummary(row.roles)} />}
      </span>
      <span className="text-caption text-fg-muted">
        {t('people.colLastActive')}: {when(row.lastActiveAt)}
        {row.coinBalance !== null && ` · ${t('people.coins', { n: row.coinBalance })}`}
      </span>
    </span>
  );

  return (
    <>
      <PageHeader title={t('people.usersTitle')} body={t('people.usersBody')} />
      <div className="mb-4 grid gap-3">
        <SearchBar
          variant="filter"
          value={searchText}
          onChange={search}
          placeholder={t('people.searchPlaceholder')}
          loading={query.isFetching}
        />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <Select
            dense
            ariaLabel={t('people.filterStatus')}
            value={values.status}
            onChange={(next) => set({ status: next })}
            options={[
              { value: '', label: t('people.statusAny') },
              ...UserStatusSchema.options.map((value) => ({ value, label: statusText(value) })),
            ]}
            testId="app-people-status"
          />
          <Select
            dense
            ariaLabel={t('people.filterKind')}
            value={values.kind}
            onChange={(next) => set({ kind: next })}
            options={[
              { value: '', label: t('people.kindAll') },
              { value: 'real', label: t('people.kindReal') },
              { value: 'test', label: t('people.kindTest') },
            ]}
            testId="app-people-kind"
          />
          <Select
            dense
            ariaLabel={t('people.filterPlan')}
            value={values.plan}
            onChange={(next) => set({ plan: next })}
            options={[
              { value: '', label: t('people.planAll') },
              { value: 'premium', label: t('people.planPremium') },
              { value: 'free', label: t('people.planFree') },
            ]}
          />
          <Select
            dense
            ariaLabel={t('people.filterRole')}
            value={values.role}
            onChange={(next) => set({ role: next })}
            options={[
              { value: '', label: t('people.roleAny') },
              ...ROLE_KEYS.map((value) => ({ value, label: roleName(value) })),
            ]}
          />
          <Select
            dense
            ariaLabel={t('people.sortLabel')}
            value={sort}
            onChange={(next) => set({ sort: next === '-createdAt' ? '' : next })}
            options={SORTS.map((value) => ({ value, label: t(`people.sort_${value}` as MessageKey) }))}
          />
        </div>
        {filtered && (
          <div>
            <Button variant="ghost" label={t('staff.clearFilters')} onClick={clear} />
          </div>
        )}
        {masked && <p className="text-caption text-fg-muted">{t('people.emailMasked')}</p>}
      </div>
      <DataTable
        caption={t('people.usersTitle')}
        columns={columns}
        rows={query.data?.items}
        rowKey={(row) => row.id}
        rowLabel={(row) => row.displayName}
        sort={sort}
        onSortChange={(next) => set({ sort: next === '-createdAt' ? '' : next })}
        onRowOpen={(row) => router.push(`/admin/users/${row.id}`)}
        renderCard={card}
        loading={query.isFetching}
        error={query.isError ? query.error : undefined}
        onRetry={() => void query.refetch()}
        empty={{
          title: t(filtered ? 'people.emptyFilteredTitle' : 'people.emptyTitle'),
          body: t(filtered ? 'people.emptyFilteredBody' : 'people.emptyBody'),
          variant: filtered ? 'no-results' : 'first-use',
          action: filtered ? { label: t('staff.clearFilters'), variant: 'secondary', onClick: clear } : undefined,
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
