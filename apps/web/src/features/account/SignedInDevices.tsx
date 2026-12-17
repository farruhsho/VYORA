'use client';

import type { SessionSummary } from '@platform/contracts';
import { authRoutes } from '@platform/contracts/dist/routes/auth.routes';
import { usersRoutes } from '@platform/contracts/dist/routes/users.routes';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/Dialog';
import { LoadingRegion, Skeleton } from '@/components/ui/Skeleton';
import { useToast } from '@/components/ui/Toast';
import { useI18n } from '@/i18n/provider';
import { apiFor } from '@/lib/api/client';
import { deviceLabel } from './device';
import { QueryView } from './QueryView';
import { asAction } from './request';
import { SESSIONS_KEY } from './security-keys';

const api = apiFor({ auth: authRoutes, users: usersRoutes });

/** V29, PROF-004. */
export function SignedInDevices() {
  const { t, format } = useI18n();
  const toast = useToast();
  const client = useQueryClient();
  const [chosen, setChosen] = useState<SessionSummary>();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [othersOpen, setOthersOpen] = useState(false);
  const sessions = useQuery({
    queryKey: SESSIONS_KEY,
    queryFn: ({ signal }) => api.users.listSessions(undefined, { signal }),
  });
  const revoke = useMutation({
    ...asAction,
    mutationFn: (session: SessionSummary) => api.users.revokeSession({ params: { sessionId: session.id } }),
    onSuccess: (_, session) => {
      setDialogOpen(false);
      toast.show({
        variant: 'success',
        message: t('account.deviceSignedOut', { device: deviceLabel(t, session) }),
      });
      return client.invalidateQueries({ queryKey: SESSIONS_KEY });
    },
  });

  const revokeOthers = useMutation({
    ...asAction,
    mutationFn: () => api.auth.logoutAll({ body: { keepCurrent: true } }),
    onSuccess: () => {
      setOthersOpen(false);
      toast.show({ variant: 'success', message: t('account.othersSignedOut') });
      return client.invalidateQueries({ queryKey: SESSIONS_KEY });
    },
  });

  return (
    <section aria-labelledby="devices">
      <h2 id="devices" className="scroll-mt-20 type-title-lg">
        {t('account.devicesTitle')}
      </h2>
      <QueryView
        query={sessions}
        compact
        skeleton={
          <LoadingRegion className="mt-6 grid gap-4">
            <Skeleton shape="row" />
            <Skeleton shape="row" />
          </LoadingRegion>
        }
      >
        {({ items, limit }) => (
          <>
            <p className="mt-1 text-body-md text-fg-muted">
              {t('account.devicesCount', { n: items.length, limit })}
            </p>
            <ul className="mt-4 divide-y divide-line-subtle border-y border-line-subtle">
              {items.map((session) => {
                const device = deviceLabel(t, session);
                return (
                  <li key={session.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-4">
                    <div className="min-w-0 flex-1">
                      <p className="flex flex-wrap items-center gap-2 type-title-sm">
                        <bdi className="break-words">{device}</bdi>
                        {session.isCurrent && <Badge variant="success" label={t('account.thisDevice')} />}
                      </p>
                      <p className="mt-1 text-body-sm text-fg-muted">
                        {t('account.lastSeen', { time: format.relative(session.lastSeenAt) })}
                        {' · '}
                        {t('account.since', { date: format.date(session.createdAt) })}
                      </p>
                    </div>
                    {!session.isCurrent && (
                      <Button
                        variant="secondary"
                        size="sm"
                        label={t('account.signOutDevice')}
                        ariaLabel={t('account.signOutDeviceOf', { device })}
                        onClick={() => {
                          setChosen(session);
                          setDialogOpen(true);
                        }}
                      />
                    )}
                  </li>
                );
              })}
            </ul>
            {items.length > 1 && (
              <div className="mt-4">
                <Button label={t('account.signOutOthers')} onClick={() => setOthersOpen(true)} />
              </div>
            )}
          </>
        )}
      </QueryView>
      <ConfirmDialog
        open={othersOpen}
        onClose={() => setOthersOpen(false)}
        title={t('account.signOutOthersTitle')}
        body={t('account.signOutOthersBody')}
        confirmLabel={t('account.signOutOthers')}
        danger
        loading={revokeOthers.isPending}
        onConfirm={() => revokeOthers.mutate()}
      />
      <ConfirmDialog
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        title={t('account.confirmTitle', { device: chosen ? deviceLabel(t, chosen) : '' })}
        body={t('account.confirmBody')}
        confirmLabel={t('account.signOutDevice')}
        danger
        loading={revoke.isPending}
        onConfirm={() => chosen && revoke.mutate(chosen)}
      />
    </section>
  );
}
