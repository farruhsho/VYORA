import { notFound } from 'next/navigation';
import { ViewerFrame } from '@/components/shell/ViewerFrame';
import { localeFromSegment } from '@/i18n/locales';
import { AccountGate } from '@/lib/session/gates';

/** Pages that need an account: the viewer shell behind a guard. */
export default async function AccountLayout({ children, params }: LayoutProps<'/[locale]'>) {
  const locale = localeFromSegment((await params).locale);
  if (!locale) notFound();
  return (
    <ViewerFrame>
      <AccountGate locale={locale}>
        <div className="mx-auto w-full max-w-190 px-4 py-6 md:px-8 md:py-10">{children}</div>
      </AccountGate>
    </ViewerFrame>
  );
}
