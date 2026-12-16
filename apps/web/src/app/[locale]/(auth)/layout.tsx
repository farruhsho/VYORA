import { notFound } from 'next/navigation';
import { SiteHeader } from '@/components/shell/SiteHeader';
import { SkipLink } from '@/components/shell/SkipLink';
import { localeFromSegment } from '@/i18n/locales';
import { getI18n } from '@/i18n/server';

/** One column, one task. */
export default async function AuthLayout({ children, params }: LayoutProps<'/[locale]'>) {
  const locale = localeFromSegment((await params).locale);
  if (!locale) notFound();
  return (
    <div className="flex min-h-dvh flex-col">
      <SkipLink label={getI18n(locale).t('common.skipToContent')} />
      <SiteHeader account={false} />
      <main
        id="main"
        tabIndex={-1}
        className="mx-auto grid w-full max-w-110 flex-1 content-center px-4 py-10 pb-24"
      >
        {children}
      </main>
    </div>
  );
}
