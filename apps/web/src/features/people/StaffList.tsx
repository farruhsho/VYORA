'use client';

import type { AdminStaffMember, PermissionName } from '@platform/contracts';
import { keepPreviousData } from '@tanstack/react-query';
import { useState } from 'react';
import { Badge } from '@/components/ui/Badge';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { FormField } from '@/components/ui/FormField';
import { CursorPager } from '@/components/ui/Pagination';
import { SearchBar } from '@/components/ui/SearchBar';
import { Select } from '@/components/ui/Select';
import { Sheet } from '@/components/ui/Sheet';
import { useConfirmedQuery } from '@/features/account/useConfirmedQuery';
import { roleLabel } from '@/features/audit/labels';
import { useI18n } from '@/i18n/provider';
import type { MessageKey } from '@/i18n/messages';
import { useSession } from '@/lib/session/provider';
import { useCursorPages } from '@/lib/utils/useCursorPages';
import { useUrlFilters } from '@/lib/utils/useUrlFilters';
import { STAFF_KEY, peopleApi, useRoleMatrix } from './staffApi';
import { ChangeRolesDialog } from './ChangeRolesDialog';
import { MfaResetDialog } from './MfaResetDialog';
import { RevokeSessionsDialog } from './RevokeSessionsDialog';

type Member = AdminStaffMember;
const FILTERS = ['q', 'role', 'mfa'] as const;
const SEARCH_MIN = 2;

/** What the signed-in person may do to this member: never to the own account, to an owner only as an owner (BR-860). */
export function allowedActions(
  member: Pick<Member, 'id' | 'roles' | 'mfaEnabled'>,
  me: { id: string; roles: readonly string[]; can: (permission: PermissionName) => boolean },
): { roles: boolean; mfa: boolean; sessions: boolean; reason: 'self' | 'owner' | null } {
  const none = { roles: false, mfa: false, sessions: false };
  if (member.id === me.id) return { ...none, reason: 'self' };
  const iAmOwner = me.roles.includes('owner');
  if (!iAmOwner && member.roles.some(({ key }) => key === 'owner')) return { ...none, reason: 'owner' };
  return {
    roles: me.can('roles.manage'),
    // A staff member's second factor: only an owner (the API says FORBIDDEN to anybody else).
    mfa: member.mfaEnabled && iAmOwner && me.can('security.mfa.reset'),
    sessions: me.can('security.staff_session.revoke'),
    reason: null,
  };
}

/** A04, first tab: everybody with a staff role, with two-step sign-in, the last sign-in and open sessions. */
export function StaffList() {
  const { t, format } = useI18n();
  const { values, set } = useUrlFilters(FILTERS);
  const pages = useCursorPages(JSON.stringify(values));
  const { query: matrix, dialog: rolesQuestion } = useRoleMatrix();
  const q = values.q.trim();
  const { query, dialog: staffQuestion } = useConfirmedQuery({
    queryKey: [...STAFF_KEY, values, pages.cursor],
    queryFn: ({ signal }) =>
      peopleApi.admin.listStaff(
        {
          query: {
            q: q.length >= SEARCH_MIN ? q : undefined,
            roleKey: values.role || undefined,
            mfaEnabled: values.mfa === 'on' ? true : values.mfa === 'off' ? false : undefined,
            cursor: pages.cursor,
          },
        },
        { signal },
      ),
    placeholderData: keepPreviousData,
  });
  const [openId, setOpenId] = useState<string | null>(null);
  const open = query.data?.items.find((row) => row.id === openId) ?? null;
  const filtered = Boolean(values.q || values.role || values.mfa);
  const clear = () => set({ q: '', role: '', mfa: '' });
  const role = (key: string, name: string) => {
    const label = roleLabel(t, key);
    return label === key ? name : label;
  };

  const mfaBadge = (row: Member) => (
    <Badge
      variant={row.mfaEnabled ? 'success' : 'warning'}
      label={t(row.mfaEnabled ? 'staffRoles.mfaOn' : 'staffRoles.mfaOff')}
    />
  );
  const lastLogin = (row: Member) =>
    row.lastLoginAt ? format.date(row.lastLoginAt, 'dateTime') : t('staffRoles.never');
  const roleBadges = (row: Member) => (
    <span className="flex flex-wrap gap-1">
      {row.roles.map((item) => (
        <Badge
          key={item.key}
          variant={item.key === 'owner' ? 'info' : 'neutral'}
          label={role(item.key, item.name)}
        />
      ))}
    </span>
  );
  const name = (row: Member) => <bdi>{row.displayName}</bdi>;

  const columns: Column<Member>[] = [
    {
      id: 'person',
      header: t('staffRoles.colPerson'),
      cell: (row) => (
        <span className="grid gap-0.5">
          {name(row)}
          {row.email && <span className="text-caption text-fg-muted break-all">{row.email}</span>}
          {row.status !== 'ACTIVE' && (
            <span>
              <Badge variant="danger" label={t(`staffRoles.status_${row.status}` as MessageKey)} />
            </span>
          )}
        </span>
      ),
    },
    { id: 'roles', header: t('staffRoles.colRoles'), cell: roleBadges },
    { id: 'mfa', header: t('staffRoles.colMfa'), cell: mfaBadge },
    {
      id: 'login',
      header: t('staffRoles.colLastLogin'),
      cell: (row) => <span className="whitespace-nowrap">{lastLogin(row)}</span>,
    },
    {
      id: 'sessions',
      header: t('staffRoles.colSessions'),
      align: 'end',
      cell: (row) => format.number(row.activeSessions),
    },
  ];

  const card = (row: Member) => (
    <span className="grid gap-2">
      <span className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-label-lg">{name(row)}</span>
        {mfaBadge(row)}
      </span>
      {row.status !== 'ACTIVE' && (
        <span>
          <Badge variant="danger" label={t(`staffRoles.status_${row.status}` as MessageKey)} />
        </span>
      )}
      {roleBadges(row)}
      <span className="text-caption text-fg-muted">
        {t('staffRoles.colLastLogin')}: {lastLogin(row)} ·{' '}
        {t('staffRoles.sessions', { n: row.activeSessions })}
      </span>
    </span>
  );

  return (
    <>
      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <FormField label={t('staffRoles.search')} helper={t('staffRoles.searchHelper')}>
          <SearchBar
            variant="filter"
            placeholder={t('staffRoles.searchPlaceholder')}
            value={values.q}
            onChange={(value) => set({ q: value })}
          />
        </FormField>
        <FormField label={t('staffRoles.filterRole')}>
          <Select
            value={values.role}
            onChange={(next) => set({ role: next })}
            options={[
              { value: '', label: t('staffRoles.anyRole') },
              ...(matrix.data?.roles ?? []).map((item) => ({
                value: item.key,
                label: role(item.key, item.name),
              })),
            ]}
            testId="app-staff-role"
          />
        </FormField>
        <FormField label={t('staffRoles.filterMfa')}>
          <Select
            value={values.mfa}
            onChange={(next) => set({ mfa: next })}
            options={[
              { value: '', label: t('staffRoles.mfaAny') },
              { value: 'on', label: t('staffRoles.mfaOn') },
              { value: 'off', label: t('staffRoles.mfaOff') },
            ]}
          />
        </FormField>
      </div>
      {filtered && (
        <div className="mb-4">
          <Button variant="ghost" label={t('staff.clearFilters')} onClick={clear} />
        </div>
      )}
      <DataTable
        caption={t('staffRoles.tabStaff')}
        columns={columns}
        rows={query.data?.items}
        rowKey={(row) => row.id}
        rowLabel={(row) => row.displayName}
        onRowOpen={(row) => setOpenId(row.id)}
        renderCard={card}
        loading={query.isFetching}
        error={query.isError ? query.error : undefined}
        onRetry={() => void query.refetch()}
        empty={{
          title: t(filtered ? 'staffRoles.emptyFilteredTitle' : 'staffRoles.emptyTitle'),
          body: t(filtered ? 'staffRoles.emptyFilteredBody' : 'staffRoles.emptyBody'),
          variant: filtered ? 'no-results' : 'cleared',
          action: filtered
            ? { label: t('staff.clearFilters'), variant: 'secondary', onClick: clear }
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
      {open && <MemberDetail member={open} onClose={() => setOpenId(null)} role={role} />}
      {staffQuestion}
      {rolesQuestion}
    </>
  );
}

function MemberDetail({
  member,
  onClose,
  role,
}: {
  member: Member;
  onClose: () => void;
  role: (key: string, name: string) => string;
}) {
  const { t, format } = useI18n();
  const session = useSession();
  const [dialog, setDialog] = useState<'roles' | 'mfa' | 'sessions' | null>(null);
  const me = session.me;
  const allowed = me
    ? allowedActions(member, { id: me.id, roles: me.roles, can: session.can })
    : { roles: false, mfa: false, sessions: false, reason: null };
  return (
    <Sheet open onClose={onClose} variant="side" title={member.displayName} testId="app-staff-detail">
      <div className="grid gap-6">
        <dl className="grid gap-x-4 gap-y-2 text-body-sm sm:grid-cols-[minmax(8rem,auto)_1fr]">
          <dt className="text-fg-muted">{t('staffRoles.detailEmail')}</dt>
          <dd className="break-all">{member.email ?? t('common.none')}</dd>
          <dt className="text-fg-muted">{t('staffRoles.detailStatus')}</dt>
          <dd>
            <Badge
              variant={member.status === 'ACTIVE' ? 'success' : 'danger'}
              label={t(`staffRoles.status_${member.status}` as MessageKey)}
            />
          </dd>
          <dt className="text-fg-muted">{t('staffRoles.detailRoles')}</dt>
          <dd>
            <ul className="grid gap-2">
              {member.roles.map((item) => (
                <li key={item.key} className="grid">
                  <span className="text-label-lg">{role(item.key, item.name)}</span>
                  <span className="text-caption text-fg-muted">
                    {t('staffRoles.roleSince', { date: format.date(item.grantedAt, 'date') })}
                    {item.expiresAt &&
                      ` · ${t('staffRoles.roleUntil', { date: format.date(item.expiresAt, 'date') })}`}
                    {' · '}
                    {item.grantedBy
                      ? t('staffRoles.grantedBy', { name: item.grantedBy.displayName })
                      : t('staffRoles.grantedBySystem')}
                  </span>
                </li>
              ))}
            </ul>
          </dd>
          <dt className="text-fg-muted">{t('staffRoles.detailMfa')}</dt>
          <dd>{t(member.mfaEnabled ? 'staffRoles.mfaOn' : 'staffRoles.mfaOff')}</dd>
          <dt className="text-fg-muted">{t('staffRoles.detailLastLogin')}</dt>
          <dd>{member.lastLoginAt ? format.date(member.lastLoginAt, 'dateTime') : t('staffRoles.never')}</dd>
          <dt className="text-fg-muted">{t('staffRoles.detailSessions')}</dt>
          <dd>{format.number(member.activeSessions)}</dd>
          <dt className="text-fg-muted">{t('staffRoles.detailId')}</dt>
          <dd className="type-mono-md break-all">{member.id}</dd>
        </dl>
        {allowed.reason === 'self' && <Banner variant="info" body={t('staffRoles.selfNote')} />}
        {allowed.reason === 'owner' && <Banner variant="info" body={t('staffRoles.ownerNote')} />}
        {allowed.reason === null && (
          <div className="grid gap-3 sm:flex sm:flex-wrap">
            {allowed.roles && (
              <Button
                variant="secondary"
                label={t('staffRoles.actionChangeRoles')}
                onClick={() => setDialog('roles')}
                testId="app-staff-change-roles"
              />
            )}
            {allowed.sessions && (
              <Button
                variant="secondary"
                label={t('staffRoles.actionRevokeSessions')}
                onClick={() => setDialog('sessions')}
                disabled={member.activeSessions === 0}
                testId="app-staff-revoke"
              />
            )}
            {allowed.mfa && (
              <Button
                variant="danger"
                label={t('staffRoles.actionResetMfa')}
                onClick={() => setDialog('mfa')}
                testId="app-staff-mfa"
              />
            )}
          </div>
        )}
        {allowed.reason === null && !member.mfaEnabled && (
          <p className="text-body-sm text-fg-muted">{t('staffRoles.mfaNothingToReset')}</p>
        )}
      </div>
      {dialog === 'roles' && <ChangeRolesDialog member={member} onClose={() => setDialog(null)} />}
      {dialog === 'mfa' && <MfaResetDialog member={member} onClose={() => setDialog(null)} />}
      {dialog === 'sessions' && <RevokeSessionsDialog member={member} onClose={() => setDialog(null)} />}
    </Sheet>
  );
}
