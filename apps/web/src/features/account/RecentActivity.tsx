'use client';

import type { SecurityEventItem } from '@platform/contracts';
import { authRoutes } from '@platform/contracts/dist/routes/auth.routes';
import { usersRoutes } from '@platform/contracts/dist/routes/users.routes';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/Dialog';
import { LoadingRegion, Skeleton } from '@/components/ui/Skeleton';
import type { MessageKey } from '@/i18n/messages';
import { useI18n } from '@/i18n/provider';
import { apiFor } from '@/lib/api/client';
import { useSession } from '@/lib/session/provider';
import { QueryView } from './QueryView';
import { asAction } from './request';
import { EVENTS_KEY, SESSIONS_KEY } from './security-keys';

const api = apiFor({ auth: authRoutes, users: usersRoutes });

/** What a person can understand and act on. The other types are for the people who run the platform. */
const TEXT: Partial<Record<SecurityEventItem['type'], MessageKey>> = {
  LOGIN_SUCCEEDED: 'account.eventLogin',
  NEW_DEVICE_LOGIN: 'account.eventNewDevice',
  LOGIN_FAILED: 'account.eventLoginFailed',
  LOGIN_THROTTLED: 'account.eventThrottled',
  ACCOUNT_LOCKED: 'account.eventThrottled',
  MFA_ENROLLED: 'account.eventMfaOn',
  MFA_DISABLED: 'account.eventMfaOff',
  MFA_FAILED: 'account.eventMfaFailed',
  RECOVERY_CODE_USED: 'account.eventRecovery',
  PASSWORD_RESET_REQUESTED: 'account.eventResetAsked',
  PASSWORD_CHANGED: 'account.eventPassword',
  REFRESH_TOKEN_REUSED: 'account.eventReused',
  SESSION_REVOKED: 'account.eventRevoked',
};

/** The language data still has the old Russian name, which people in the country do not use. */
const OWN_NAMES: Partial<Record<string, string>> = { 'ru:KG': 'Кыргызстан' };

/**
 * Only another session can be reported. Until the session of this device is known, none is offered: ending one's own
 * session by mistake would sign the person out here.
 */
const isOther = (event: SecurityEventItem, currentSessionId: string | undefined) =>
  currentSessionId !== undefined && event.sessionId !== null && event.sessionId !== currentSessionId;

export function RecentActivity({ currentSessionId }: { currentSessionId: string | undefined }) {
  const { t, format, locale } = useI18n();
  const { me } = useSession();
  const client = useQueryClient();
  const [suspect, setSuspect] = useState<SecurityEventItem>();
  const events = useInfiniteQuery({
    queryKey: EVENTS_KEY,
    queryFn: ({ pageParam, signal }) =>
      api.users.listSecurityEvents({ query: { cursor: pageParam, limit: 10 } }, { signal }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
  });
  const report = useMutation({
    ...asAction,
    mutationFn: async (event: SecurityEventItem) => {
      await api.users.revokeSession({ params: { sessionId: event.sessionId! } });
      if (me?.email) await api.auth.forgotPassword({ body: { email: me.email } });
    },
    onSettled: () => {
      setSuspect(undefined);
      void client.invalidateQueries({ queryKey: SESSIONS_KEY });
      void client.invalidateQueries({ queryKey: EVENTS_KEY });
    },
  });
  const region = (code: string) =>
    OWN_NAMES[`${locale.code}:${code}`] ??
    new Intl.DisplayNames([locale.code], { type: 'region', fallback: 'code' }).of(code) ??
    code;

  return (
    <section aria-labelledby="activity-title">
      <h2 id="activity-title" className="type-title-lg">
        {t('account.activityTitle')}
      </h2>
      <p className="mt-1 text-body-md text-fg-muted">{t('account.activityBody')}</p>
      {report.isSuccess && (
        <div className="mt-4">
          <Banner variant="success" body={t('account.notMeDone', { email: me?.email ?? '' })} />
        </div>
      )}
      <div className="mt-4">
        <QueryView
          query={events}
          compact
          skeleton={
            <LoadingRegion className="grid gap-3">
              <Skeleton shape="row" />
              <Skeleton shape="row" />
              <Skeleton shape="row" />
            </LoadingRegion>
          }
        >
          {(data) => {
            const items = data.pages.flatMap((page) => page.items);
            if (items.length === 0) {
              return <p className="text-body-md text-fg-muted">{t('account.activityEmpty')}</p>;
            }
            return (
              <>
                <ul className="divide-y divide-line-subtle border-y border-line-subtle">
                  {items.map((event) => {
                    const place = [event.deviceName, event.countryCode && region(event.countryCode)]
                      .filter(Boolean)
                      .join(', ');
                    return (
                      <li key={event.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3">
                        <div className="min-w-0 flex-1">
                          <p className="text-body-md">{t(TEXT[event.type] ?? 'account.eventOther')}</p>
                          <p className="text-body-sm text-fg-muted">
                            {place && <bdi>{place}</bdi>}
                            {place && ' · '}
                            <time dateTime={event.occurredAt}>
                              {format.date(event.occurredAt, 'dateTime')}
                            </time>
                          </p>
                        </div>
                        {isOther(event, currentSessionId) && event.type !== 'SESSION_REVOKED' && (
                          <Button
                            variant="ghost"
                            label={t('account.notMe')}
                            onClick={() => setSuspect(event)}
                          />
                        )}
                      </li>
                    );
                  })}
                </ul>
                {events.hasNextPage && (
                  <div className="mt-4">
                    <Button
                      label={t('common.loadMore')}
                      loading={events.isFetchingNextPage}
                      onClick={() => void events.fetchNextPage()}
                    />
                  </div>
                )}
              </>
            );
          }}
        </QueryView>
      </div>
      <ConfirmDialog
        open={suspect !== undefined}
        onClose={() => setSuspect(undefined)}
        title={t('account.notMeTitle')}
        body={t('account.notMeBody')}
        confirmLabel={t('account.notMeSubmit')}
        danger
        loading={report.isPending}
        onConfirm={() => suspect && isOther(suspect, currentSessionId) && report.mutate(suspect)}
      />
    </section>
  );
}
