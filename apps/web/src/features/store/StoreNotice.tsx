'use client';

import type { ProductAvailability } from '@platform/contracts';
import { Banner } from '@/components/ui/Banner';
import { useI18n } from '@/i18n/provider';

const TEXT = {
  AWAITING_CONFIGURATION: ['access.storeLaterTitle', 'access.storeLaterBody'],
  SWITCHED_OFF: ['access.storePausedTitle', 'access.storePausedBody'],
  NOT_IN_REGION: ['access.storeRegionTitle', 'access.storeRegionBody'],
  ADULT_REQUIRED: ['access.storeAdultTitle', 'access.adultOnly'],
  WALLET_FROZEN: ['access.storeFrozenTitle', 'access.walletFrozen'],
  BLOCKED: ['access.storeBlockedTitle', 'access.storeBlockedBody'],
} as const satisfies Record<Exclude<ProductAvailability, 'AVAILABLE'>, readonly [string, string]>;

/**
 * Why nothing can be bought here now, in the words of SCREENS V16 and V17. Payments that are not connected yet say so
 * plainly and offer no way to pay (BR-417).
 */
export function StoreNotice({ availability }: { availability: Exclude<ProductAvailability, 'AVAILABLE'> }) {
  const { t } = useI18n();
  const [title, body] = TEXT[availability];
  return (
    <div data-testid="app-store-notice" data-availability={availability}>
      <Banner
        variant={availability === 'AWAITING_CONFIGURATION' ? 'info' : 'warning'}
        title={t(title)}
        body={t(body)}
      />
    </div>
  );
}
