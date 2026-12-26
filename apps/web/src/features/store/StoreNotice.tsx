'use client';

import type { ProductAvailability } from '@platform/contracts';
import { useQuery } from '@tanstack/react-query';
import { TvMinimalPlay } from 'lucide-react';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { walletApi } from '@/features/wallet/queries';
import { useI18n } from '@/i18n/provider';

const TEXT = {
  AWAITING_CONFIGURATION: ['access.storeLaterTitle', 'access.storeLaterBody'],
  SWITCHED_OFF: ['access.storePausedTitle', 'access.storePausedBody'],
  NOT_IN_REGION: ['access.storeRegionTitle', 'access.storeRegionBody'],
  ADULT_REQUIRED: ['access.storeAdultTitle', 'access.adultOnly'],
  WALLET_FROZEN: ['access.storeFrozenTitle', 'access.walletFrozen'],
  BLOCKED: ['access.storeBlockedTitle', 'access.storeBlockedBody'],
} as const satisfies Record<Exclude<ProductAvailability, 'AVAILABLE'>, readonly [string, string]>;

/** Payment is simply not there yet: the way without paying is worth offering. */
const NOT_CONNECTED: readonly ProductAvailability[] = ['AWAITING_CONFIGURATION', 'NOT_IN_REGION'];

/**
 * Why nothing can be bought here now, in the words of SCREENS V16 and V17. Payments that are not connected yet say so
 * plainly and offer no way to pay (BR-417). Coming from a locked episode (`returnTo`), and where a rewarded ad can open
 * it, the notice leads back to its sheet, which offers the ad (BR-214).
 */
export function StoreNotice({
  availability,
  returnTo = null,
}: {
  availability: Exclude<ProductAvailability, 'AVAILABLE'>;
  returnTo?: string | null;
}) {
  const { t, path } = useI18n();
  const [title, body] = TEXT[availability];
  const offersAd = useRewardedAds(returnTo !== null && NOT_CONNECTED.includes(availability));
  return (
    <div className="grid gap-3" data-testid="app-store-notice" data-availability={availability}>
      <Banner
        variant={availability === 'AWAITING_CONFIGURATION' ? 'info' : 'warning'}
        title={t(title)}
        body={t(body)}
      />
      {offersAd && returnTo && (
        <div className="grid gap-3 rounded-card border border-line bg-surface-2 p-4" data-testid="app-store-ad">
          <p className="type-title-md">{t('access.storeAdTitle')}</p>
          <p className="text-body-md text-fg-muted">{t('access.storeAdBody')}</p>
          <div>
            <Button
              variant="primary"
              size="lg"
              iconStart={TvMinimalPlay}
              label={t('access.storeAdBack')}
              href={returnTo}
            />
          </div>
        </div>
      )}
      {/* Without it the page ended at the notice: the free episodes are the next step (BR-214). */}
      {!(offersAd && returnTo) && NOT_CONNECTED.includes(availability) && (
        <div>
          <Button
            variant="primary"
            iconStart={TvMinimalPlay}
            label={t('access.storeWatchFree')}
            href={path('/discover')}
            testId="app-store-watch-free"
          />
        </div>
      )}
    </div>
  );
}

/** Does this platform have a rewarded ad unit for this person now? Read only when it matters. */
function useRewardedAds(enabled: boolean): boolean {
  const config = useQuery({
    queryKey: ['ads', 'config'],
    queryFn: ({ signal }) => walletApi.wallet.getAdConfig(undefined, { signal }),
    enabled,
    staleTime: 60_000,
  });
  return (
    enabled &&
    config.data?.status === 'ACTIVE' &&
    config.data.placements.some((placement) => placement.format === 'REWARDED')
  );
}
