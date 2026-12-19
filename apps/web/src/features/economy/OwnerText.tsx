import type { ReactNode } from 'react';
import { I18nProvider } from '@/i18n/provider';
import { resolveMessages } from '@/i18n/resolve';
import { CLIENT_NAMESPACES } from '@/i18n/server';
import { staffLocale } from '@/i18n/staff-locale';

/**
 * Messages of the owner's screens. The staff layout now sends the `account` namespace of their fresh confirmation
 * (G-REAUTH) and the `economy` namespace itself; this provider stays so these pages keep the staff locale on their own.
 */
export async function OwnerText({ children }: { children: ReactNode }) {
  const locale = await staffLocale();
  return (
    <I18nProvider locale={locale} messages={resolveMessages(locale.code, CLIENT_NAMESPACES.staff)}>
      {children}
    </I18nProvider>
  );
}
