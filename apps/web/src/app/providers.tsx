'use client';

import type { Me } from '@platform/contracts';
import type { ReactNode } from 'react';
import { ToastProvider } from '@/components/ui/Toast';
import type { Locale } from '@/i18n/locales';
import { I18nProvider } from '@/i18n/provider';
import type { Messages } from '@/i18n/translator';
import { QueryProvider } from '@/lib/api/query';
import { SessionProvider } from '@/lib/session/provider';

/** Everything a client component may rely on, in the order the parts need each other. */
export function Providers({
  locale,
  messages,
  session,
  children,
}: {
  locale: Locale;
  messages: Messages;
  session: { hasSession: boolean; hasGuest: boolean; allowGuest: boolean; initialMe?: Me };
  children: ReactNode;
}) {
  return (
    <I18nProvider locale={locale} messages={messages}>
      <ToastProvider>
        <QueryProvider>
          <SessionProvider {...session}>{children}</SessionProvider>
        </QueryProvider>
      </ToastProvider>
    </I18nProvider>
  );
}
