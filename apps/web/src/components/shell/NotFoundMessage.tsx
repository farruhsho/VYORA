'use client';

import { SearchX } from 'lucide-react';
import { useI18n } from '@/i18n/provider';
import { PageMessage } from './PageMessage';

export function NotFoundMessage() {
  const { t, path } = useI18n();
  return (
    <PageMessage
      icon={SearchX}
      title={t('common.notFoundTitle')}
      body={t('common.notFoundBody')}
      action={{ label: t('common.goHome'), href: path('/') }}
    />
  );
}
