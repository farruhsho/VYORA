import type { ReactNode } from 'react';
import { I18nProvider } from '@/i18n/provider';
import { resolveMessages } from '@/i18n/resolve';
import { CLIENT_NAMESPACES } from '@/i18n/server';
import { staffLocale } from '@/i18n/staff-locale';

/**
 * Messages of the owner's screens. The staff layout now sends the `account` namespace (the fresh confirmation, G-REAUTH)
 * and `economy` itself; this wrapper stays so that a page of these screens keeps its messages wherever it is mounted.
 */
export async function OwnerText({ children }: { children: ReactNode }) {
  const locale = await staffLocale();
  return (
    <I18nProvider locale={locale} messages={resolveMessages(locale.code, CLIENT_NAMESPACES.staff)}>
      {children}
    </I18nProvider>
  );
}
