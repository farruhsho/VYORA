import type { ReactNode } from 'react';
import { I18nProvider } from '@/i18n/provider';
import { resolveMessages } from '@/i18n/resolve';
import { CLIENT_NAMESPACES } from '@/i18n/server';
import { staffLocale } from '@/i18n/staff-locale';

/**
 * Messages of the owner's screens. Their changes ask for a fresh confirmation (G-REAUTH), whose dialog speaks with the
 * `account` namespace that the staff layout does not send yet.
 */
export async function OwnerText({ children }: { children: ReactNode }) {
  const locale = await staffLocale();
  return (
    <I18nProvider
      locale={locale}
      messages={resolveMessages(locale.code, [...CLIENT_NAMESPACES.staff, 'account'])}
    >
      {children}
    </I18nProvider>
  );
}
