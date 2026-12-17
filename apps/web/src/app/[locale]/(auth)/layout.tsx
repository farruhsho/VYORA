import { notFound } from 'next/navigation';
import { SiteHeader } from '@/components/shell/SiteHeader';
import { SkipLink } from '@/components/shell/SkipLink';
import { localeFromSegment } from '@/i18n/locales';
import { getI18n } from '@/i18n/server';
import { ScreenViews } from '@/lib/analytics/ScreenViews';

/** Pages outside of the app shell: one task or one text. */
export default async function AuthLayout({ children, params }: LayoutProps<'/[locale]'>) {
  const locale = localeFromSegment((await params).locale);
  if (!locale) notFound();
  return (
    <div className="flex min-h-dvh flex-col">
      <SkipLink label={getI18n(locale).t('common.skipToContent')} />
      <SiteHeader account={false} />
      <ScreenViews />
      {children}
    </div>
  );
}
