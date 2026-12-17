'use client';

import type { DataExport as Export } from '@platform/contracts';
import { usersRoutes } from '@platform/contracts/dist/routes/users.routes';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Badge, type BadgeVariant } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { LoadingRegion, Skeleton } from '@/components/ui/Skeleton';
import { QueryView } from '@/features/account/QueryView';
import { asForm } from '@/features/account/request';
import { useReauth, visibleError } from '@/features/account/useReauth';
import { StepError } from '@/features/auth/parts';
import { useI18n } from '@/i18n/provider';
import { apiFor } from '@/lib/api/client';
import { SettingsSection } from './SettingsPage';

const api = apiFor({ users: usersRoutes });
const KEY = ['account', 'exports'] as const;
/** BR-1432 */
const WAIT_MS = 7 * 24 * 60 * 60 * 1000;

const STATUS = {
  PENDING: ['info', 'account.exportPending'],
  PROCESSING: ['info', 'account.exportPending'],
  COMPLETED: ['success', 'account.exportReady'],
  REJECTED: ['danger', 'account.exportRejected'],
  CANCELLED: ['neutral', 'account.exportRejected'],
} as const satisfies Record<Export['status'], readonly [BadgeVariant, string]>;

/** PRIV: a copy of everything the account holds, at most one in 7 days (BR-1432). */
export function DataExport() {
  const { t, format } = useI18n();
  const client = useQueryClient();
  const { confirmed, dialog } = useReauth();
  const exports = useQuery({
    queryKey: KEY,
    queryFn: ({ signal }) => api.users.listExports(undefined, { signal }),
    // Small accounts are ready within seconds, so the person can wait for it here.
    refetchInterval: (query) =>
      query.state.data?.items.some(({ status }) => status === 'PENDING' || status === 'PROCESSING')
        ? 5000
        : false,
  });
  const request = useMutation({
    ...asForm,
    mutationFn: () => confirmed(() => api.users.requestExport()),
    onSuccess: () => client.invalidateQueries({ queryKey: KEY }),
  });
  const download = useMutation({
    ...asForm,
    mutationFn: (exportId: string) => confirmed(() => api.users.getExportDownload({ params: { exportId } })),
    onSuccess: ({ url }) => window.location.assign(url),
  });
  const isOpen = (item: Export) =>
    item.status === 'COMPLETED' &&
    item.downloadExpiresAt !== null &&
    new Date(item.downloadExpiresAt).getTime() > exports.dataUpdatedAt;

  return (
    <SettingsSection id="export" title={t('account.exportTitle')} body={t('account.exportBody')}>
      <StepError error={visibleError(request.error) ?? visibleError(download.error)} />
      <QueryView
        query={exports}
        compact
        skeleton={
          <LoadingRegion>
            <Skeleton shape="row" />
          </LoadingRegion>
        }
      >
        {({ items }) => {
          const last = items.find(({ status }) => status !== 'REJECTED' && status !== 'CANCELLED');
          const nextAt = last ? new Date(last.requestedAt).getTime() + WAIT_MS : 0;
          const waits = nextAt > exports.dataUpdatedAt;
          return (
            <div className="mt-4 grid gap-4">
              {items.length > 0 && (
                <ul className="divide-y divide-line-subtle border-y border-line-subtle" aria-live="polite">
                  {items.slice(0, 5).map((item) => {
                    const ready = isOpen(item);
                    const [variant, text] = STATUS[item.status];
                    const ended = item.status === 'COMPLETED' && !ready;
                    return (
                      <li key={item.id} className="flex min-h-14 flex-wrap items-center gap-x-4 gap-y-2 py-3">
                        <div className="min-w-0 flex-1">
                          <p className="text-body-md">
                            {t('account.exportOf', { date: format.date(item.requestedAt, 'dateTime') })}
                          </p>
                          {ready && (
                            <p className="text-body-sm text-fg-muted">
                              {t('account.exportUntil', { date: format.date(item.downloadExpiresAt!) })}
                            </p>
                          )}
                        </div>
                        {ready ? (
                          <Button
                            size="sm"
                            label={t('account.exportDownload')}
                            loading={download.isPending && download.variables === item.id}
                            onClick={() => download.mutate(item.id)}
                          />
                        ) : (
                          <Badge
                            variant={ended ? 'neutral' : variant}
                            label={t(ended ? 'account.exportEnded' : text)}
                          />
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
              {waits ? (
                <p className="text-body-sm text-fg-muted">
                  {t('account.exportNext', { date: format.date(new Date(nextAt).toISOString(), 'dayLong') })}
                </p>
              ) : (
                <div>
                  <Button
                    label={t('account.exportRequest')}
                    loading={request.isPending}
                    onClick={() => request.mutate()}
                  />
                </div>
              )}
            </div>
          );
        }}
      </QueryView>
      {dialog}
    </SettingsSection>
  );
}
