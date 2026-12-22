'use client';

import type { AdminSuspendUserRequest, AdminUserDetail } from '@platform/contracts';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, FileClock, KeyRound, ShieldOff, ShieldCheck, FlaskConical } from 'lucide-react';
import { useState } from 'react';
import { PageHeader } from '@/components/shell/StaffShell';
import { Badge } from '@/components/ui/Badge';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/Dialog';
import { ErrorState } from '@/components/ui/ErrorState';
import { LoadingRegion, Skeleton } from '@/components/ui/Skeleton';
import { Tabs } from '@/components/ui/Tabs';
import { StaffNotFound } from '@/features/admin-content/StaffNotFound';
import { Fact } from '@/features/admin-content/parts';
import { Failure, Section, useOwnerChange } from '@/features/economy/parts';
import { useI18n } from '@/i18n/provider';
import type { MessageKey } from '@/i18n/messages';
import { ApiError } from '@/lib/api/errors';
import { useSession } from '@/lib/session/provider';
import { useUrlFilters } from '@/lib/utils/useUrlFilters';
import { api, keys } from './api';
import { ReasonActionDialog, SuspendDialog, type ReasonBody } from './SuspendDialog';
import { SessionsTab } from './SessionsTab';
import { STATUS_TONE, useRoleName } from './UserList';

type User = AdminUserDetail;
const TABS = ['profile', 'sessions', 'money', 'activity'] as const;
type Tab = (typeof TABS)[number];

/** What the API answers with when a state change is refused, in words of this screen. */
function useExplain() {
  const { t } = useI18n();
  return {
    SELF_TARGET_FORBIDDEN: t('people.errSelf'),
    OWNER_PROTECTED: t('people.errOwnerProtected'),
    LAST_OWNER: t('people.errLastOwner'),
    FORBIDDEN: t('people.errStaff'),
    INVALID_STATE: t('people.errInvalidState'),
  };
}

/** A02 detail: one account with its state, sessions and devices, coins and plan, activity, and the staff actions. */
export function UserDetail({ userId }: { userId: string }) {
  const { t } = useI18n();
  const { values, set } = useUrlFilters(['tab']);
  const query = useQuery({
    queryKey: keys.user(userId),
    queryFn: ({ signal }) => api.admin.getUser({ params: { userId } }, { signal }),
  });
  const back = <Button variant="link" iconStart={ArrowLeft} label={t('people.backToUsers')} href="/admin/users" />;
  if (query.isError && !query.data) {
    if (
      query.error instanceof ApiError &&
      (query.error.status === 404 || query.error.code === 'VALIDATION_FAILED')
    ) {
      return <StaffNotFound app="admin" />;
    }
    return (
      <>
        {back}
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      </>
    );
  }
  if (!query.data) {
    return (
      <LoadingRegion className="grid gap-3">
        <Skeleton shape="row" />
        <Skeleton shape="row" />
        <Skeleton shape="row" />
      </LoadingRegion>
    );
  }
  const user = query.data;
  const tab: Tab = (TABS as readonly string[]).includes(values.tab) ? (values.tab as Tab) : 'profile';
  return (
    <>
      {back}
      <PageHeader title={user.displayName} actions={<Actions user={user} />} />
      <div className="mb-4 flex flex-wrap gap-2">
        <Badge variant={STATUS_TONE[user.status]} label={t(`people.status_${user.status}` as MessageKey)} />
        {user.isTestAccount && <Badge variant="info" label={t('people.testAccount')} />}
        {user.isPremium && <Badge variant="premium" label={t('people.premium')} />}
      </div>
      <StateNotice user={user} />
      <Tabs
        label={t('people.tabs')}
        value={tab}
        onChange={(next) => set({ tab: next === 'profile' ? '' : next })}
        items={[
          { id: 'profile', label: t('people.tabProfile') },
          { id: 'sessions', label: t('people.tabSessions'), badge: String(user.counts.activeSessions) },
          { id: 'money', label: t('people.tabMoney') },
          { id: 'activity', label: t('people.tabActivity') },
        ]}
      >
        <div className="pt-6">
          {tab === 'profile' && <Profile user={user} />}
          {tab === 'sessions' && <SessionsTab userId={user.id} />}
          {tab === 'money' && <Money user={user} />}
          {tab === 'activity' && <Activity user={user} />}
        </div>
      </Tabs>
    </>
  );
}

/** Suspension, a requested deletion or a deleted account: said first, above the tabs. */
function StateNotice({ user }: { user: User }) {
  const { t, format } = useI18n();
  // The moment of the first render: whether a timed suspension is over, without an impure call during render.
  const [now] = useState(Date.now);
  if (user.status === 'DELETED') return <div className="mb-6"><Banner variant="info" body={t('people.deletedNote')} /></div>;
  if (user.status === 'PENDING_DELETION' && user.deletionScheduledFor) {
    return (
      <div className="mb-6">
        <Banner
          variant="warning"
          body={t('people.pendingDeletion', { date: format.date(user.deletionScheduledFor, 'date') })}
        />
      </div>
    );
  }
  if (!user.suspension) return null;
  const until = user.suspension.until;
  const over = until !== null && new Date(until).getTime() <= now;
  return (
    <div className="mb-6 grid gap-2">
      <Banner
        variant="danger"
        title={
          until
            ? t('people.suspendedUntil', { date: format.date(until, 'dateTime') })
            : t('people.suspendedForever')
        }
        body={t('people.suspensionMessage', { message: user.suspension.reason })}
      />
      {over && until && (
        <Banner variant="warning" body={t('people.suspensionOver', { date: format.date(until, 'dateTime') })} />
      )}
    </div>
  );
}

function Actions({ user }: { user: User }) {
  const { t } = useI18n();
  const { me, can } = useSession();
  const explain = useExplain();
  const [open, setOpen] = useState<'suspend' | 'restore' | 'reset' | 'test' | null>(null);
  const invalidate = keys.user(user.id);
  const suspend = useOwnerChange({
    run: (body: AdminSuspendUserRequest) => api.admin.suspendUser({ params: { userId: user.id }, body }),
    invalidate,
    also: keys.users,
    done: () => t('people.doneSuspended'),
  });
  const restore = useOwnerChange({
    run: (body: ReasonBody) => api.admin.restoreUser({ params: { userId: user.id }, body }),
    invalidate,
    also: keys.users,
    done: () => t('people.doneRestored'),
  });
  const reset = useOwnerChange({
    run: () => api.admin.sendPasswordReset({ params: { userId: user.id } }),
    invalidate,
    done: () => t('people.doneReset'),
  });
  const markTest = useOwnerChange({
    run: (body: ReasonBody) =>
      api.admin.markTestAccount({ params: { userId: user.id }, body: { ...body, confirmIrreversible: true } }),
    invalidate,
    also: keys.users,
    done: () => t('people.doneMarkedTest'),
  });
  const self = me?.id === user.id;
  const close = () => setOpen(null);
  const resetDetails = reset.failure instanceof ApiError ? (reset.failure.details as { currentState?: string } | undefined) : undefined;
  const resetExplain = {
    INVALID_STATE:
      resetDetails?.currentState === 'TOO_MANY_LINKS'
        ? t('people.errTooManyLinks')
        : resetDetails?.currentState === 'NO_EMAIL'
          ? t('people.errNoEmail')
          : t('people.errInvalidState'),
  };
  return (
    <>
      {can('users.suspend') && !self && user.status === 'ACTIVE' && (
        <Button
          variant="danger"
          iconStart={ShieldOff}
          label={t('people.actionSuspend')}
          onClick={() => {
            suspend.mutation.reset();
            setOpen('suspend');
          }}
          testId="app-people-action-suspend"
        />
      )}
      {can('users.suspend') && !self && user.status === 'SUSPENDED' && (
        <Button
          iconStart={ShieldCheck}
          label={t('people.actionRestore')}
          onClick={() => {
            restore.mutation.reset();
            setOpen('restore');
          }}
          testId="app-people-action-restore"
        />
      )}
      {can('users.support.manage') && user.email !== null && user.status !== 'DELETED' && (
        <Button
          variant="secondary"
          iconStart={KeyRound}
          label={t('people.actionReset')}
          onClick={() => {
            reset.mutation.reset();
            setOpen('reset');
          }}
        />
      )}
      {can('testing.account.manage') && !user.isTestAccount && user.status !== 'DELETED' && (
        <Button
          variant="secondary"
          iconStart={FlaskConical}
          label={t('people.actionMarkTest')}
          onClick={() => {
            markTest.mutation.reset();
            setOpen('test');
          }}
        />
      )}
      {open === 'suspend' && (
        <SuspendDialog
          name={user.displayName}
          onClose={close}
          loading={suspend.mutation.isPending}
          onConfirm={(body) => suspend.mutation.mutate(body, { onSuccess: close })}
          failure={<Failure error={suspend.failure} explain={explain} />}
        />
      )}
      {open === 'restore' && (
        <ReasonActionDialog
          title={t('people.restoreTitle', { name: user.displayName })}
          body={t('people.restoreBody')}
          confirmLabel={t('people.actionRestore')}
          onClose={close}
          loading={restore.mutation.isPending}
          onConfirm={(body) => restore.mutation.mutate(body, { onSuccess: close })}
          failure={<Failure error={restore.failure} explain={explain} />}
          testId="app-people-restore"
        />
      )}
      {open === 'test' && (
        <ReasonActionDialog
          title={t('people.markTestTitle', { name: user.displayName })}
          body={t('people.markTestBody')}
          confirmLabel={t('people.actionMarkTest')}
          danger
          typeToConfirm={user.displayName}
          onClose={close}
          loading={markTest.mutation.isPending}
          onConfirm={(body) => markTest.mutation.mutate(body, { onSuccess: close })}
          failure={<Failure error={markTest.failure} explain={explain} />}
          testId="app-people-mark-test"
        />
      )}
      <ConfirmDialog
        open={open === 'reset'}
        onClose={close}
        onConfirm={() => reset.mutation.mutate(undefined, { onSuccess: close })}
        loading={reset.mutation.isPending}
        title={t('people.resetTitle')}
        body={t('people.resetBody')}
        confirmLabel={t('people.resetSend')}
      >
        <Failure error={reset.failure} explain={resetExplain} />
      </ConfirmDialog>
      {suspend.dialog}
      {restore.dialog}
      {reset.dialog}
      {markTest.dialog}
    </>
  );
}

function Profile({ user }: { user: User }) {
  const { t, format } = useI18n();
  const roleName = useRoleName();
  const date = (iso: string | null) => (iso ? format.date(iso, 'dateTime') : null);
  return (
    <div className="grid gap-10">
      <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Fact label={t('people.factEmail')}>
          {user.email && (
            <span className="grid gap-0.5">
              <span className="break-all">{user.email}</span>
              {user.isEmailMasked && <span className="text-caption text-fg-muted">{t('people.emailMasked')}</span>}
            </span>
          )}
        </Fact>
        <Fact label={t('people.factEmailVerified')}>{t(user.emailVerified ? 'people.yes' : 'people.no')}</Fact>
        <Fact label={t('people.factId')}>
          <span className="type-mono-md break-all">{user.id}</span>
        </Fact>
        <Fact label={t('people.factRoles')}>
          {user.roles.length > 0 ? user.roles.map(roleName).join(', ') : t('people.noRoles')}
        </Fact>
        <Fact label={t('people.factCountry')}>{user.countryCode}</Fact>
        <Fact label={t('people.factLocale')}>{user.uiLocale}</Fact>
        <Fact label={t('people.factContentLanguages')}>{user.contentLanguages.join(', ')}</Fact>
        <Fact label={t('people.factAge')}>{t(`people.age_${user.ageBand}` as MessageKey)}</Fact>
        <Fact label={t('people.factProviders')}>
          {user.linkedProviders.length > 0
            ? user.linkedProviders.map((p) => t(`people.provider_${p}` as MessageKey)).join(', ')
            : t('people.providerPassword')}
        </Fact>
        <Fact label={t('people.factMfa')}>{t(user.mfaEnabled ? 'people.yes' : 'people.no')}</Fact>
        <Fact label={t('people.factCreated')}>{date(user.createdAt)}</Fact>
        <Fact label={t('people.factLastLogin')}>{date(user.lastLoginAt) ?? t('people.never')}</Fact>
        <Fact label={t('people.factLastActive')}>{date(user.lastActiveAt) ?? t('people.never')}</Fact>
        {user.deletionScheduledFor && (
          <Fact label={t('people.factDeletion')}>{date(user.deletionScheduledFor)}</Fact>
        )}
      </dl>
      <Section id="people-consents" title={t('people.consentsTitle')}>
        {user.consents.length === 0 ? (
          <p className="text-body-sm text-fg-muted">{t('people.consentsEmpty')}</p>
        ) : (
          <ul className="grid gap-2">
            {user.consents.map((consent) => (
              <li key={consent.purpose} className="flex flex-wrap items-center gap-2 text-body-sm">
                <span>{t(`people.consent_${consent.purpose}` as MessageKey)}</span>
                <Badge
                  variant={consent.granted ? 'success' : 'neutral'}
                  label={t(consent.granted ? 'people.consentGranted' : 'people.consentRefused')}
                />
                <span className="text-caption text-fg-muted">
                  {t('people.consentSince', { date: format.date(consent.updatedAt, 'date') })}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Section>
      <Section id="people-legal" title={t('people.legalTitle')}>
        {user.legalAcceptances.length === 0 ? (
          <p className="text-body-sm text-fg-muted">{t('people.legalEmpty')}</p>
        ) : (
          <ul className="grid gap-2 text-body-sm">
            {user.legalAcceptances.map((doc) => (
              <li key={`${doc.docType}-${doc.version}`}>
                {t(`people.doc_${doc.docType}` as MessageKey)}{' '}
                <span className="text-fg-muted">
                  {t('people.docVersion', { version: doc.version, date: format.date(doc.acceptedAt, 'date') })}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Section>
      {user.mergedGuestSessions.length > 0 && (
        <Section id="people-merged" title={t('people.mergedTitle')}>
          <ul className="grid gap-2 text-body-sm">
            {user.mergedGuestSessions.map((guest) => (
              <li key={guest.id} className="flex flex-wrap gap-2">
                <Button variant="link" size="sm" label={guest.id} href={`/admin/guests/${guest.id}`} />
                <span className="text-fg-muted">
                  {t('people.mergedAt', { date: format.date(guest.mergedAt, 'dateTime') })}
                </span>
              </li>
            ))}
          </ul>
        </Section>
      )}
    </div>
  );
}

function Money({ user }: { user: User }) {
  const { t, format } = useI18n();
  return (
    <div className="grid gap-10">
      <Section id="people-wallet" title={t('people.walletTitle')} body={t('people.ledgerNote')}>
        {user.wallet ? (
          <dl className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Fact label={t('people.balance')}>{t('people.coins', { n: user.wallet.balance })}</Fact>
            <Fact label={t('people.debt')}>{t('people.coins', { n: user.wallet.coinDebt })}</Fact>
            <Fact label={t('people.walletState')}>{t(`people.wallet_${user.wallet.status}` as MessageKey)}</Fact>
          </dl>
        ) : (
          // No wallet row (the balance is a true 0) or no permission to see it (the balance is null too).
          <p className="text-body-sm text-fg-muted">
            {t(user.coinBalance === null ? 'people.walletHidden' : 'people.walletNone')}
          </p>
        )}
      </Section>
      <Section id="people-plan" title={t('people.planTitle')}>
        <dl className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Fact label={t('people.planTitle')}>
            <Badge
              variant={user.premium.isActive ? 'premium' : 'neutral'}
              label={t(user.premium.isActive ? 'people.planActive' : 'people.planNone')}
            />
          </Fact>
          <Fact label={t('people.planState')}>
            {user.premium.state && t(`people.entitlement_${user.premium.state}` as MessageKey)}
          </Fact>
          <Fact label={t('people.planUntil')}>
            {user.premium.accessUntil && format.date(user.premium.accessUntil, 'dateTime')}
          </Fact>
        </dl>
      </Section>
    </div>
  );
}

const COUNTS = [
  'activeSessions',
  'unlocks',
  'reportsAgainst',
  'activeStrikes',
  'openTickets',
  'openRiskFlags',
] as const;

function Activity({ user }: { user: User }) {
  const { t, format } = useI18n();
  const { can } = useSession();
  const audit = can(['audit.read', 'audit.moderation.read', 'audit.finance.read']);
  return (
    <div className="grid gap-10">
      <Section id="people-counts" title={t('people.countsTitle')}>
        <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3" data-testid="app-people-counts">
          {COUNTS.map((key) => (
            <div key={key} className="grid gap-1 rounded-card border border-line-subtle bg-surface-1 p-4">
              <dt className="text-caption text-fg-muted">{t(`people.count_${key}` as MessageKey)}</dt>
              <dd className="type-title-md tabular-nums">{format.number(user.counts[key])}</dd>
            </div>
          ))}
        </dl>
      </Section>
      {audit && (
        <Section id="people-audit" title={t('people.auditTitle')} body={t('people.auditBody')}>
          <div className="flex flex-wrap gap-3">
            <Button
              variant="secondary"
              iconStart={FileClock}
              label={t('people.auditOpen')}
              href={`/admin/audit?entityType=user&entityId=${user.id}`}
            />
            {user.roles.length > 0 && (
              <Button variant="ghost" label={t('people.auditActorOpen')} href={`/admin/audit?actorId=${user.id}`} />
            )}
          </div>
        </Section>
      )}
    </div>
  );
}
