'use client';

import { Languages } from 'lucide-react';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import { usersRoutes } from '@platform/contracts/dist/routes/users.routes';
import { IconButton } from '@/components/ui/IconButton';
import { LanguagePicker } from '@/components/ui/LanguagePicker';
import { Sheet } from '@/components/ui/Sheet';
import { LOCALES, LOCALE_COOKIE, localeFromCode, localizePath, type Locale } from '@/i18n/locales';
import { useI18n } from '@/i18n/provider';
import { apiFor } from '@/lib/api/client';

const api = apiFor({ users: usersRoutes });

/** Keeps the choice on this device and, when there is a session, in the account. Then opens the same page again. */
export async function switchLanguage(locale: Locale, pathname: string): Promise<void> {
  const secure = window.location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `${LOCALE_COOKIE}=${locale.segment}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`;
  // The page changes in any case: the cookie is enough for this device.
  await api.users.updatePreferences({ body: { uiLocale: locale.code } }, { timeoutMs: 2500 }).catch(() => {});
  window.location.assign(`${localizePath(pathname, locale)}${window.location.search}`);
}

export function LanguageMenu() {
  const { t, locale } = useI18n();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState<string>();
  return (
    <>
      <IconButton
        icon={Languages}
        label={t('common.chooseLanguage')}
        hasPopup="dialog"
        expanded={open}
        onClick={() => setOpen(true)}
      />
      <Sheet open={open} onClose={() => setOpen(false)} title={t('common.chooseLanguage')} height="full">
        <LanguagePicker
          label={t('common.chooseLanguage')}
          hideLabel
          options={LOCALES.map((option) => ({
            value: option.code,
            label: option.endonym,
            lang: option.code,
          }))}
          value={pending ?? locale.code}
          pending={pending}
          onChange={(code) => {
            const next = localeFromCode(code);
            if (!next || next.code === locale.code) return;
            setPending(code);
            void switchLanguage(next, pathname);
          }}
        />
      </Sheet>
    </>
  );
}
