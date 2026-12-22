'use client';

import { SearchX } from 'lucide-react';
import { PageMessage } from '@/components/shell/PageMessage';
import { useI18n } from '@/i18n/provider';

/** The 404 inside the admin or the Studio: the menu stays, and the way back leads to the same area, not to the viewer site. */
export function StaffNotFound({ app }: { app: 'admin' | 'studio' }) {
  const { t } = useI18n();
  return (
    <PageMessage
      icon={SearchX}
      title={t('content.notFoundTitle')}
      body={app === 'admin' ? t('content.notFoundBody') : t('content.notFoundBodyStudio')}
      action={
        app === 'admin'
          ? { label: t('content.backToAdmin'), href: '/admin' }
          : { label: t('content.backToStudio'), href: '/studio' }
      }
    />
  );
}
