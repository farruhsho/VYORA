import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { SignedInDevices } from '@/features/account/SignedInDevices';
import { localeFromSegment } from '@/i18n/locales';
import { getI18n } from '@/i18n/server';
import { pageMetadata } from '@/lib/seo/metadata';

type Props = PageProps<'/[locale]/settings/security'>;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = localeFromSegment((await params).locale);
  if (!locale) notFound();
  const { t } = getI18n(locale);
  return pageMetadata({
    locale,
    path: '/settings/security',
    title: t('account.securityTitle'),
    index: false,
  });
}

export default async function SecurityPage({ params }: Props) {
  const locale = localeFromSegment((await params).locale);
  if (!locale) notFound();
  return (
    <>
      <h1 className="mb-8 type-headline-lg">{getI18n(locale).t('account.securityTitle')}</h1>
      <SignedInDevices />
    </>
  );
}
