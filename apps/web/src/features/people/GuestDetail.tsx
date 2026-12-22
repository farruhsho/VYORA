'use client';

import type { GuestSessionStatus } from '@platform/contracts';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { PageHeader } from '@/components/shell/StaffShell';
import { PageMessage } from '@/components/shell/PageMessage';
import { Badge, type BadgeVariant } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { ErrorState } from '@/components/ui/ErrorState';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { LoadingRegion, Skeleton } from '@/components/ui/Skeleton';
import { shortId } from '@/features/audit/labels';
import { Fact } from '@/features/admin-content/parts';
import { Failure, useOwnerChange } from '@/features/economy/parts';
import { useI18n } from '@/i18n/provider';
import type { MessageKey } from '@/i18n/messages';
import { ApiError } from '@/lib/api/errors';
import { useSession } from '@/lib/session/provider';
import { SearchX } from 'lucide-react';
import { api, isId, keys } from './api';
import { ReasonActionDialog, type ReasonBody } from './SuspendDialog';

const GUEST_TONE: Record<GuestSessionStatus, BadgeVariant> = {
  ACTIVE: 'success',
  MERGED: 'info',
  MERGE_DECLINED: 'neutral',
  EXPIRED: 'neutral',
  CLEARED: 'neutral',
};

/** A03. Guests have no name or address, so they are opened by the id of their session, never searched. */
export function GuestLookup() {
  const { t } = useI18n();
  const router = useRouter();
  const [id, setId] = useState('');
  const [invalid, setInvalid] = useState(false);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!isId(id)) {
      setInvalid(true);
      return;
    }
    router.push(`/admin/guests/${id.trim().toLowerCase()}`);
  };
  return (
    <>
      <PageHeader title={t('people.guestsTitle')} body={t('people.guestsBody')} />
      <form onSubmit={submit} className="grid max-w-reading gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
        <FormField
          label={t('people.guestId')}
          helper={t('people.guestIdHelper')}
          error={invalid ? t('people.guestIdInvalid') : undefined}
        >
          <Input
            value={id}
            onChange={(next) => {
              setId(next);
              setInvalid(false);
            }}
          />
        </FormField>
        <Button type="submit" label={t('people.guestOpen')} testId="app-people-guest-open" />
      </form>
    </>
  );
}

/** One guest session without personal data, and the erasure of its data on request (GUEST-005). */
export function GuestDetail({ guestSessionId }: { guestSessionId: string }) {
  const { t, format } = useI18n();
  const { can } = useSession();
  const router = useRouter();
  const [erasing, setErasing] = useState(false);
  const query = useQuery({
    queryKey: keys.guest(guestSessionId),
    queryFn: ({ signal }) => api.admin.getGuestSession({ params: { guestSessionId } }, { signal }),
    enabled: isId(guestSessionId),
  });
  const erase = useOwnerChange({
    run: (body: ReasonBody) => api.admin.eraseGuestSession({ params: { guestSessionId }, body }),
    invalidate: keys.guest(guestSessionId),
    done: () => t('people.eraseDone'),
  });
  const back = <Button variant="link" iconStart={ArrowLeft} label={t('people.backToGuests')} href="/admin/guests" />;
  const missing =
    !isId(guestSessionId) ||
    (query.error instanceof ApiError && (query.error.status === 404 || query.error.code === 'VALIDATION_FAILED'));
  if (missing) {
    return (
      <>
        {back}
        <PageMessage
          icon={SearchX}
          title={t('people.guestNotFoundTitle')}
          body={t('people.guestNotFoundBody')}
          action={{ label: t('people.backToGuests'), href: '/admin/guests' }}
        />
      </>
    );
  }
  if (query.isError && !query.data) {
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
      </LoadingRegion>
    );
  }
  const guest = query.data;
  const mayErase = can(['users.support.manage', 'users.privacy.manage']);
  return (
    <>
      {back}
      <PageHeader
        title={t('people.guestTitle', { id: shortId(guest.id) })}
        actions={
          mayErase && (
            <Button
              variant="danger"
              iconStart={Trash2}
              label={t('people.guestErase')}
              onClick={() => {
                erase.mutation.reset();
                setErasing(true);
              }}
              testId="app-people-guest-erase"
            />
          )
        }
      />
      <div className="mb-6">
        <Badge variant={GUEST_TONE[guest.status]} label={t(`people.guest_${guest.status}` as MessageKey)} />
      </div>
      <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Fact label={t('people.guestId')}>
          <span className="type-mono-md break-all">{guest.id}</span>
        </Fact>
        <Fact label={t('people.guestPlatform')}>{t(`people.platform_${guest.platform}` as MessageKey)}</Fact>
        <Fact label={t('people.guestCountry')}>{guest.countryCode}</Fact>
        <Fact label={t('people.guestLocale')}>{guest.uiLocale}</Fact>
        <Fact label={t('people.guestEpisodes')}>{format.number(guest.episodesInProgress)}</Fact>
        <Fact label={t('people.guestCreated')}>{format.date(guest.createdAt, 'dateTime')}</Fact>
        <Fact label={t('people.guestLastActive')}>{format.date(guest.lastActiveAt, 'dateTime')}</Fact>
        <Fact label={t('people.guestExpires')}>{format.date(guest.expiresAt, 'date')}</Fact>
        {guest.mergedIntoUserId && (
          <Fact label={t('people.guestMergedInto')}>
            <Button
              variant="link"
              size="sm"
              label={t('people.guestOpenAccount')}
              href={`/admin/users/${guest.mergedIntoUserId}`}
            />
          </Fact>
        )}
        {guest.mergedAt && (
          <Fact label={t('people.guestMergedAt')}>{format.date(guest.mergedAt, 'dateTime')}</Fact>
        )}
      </dl>
      {erasing && (
        <ReasonActionDialog
          title={t('people.eraseTitle')}
          body={t('people.eraseBody')}
          confirmLabel={t('people.guestErase')}
          danger
          onClose={() => setErasing(false)}
          loading={erase.mutation.isPending}
          onConfirm={(body) =>
            erase.mutation.mutate(body, {
              onSuccess: () => {
                setErasing(false);
                router.push('/admin/guests');
              },
            })
          }
          failure={<Failure error={erase.failure} />}
          testId="app-people-erase"
        />
      )}
      {erase.dialog}
    </>
  );
}
