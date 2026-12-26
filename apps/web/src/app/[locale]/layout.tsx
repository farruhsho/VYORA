import type { Metadata, Viewport } from 'next';
import { notFound } from 'next/navigation';
import { connection } from 'next/server';
import { NavigationSplash } from '@/components/brand/NavigationSplash';
import { LOCALES, localeFromSegment } from '@/i18n/locales';
import { resolveMessages } from '@/i18n/resolve';
import { CLIENT_NAMESPACES } from '@/i18n/server';
import { rootMetadata } from '@/lib/seo/metadata';
import { sessionHints } from '@/lib/session/server';
import { Providers } from '../providers';
import '../fonts';
import '../globals.css';

/** Any other first segment is not a language and answers 404. */
export const dynamicParams = false;
export const generateStaticParams = () => LOCALES.map(({ segment }) => ({ locale: segment }));

export const generateMetadata = (): Metadata => rootMetadata();
export const viewport: Viewport = { themeColor: '#0A0C10', colorScheme: 'dark', viewportFit: 'cover' };

/** Root of the viewer site: language, direction, fonts, providers. Studio and Admin have their own root. */
export default async function ViewerRoot({ children, params }: LayoutProps<'/[locale]'>) {
  const locale = localeFromSegment((await params).locale);
  if (!locale) notFound();
  // Rendered per request, because every request has its own script nonce.
  await connection();
  return (
    <html lang={locale.code} dir={locale.dir} data-theme="dark">
      <body>
        <Providers
          locale={locale}
          messages={resolveMessages(locale.code, CLIENT_NAMESPACES.viewer)}
          session={{ ...(await sessionHints()), allowGuest: true }}
        >
          {children}
          <NavigationSplash />
        </Providers>
      </body>
    </html>
  );
}
