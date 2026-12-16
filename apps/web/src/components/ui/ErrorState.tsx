'use client';

import { useI18n } from '@/i18n/provider';
import { describeError } from '@/lib/api/errors';
import { EmptyState } from './EmptyState';

/** The error of a query, in words, with a way out. `onRetry` is usually `() => query.refetch()`. */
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
