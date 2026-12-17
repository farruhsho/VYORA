'use client';

import { MapPinOff } from 'lucide-react';
import { useI18n } from '@/i18n/provider';
import { PageMessage } from './PageMessage';

/** The service is not open where this person is (BR-1406). Trying again would not help, an existing account does. */
export function RegionNotServed() {
  const { t, path } = useI18n();
  return (
    <PageMessage
      icon={MapPinOff}
      title={t('viewer.regionTitle')}
      body={t('viewer.regionBody')}
      action={{ label: t('nav.signIn'), href: path('/login') }}
    />
  );
}
