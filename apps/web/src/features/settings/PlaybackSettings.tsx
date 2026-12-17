'use client';

import type { Preferences } from '@platform/contracts';
import { Switch } from '@/components/ui/Choice';
import { LoadingRegion, Skeleton } from '@/components/ui/Skeleton';
import { QueryView } from '@/features/account/QueryView';
import { useI18n } from '@/i18n/provider';
import { SettingsPage } from './SettingsPage';
import { usePreferences } from './usePreferences';

type Toggle = 'autoplayEnabled' | 'dataSaverEnabled' | 'personalizedFeed' | 'reduceMotion';

/**
 * The coin auto-unlock (BR-215) is missing on purpose: it comes with the wallet. A switch that cannot spend anything yet
 * would be a promise.
 */
const TOGGLES = [
  { key: 'autoplayEnabled', label: 'account.autoplay', help: 'account.autoplayHelp' },
  { key: 'dataSaverEnabled', label: 'account.dataSaver', help: 'account.dataSaverHelp' },
  { key: 'reduceMotion', label: 'account.reduceMotion', help: 'account.reduceMotionHelp' },
  { key: 'personalizedFeed', label: 'account.personalFeed', help: 'account.personalFeedHelp' },
] as const satisfies readonly { key: Toggle; label: string; help: string }[];

export function PlaybackSettings() {
  const { t } = useI18n();
  const { query, change } = usePreferences();
  return (
    <SettingsPage current="playback" title={t('account.playbackTitle')}>
      <QueryView
        query={query}
        skeleton={
          <LoadingRegion className="grid gap-4">
            {TOGGLES.map(({ key }) => (
              <Skeleton key={key} shape="row" />
            ))}
          </LoadingRegion>
        }
      >
        {(preferences: Preferences) => (
          <div className="grid divide-y divide-line-subtle border-y border-line-subtle">
            {TOGGLES.map(({ key, label, help }) => (
              <div key={key} className="py-2">
                <Switch
                  label={t(label)}
                  description={t(help)}
                  checked={preferences[key]}
                  onChange={(on) => change({ [key]: on })}
                />
              </div>
            ))}
          </div>
        )}
      </QueryView>
    </SettingsPage>
  );
}
