'use client';

import { useEffect } from 'react';
import { useI18n } from '@/i18n/provider';
import { PageMessage } from './PageMessage';

/** Body of every error.tsx. `digest` is the number under which the server logged the problem. */
export function ErrorMessage({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  const { t } = useI18n();
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <PageMessage
      variant="error"
      title={t('common.unexpectedTitle')}
      body={t('common.unexpectedBody')}
      reference={error.digest && t('errors.reference', { id: error.digest })}
      action={{ label: t('common.retry'), onClick: retry }}
      secondaryAction={{ label: t('common.goHome'), href: '/' }}
    />
  );
}
