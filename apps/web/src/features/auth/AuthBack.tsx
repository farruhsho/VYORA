'use client';

import { ChevronLeft } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { Button } from '@/components/ui/Button';
import { routes } from '@/config/routes';
import { useI18n } from '@/i18n/provider';
import { safeNext } from '@/lib/session/next-path';

/**
 * The way out of a sign-in page on a phone, where these pages have no tabs: back to the page that asked for the account
 * (`next`), else to the catalogue.
 */
export function AuthBack() {
  const { t, path } = useI18n();
  const next = useSearchParams().get('next');
  return (
    <div className="-ms-2 pb-2">
      <Button
        variant="link"
        iconStart={ChevronLeft}
        label={t('common.back')}
        href={safeNext(next, path(routes.discover))}
        testId="app-auth-back"
      />
    </div>
  );
}
