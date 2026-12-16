import type { Metadata } from 'next';
import { connection } from 'next/server';
import { NotFoundMessage } from '@/components/shell/NotFoundMessage';
import { SITE } from '@/config/site';
import { resolveMessages } from '@/i18n/resolve';
import { getI18n } from '@/i18n/server';
import { staffLocale } from '@/i18n/staff-locale';
import { I18nProvider } from '@/i18n/provider';
import './fonts';
import './globals.css';

export async function generateMetadata(): Promise<Metadata> {
  return {
    title: `${getI18n(await staffLocale()).t('common.notFoundTitle')} · ${SITE.name}`,
    robots: { index: false },
  };
}

/** Addresses outside of every root layout, such as a file that does not exist. */
export default async function GlobalNotFound() {
  await connection();
  const locale = await staffLocale();
  return (
    <html lang={locale.code} dir={locale.dir} data-theme="dark">
      <body>
        <I18nProvider locale={locale} messages={resolveMessages(locale.code, ['common'])}>
          <main>
            <NotFoundMessage />
          </main>
        </I18nProvider>
      </body>
    </html>
  );
}
