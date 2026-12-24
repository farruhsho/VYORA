'use client';

import type { AdminAdConfig } from '@platform/contracts';
import { securityRoutes } from '@platform/contracts/dist/routes/security.routes';
import { useQuery } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import type { Environment } from '@/components/shell/StaffShell';
import { Badge, type BadgeVariant } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { HelpTip } from '@/components/ui/HelpTip';
import { LoadingRegion, Skeleton } from '@/components/ui/Skeleton';
import { useFlags } from '@/features/settings/platform/Flags';
import { useI18n } from '@/i18n/provider';
import { apiFor } from '@/lib/api/client';
import { useSession } from '@/lib/session/provider';
import { keys } from './api';
import { GoogleAdsDialog, type GoogleAdsStep } from './GoogleAdsDialog';
import { googleAdsOf, type GoogleAds } from './GoogleAdsState';
import { servingRule, useRewardPolicies } from './RewardPolicies';
import { useEconomyText } from './useEconomyText';

const securityApi = apiFor({ security: securityRoutes });

const BADGE: Record<GoogleAds['state'], BadgeVariant> = {
  NONE: 'neutral',
  TEST: 'info',
  STOPPED: 'warning',
  LIVE: 'success',
};

interface GoogleAdsNow extends GoogleAds {
  lastProofAt: string | null | undefined;
  /** The switches are still being read: nothing is claimed before they are known. */
  isLoading: boolean;
  /** The question for the password, which the switches may need. */
  dialog: ReactNode;
}

/** AdMob with everything else that decides whether an ad of Google can open an episode. */
function useGoogleAds(config: AdminAdConfig, environment: Environment): GoogleAdsNow {
  const { can } = useSession();
  const { query: flags, dialog } = useFlags(can('platform.flags.edit'));
  // The callbacks that the server has verified, as in the security center.
  const callbacks = useQuery({
    queryKey: [...keys.ads, 'callbacks'],
    queryFn: ({ signal }) => securityApi.security.listWebhookSources(undefined, { signal }),
    enabled: environment !== 'DEV' && can('security.center'),
  });
  const policies = useRewardPolicies();
  const rule = policies.data && servingRule(policies.data.items, null, 'ANDROID');
  const lastProofAt =
    callbacks.data &&
    (callbacks.data.items.find(({ source }) => source === 'ADMOB_SSV')?.lastVerifiedAt ?? null);
  const google = googleAdsOf(config, {
    environment,
    stopped:
      flags.data?.items.some(
        ({ key, isKillSwitch, enabled }) =>
          (key === 'ads' || key === 'rewarded_unlocks') && isKillSwitch && !enabled,
      ) ?? false,
    ruleOff: rule !== undefined && !rule.isEnabled,
    lastProofAt,
  });
  const isLoading = google.state !== 'NONE' && [flags, callbacks, policies].some((query) => query.isLoading);
  return { ...google, lastProofAt, isLoading, dialog };
}

/** The first thing on the ads page: whether ads of Google run, in one line, and the one button that moves it on. */
export function GoogleAdsCard({ config, environment }: { config: AdminAdConfig; environment: Environment }) {
  const e = useEconomyText();
  const { format } = useI18n();
  const google = useGoogleAds(config, environment);
  const { state, reason, provider, isLoading } = google;
  const [step, setStep] = useState<GoogleAdsStep | null>(null);
  return (
    <section aria-labelledby="google-ads-title" data-testid="app-google-ads">
      <Card as="div">
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-4">
          <div className="min-w-0 flex-[1_1_20rem]">
            <div className="flex flex-wrap items-center gap-x-2">
              <h2 id="google-ads-title" className="type-title-lg">
                {e('googleAdsTitle')}
              </h2>
              {!isLoading && <Badge variant={BADGE[state]} label={e(`googleAdsState_${state}`)} />}
              <HelpTip about={e('googleAdsTitle')} testId="app-google-ads-help">
                {e('googleAdsHelp')}
              </HelpTip>
            </div>
            {isLoading ? (
              <LoadingRegion className="mt-2">
                <Skeleton />
              </LoadingRegion>
            ) : (
              <p className="mt-2 text-body-md" data-testid="app-google-ads-why">
                {reason === 'LIVE'
                  ? e('googleAdsWhy_LIVE', { when: format.date(google.lastProofAt!, 'dateTime') })
                  : e(`googleAdsWhy_${reason}`)}
              </p>
            )}
            <p className="mt-1 text-body-sm text-fg-muted">{e('googleAdsSite')}</p>
          </div>
          {provider && (
            <Button
              variant={state === 'NONE' ? 'primary' : 'secondary'}
              label={e(state === 'NONE' ? 'googleAdsConnect' : 'googleAdsNext')}
              onClick={() => setStep(state === 'NONE' ? 1 : 3)}
              testId="app-google-ads-open"
            />
          )}
        </div>
      </Card>
      {step !== null && provider && (
        <GoogleAdsDialog
          google={google}
          provider={provider}
          placements={config.placements}
          online={environment !== 'DEV'}
          start={step}
          onClose={() => setStep(null)}
        />
      )}
      {google.dialog}
    </section>
  );
}
