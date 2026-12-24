'use client';

import { useI18n } from '@/i18n/provider';
import { describeError, ReauthCancelled } from '@/lib/api/errors';
import { EmptyState } from './EmptyState';

/**
 * The error of a query, in words, with a way out. `onRetry` is usually `() => query.refetch()`. A password that was not
 * given is no error: the page says what it waits for, and the button asks again.
 */
export function ErrorState({
  error,
  onRetry,
  compact,
}: {
  error: unknown;
  onRetry?: () => void;
  compact?: boolean;
}) {
  const { t } = useI18n();
  if (error instanceof ReauthCancelled) {
    return (
      <EmptyState
        variant="permission"
        title={t('account.reauthTitle')}
        body={t('account.reauthBody')}
        compact={compact}
        action={onRetry && { label: t('common.continue'), onClick: onRetry }}
      />
    );
  }
  const { message, reference } = describeError(t, error);
  return (
    <EmptyState
      variant="error"
      title={t('common.errorTitle')}
      body={message}
      reference={reference}
      compact={compact}
      action={onRetry && { label: t('common.retry'), onClick: onRetry }}
    />
  );
}
