'use client';

import type { Preferences } from '@platform/contracts';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import { switchLanguage } from '@/components/shell/LanguageMenu';
import { Switch } from '@/components/ui/Choice';
import { FormField } from '@/components/ui/FormField';
import { Select } from '@/components/ui/Select';
import { LoadingRegion, Skeleton } from '@/components/ui/Skeleton';
import { Spinner } from '@/components/ui/Spinner';
import { QueryView } from '@/features/account/QueryView';
import { LOCALES, localeFromCode } from '@/i18n/locales';
import { useI18n } from '@/i18n/provider';
import { track } from '@/lib/analytics/track';
import { ContentLanguages } from './ContentLanguages';
import { SettingsPage, SettingsSection } from './SettingsPage';
import { usePreferences } from './usePreferences';

/** V23. The language of the interface and the languages of the films are two different choices (LANG-001, LANG-003). */
export function LanguageSettings() {
  const { t, locale } = useI18n();
  const pathname = usePathname();
  const { query, change } = usePreferences();
  const [pending, setPending] = useState<string>();
  const languages = LOCALES.map(({ code, endonym }) => ({
    value: code as string,
    label: endonym,
    lang: code,
  }));

  return (
    <SettingsPage current="language" title={t('account.languageTitle')}>
      <SettingsSection title={t('account.appLanguage')} body={t('account.appLanguageBody')}>
        <div className="flex items-center gap-3">
          <div className="w-full md:max-w-80">
            <Select
              ariaLabel={t('account.appLanguage')}
              options={languages}
              value={pending ?? locale.code}
              onChange={(code) => {
                const next = localeFromCode(code);
                if (!next || next.code === locale.code) return;
                setPending(code);
                track('ui_language_change', { from: locale.code, to: next.code });
                void switchLanguage(next, pathname);
              }}
            />
          </div>
          {pending && <Spinner size={20} label={t('common.loading')} />}
        </div>
      </SettingsSection>
      <QueryView
        query={query}
        skeleton={
          <LoadingRegion className="grid gap-4">
            <Skeleton shape="title" />
            <Skeleton shape="row" />
            <Skeleton shape="row" />
          </LoadingRegion>
        }
      >
        {(preferences: Preferences) => (
          <>
            <SettingsSection title={t('account.watchIn')} body={t('account.watchInBody')}>
              <ContentLanguages
                value={preferences.contentLanguages}
                onChange={(contentLanguages) => change({ contentLanguages })}
              />
            </SettingsSection>
            <SettingsSection title={t('account.subtitles')}>
              <div className="grid gap-4">
                <Switch
                  label={t('account.subtitlesOn')}
                  description={t('account.subtitlesHelp')}
                  checked={preferences.subtitlesEnabled}
                  onChange={(subtitlesEnabled) => change({ subtitlesEnabled })}
                />
                {preferences.subtitlesEnabled && (
                  <div className="w-full md:max-w-80">
                    <FormField label={t('account.subtitleLanguage')}>
                      <Select
                        options={[{ value: '', label: t('account.subtitleFirst') }, ...languages]}
                        value={preferences.subtitleLanguage ?? ''}
                        onChange={(code) => change({ subtitleLanguage: localeFromCode(code)?.code ?? null })}
                      />
                    </FormField>
                  </div>
                )}
              </div>
            </SettingsSection>
          </>
        )}
      </QueryView>
    </SettingsPage>
  );
}
