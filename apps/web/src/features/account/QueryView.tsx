'use client';

import type { UseQueryResult } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { useI18n } from '@/i18n/provider';
import { useSession } from '@/lib/session/provider';

/**
 * Every state of one query: its data, why there is none, or the skeleton. Data that is already there stays visible when
 * a later request fails.
 */
export function QueryView<T>({
  query,
  skeleton,
  compact,
  children,
}: {
  query: Pick<UseQueryResult<T>, 'data' | 'error' | 'isError' | 'isPaused' | 'refetch'>;
  skeleton: ReactNode;
  compact?: boolean;
  children: (data: T) => ReactNode;
}) {
  const { t } = useI18n();
  const session = useSession();
  if (query.data !== undefined) return children(query.data);
  if (query.isPaused) {
    return (
      <EmptyState
        variant="offline"
        compact={compact}
        title={t('common.offlineTitle')}
        body={t('common.offlineBody')}
      />
    );
  }
  if (query.isError) {
    return <ErrorState error={query.error} compact={compact} onRetry={() => void query.refetch()} />;
  }
  // The query waits for a session that could not be opened.
  if (session.status === 'error') {
    return <ErrorState error={session.error} compact={compact} onRetry={session.retry} />;
  }
  return skeleton;
}
