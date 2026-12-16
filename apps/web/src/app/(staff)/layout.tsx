import type { Metadata, Viewport } from 'next';
import { connection } from 'next/server';
import { resolveMessages } from '@/i18n/resolve';
import { CLIENT_NAMESPACES } from '@/i18n/server';
import { staffLocale } from '@/i18n/staff-locale';
import { rootMetadata } from '@/lib/seo/metadata';
import { readSession, sessionHints } from '@/lib/session/server';
import { Providers } from '../providers';
import '../fonts';
import '../globals.css';

export const generateMetadata = (): Metadata => ({
  ...rootMetadata(),
  robots: { index: false, follow: false },
});
export const viewport: Viewport = { themeColor: '#0A0C10', colorScheme: 'dark' };

/** Root of Creator Studio and Admin. */
export default async function StaffRoot({ children }: { children: React.ReactNode }) {
  await connection();
  const [locale, session, hints] = await Promise.all([staffLocale(), readSession(), sessionHints()]);
  return (
    <html lang={locale.code} dir={locale.dir} data-theme="dark">
      <body>
        <Providers
          locale={locale}
          messages={resolveMessages(locale.code, CLIENT_NAMESPACES.staff)}
          session={{
            ...hints,
            allowGuest: false,
            initialMe: session.status === 'user' ? session.me : undefined,
          }}
        >
          {children}
        </Providers>
      </body>
    </html>
  );
}
