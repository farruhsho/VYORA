'use client';

import { useRouter } from 'next/navigation';
import { EmptyState } from '@/components/ui/EmptyState';
import { useI18n } from '@/i18n/provider';

/** The API did not answer, so nobody can say whether this person may enter. Nothing is shown until it does. */
export function SessionUnavailable() {
  const { t } = useI18n();
  const router = useRouter();
  return (
    <EmptyState
      variant="error"
      level={1}
      title={t('common.errorTitle')}
      body={t('errors.SERVICE_UNAVAILABLE')}
      action={{ label: t('common.retry'), onClick: () => router.refresh() }}
    />
  );
}
