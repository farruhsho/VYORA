'use client';

import type { AdminUserDevice, AdminUserSession } from '@platform/contracts';
import { useQuery } from '@tanstack/react-query';
import { Badge } from '@/components/ui/Badge';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { LoadingRegion, Skeleton } from '@/components/ui/Skeleton';
import { Section } from '@/features/economy/parts';
import { useI18n } from '@/i18n/provider';
import type { MessageKey } from '@/i18n/messages';
import { api, keys } from './api';

/** Sessions of one account, open ones first, and the devices it used with the signals of the fraud rules. */
export function SessionsTab({ userId }: { userId: string }) {
  const { t, format } = useI18n();
  const query = useQuery({
    queryKey: keys.sessions(userId),
    queryFn: ({ signal }) => api.admin.listUserSessions({ params: { userId } }, { signal }),
  });
  if (query.isError && !query.data) {
    return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  }
  if (!query.data) {
    return (
      <LoadingRegion className="grid gap-3">
        <Skeleton shape="row" />
        <Skeleton shape="row" />
      </LoadingRegion>
    );
  }
  const platform = (value: string) => t(`people.platform_${value}` as MessageKey);
  const device = (row: AdminUserSession) => row.deviceName ?? t('people.unknownDevice');
  const ended = (row: AdminUserSession) =>
    row.revokeReason ? t(`people.revoke_${row.revokeReason}` as MessageKey) : t('people.expired');
  const state = (row: AdminUserSession) =>
    row.revokedAt === null ? (
      <Badge variant="success" label={t('people.sessionOpen')} />
    ) : (
      <span className="grid gap-0.5">
        <span>
          <Badge variant="neutral" label={ended(row)} />
        </span>
        <span className="text-caption text-fg-muted">{format.date(row.revokedAt, 'dateTime')}</span>
      </span>
    );
  const columns: Column<AdminUserSession>[] = [
    {
      id: 'device',
      header: t('people.colDevice'),
      cell: (row) => (
        <span className="grid gap-1">
          <span>{device(row)}</span>
          {row.isStaffSession && (
            <span>
              <Badge variant="info" label={t('people.staffSession')} />
            </span>
          )}
        </span>
      ),
    },
    { id: 'platform', header: t('people.guestPlatform'), cell: (row) => platform(row.platform) },
    { id: 'country', header: t('people.colCountry'), cell: (row) => row.countryCode },
    { id: 'state', header: t('people.colState'), cell: state },
    {
      id: 'started',
      header: t('people.colStarted'),
      cell: (row) => <span className="whitespace-nowrap">{format.date(row.createdAt, 'dateTime')}</span>,
    },
    {
      id: 'seen',
      header: t('people.colLastSeen'),
      cell: (row) => <span className="whitespace-nowrap">{format.date(row.lastSeenAt, 'dateTime')}</span>,
    },
  ];
  const card = (row: AdminUserSession) => (
    <span className="grid gap-1">
      <span className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-label-lg">{device(row)}</span>
        {row.revokedAt === null ? (
          <Badge variant="success" label={t('people.sessionOpen')} />
        ) : (
          <Badge variant="neutral" label={ended(row)} />
        )}
      </span>
      <span className="text-body-sm text-fg-muted">
        {platform(row.platform)}
        {row.countryCode && ` · ${row.countryCode}`}
        {row.isStaffSession && ` · ${t('people.staffSession')}`}
      </span>
      <span className="text-caption text-fg-muted">
        {t('people.colLastSeen')}: {format.date(row.lastSeenAt, 'dateTime')}
      </span>
    </span>
  );
  const { items, devices } = query.data;
  return (
    <div className="grid gap-10">
      <Section id="people-sessions" title={t('people.sessionsTitle')} body={t('people.sessionsBody')}>
        <DataTable
          caption={t('people.sessionsTitle')}
          columns={columns}
          rows={items}
          rowKey={(row) => row.id}
          rowLabel={device}
          renderCard={card}
          density="compact"
          empty={{ title: t('people.sessionsEmpty'), body: t('people.sessionsBody'), variant: 'first-use', compact: true }}
        />
      </Section>
      <Section id="people-devices" title={t('people.devicesTitle')} body={t('people.devicesBody')}>
        {devices.length === 0 ? (
          <EmptyState title={t('people.devicesEmpty')} body={t('people.devicesBody')} variant="first-use" compact />
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2" data-testid="app-people-devices">
            {devices.map((item) => (
              <DeviceCard key={item.id} device={item} />
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
}

function DeviceCard({ device }: { device: AdminUserDevice }) {
  const { t, format } = useI18n();
  const name = [device.model, device.osVersion].filter(Boolean).join(' · ') || t('people.unknownDevice');
  const risky = device.riskScore >= 50;
  return (
    <li className="grid gap-2 rounded-card border border-line-subtle bg-surface-1 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-label-lg">{name}</span>
        <Badge variant="neutral" label={t(`people.platform_${device.platform}` as MessageKey)} />
      </div>
      <div className="flex flex-wrap gap-2">
        <Badge
          variant={risky ? 'danger' : device.riskScore > 0 ? 'warning' : 'success'}
          label={t('people.deviceRisk', { score: device.riskScore })}
        />
        {device.otherAccounts > 0 && (
          <Badge variant="warning" label={t('people.otherAccounts', { n: device.otherAccounts })} />
        )}
      </div>
      {device.otherAccounts === 0 && (
        <p className="text-caption text-fg-muted">{t('people.otherAccounts', { n: 0 })}</p>
      )}
      {device.rewardsBlockedUntil && (
        <p className="text-body-sm text-danger">
          {t('people.rewardsBlocked', { date: format.date(device.rewardsBlockedUntil, 'dateTime') })}
        </p>
      )}
      <p className="text-caption text-fg-muted">
        {t('people.deviceSeen', {
          first: format.date(device.firstLinkedAt, 'date'),
          last: format.date(device.lastSeenAt, 'dateTime'),
        })}
        {device.appVersion && ` · ${device.appVersion}`}
      </p>
    </li>
  );
}
