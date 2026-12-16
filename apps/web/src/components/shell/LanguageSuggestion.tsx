'use client';

import { usePathname } from 'next/navigation';
import { useState, useSyncExternalStore } from 'react';
import { Banner } from '@/components/ui/Banner';
import { LOCALE_COOKIE, localeFromCode, localeFromSegment } from '@/i18n/locales';
import { useI18n } from '@/i18n/provider';
import { readCookie } from '@/lib/api/client';
import { useSession } from '@/lib/session/provider';
import { switchLanguage } from './LanguageMenu';

const DISMISSED = 'app_language_suggestion';
const never = () => () => {};

/** A shared link keeps its language. When the person normally uses another one, they get the choice (N-D2). */
export function LanguageSuggestion() {
  const { t, locale } = useI18n();
  const { me } = useSession();
  const pathname = usePathname();
  const [closed, setClosed] = useState(false);
  const usual = useSyncExternalStore(
    never,
    () =>
      sessionStorage.getItem(DISMISSED)
        ? undefined
        : (me?.uiLocale ?? localeFromSegment(readCookie(LOCALE_COOKIE))?.code),
    () => undefined,
  );
  const target = localeFromCode(usual);
  if (closed || !target || target.code === locale.code) return null;
  return (
    <div className="px-4 pt-2 md:px-8">
      <Banner
        body={t('common.otherLanguageTitle', { language: target.endonym })}
        action={{
          label: t('common.switchLanguage'),
          onClick: () => void switchLanguage(target, pathname),
        }}
        onDismiss={() => {
          sessionStorage.setItem(DISMISSED, '1');
          setClosed(true);
        }}
      />
    </div>
  );
}
