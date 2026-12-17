'use client';

import { Banner } from '@/components/ui/Banner';
import { useI18n } from '@/i18n/provider';
import { useOnline } from './request';

/** What is on the page was loaded earlier, and nothing can be changed right now. */
export function OfflineNotice() {
  const { t } = useI18n();
  if (useOnline()) return null;
  return (
    <div className="mb-6">
      <Banner variant="warning" title={t('common.offlineTitle')} body={t('account.offlineBody')} />
    </div>
  );
}
