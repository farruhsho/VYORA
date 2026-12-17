'use client';

import { Banner } from '@/components/ui/Banner';
import { useI18n } from '@/i18n/provider';
import { useOnline } from '@/lib/utils/useOnline';

/**
 * "You're offline" (SCREENS 0.2 Off). The live region stays on the page, so the change is announced when it happens;
 * the banner inside it appears only without a network.
 */
export function OfflineBanner({ body, className }: { body?: string; className?: string }) {
  const { t } = useI18n();
  const online = useOnline();
  return (
    <div role="status" className={online ? undefined : className} data-testid="app-offline">
      {!online && (
        <Banner
          variant="warning"
          title={t('common.offlineTitle')}
          body={body ?? t('viewer.offlineBody')}
          live={false}
        />
      )}
    </div>
  );
}
