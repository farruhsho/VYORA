'use client';

import { useRouter } from 'next/navigation';
import { useTransition } from 'react';
import { useI18n } from '@/i18n/provider';
import { EmptyState } from './EmptyState';

/** State of a server-rendered part, with a button that loads it again. */
export function RefreshState({
  title,
  body,
  variant,
}: {
  title: string;
  body: string;
  variant?: 'error' | 'first-use';
}) {
  const { t } = useI18n();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <EmptyState
      title={title}
      body={body}
      variant={variant}
      action={{
        label: t('common.retry'),
        loading: pending,
        variant: 'secondary',
        onClick: () => startTransition(() => router.refresh()),
      }}
    />
  );
}
