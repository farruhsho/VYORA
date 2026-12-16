import { SiteHeader } from '@/components/shell/SiteHeader';
import { SkipLink } from '@/components/shell/SkipLink';
import { localeFromSegment } from '@/i18n/locales';
import { getI18n } from '@/i18n/server';
import { SITE } from '@/config/site';
import { notFound } from 'next/navigation';

/** Public pages without the app shell. */
export default async function MarketingLayout({ children, params }: LayoutProps<'/[locale]'>) {
  const locale = localeFromSegment((await params).locale);
  if (!locale) notFound();
  const { t } = getI18n(locale);
  return (
    <div className="relative flex min-h-dvh flex-col">
      <SkipLink label={t('common.skipToContent')} />
      <SiteHeader overlay />
      <main id="main" tabIndex={-1} className="flex-1">
        {children}
      </main>
      <footer className="border-t border-line-subtle px-4 py-8 text-body-sm text-fg-subtle md:px-8">
        © {SITE.name}
      </footer>
    </div>
  );
}
