import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Discover } from '@/features/discover/Discover';
import { localeFromSegment } from '@/i18n/locales';
import { getI18n } from '@/i18n/server';
import { pageMetadata } from '@/lib/seo/metadata';

type Props = PageProps<'/[locale]/discover'>;

async function i18nOf(params: Props['params']) {
  const locale = localeFromSegment((await params).locale);
  if (!locale) notFound();
  return getI18n(locale);
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale, t } = await i18nOf(params);
  return pageMetadata({
    locale,
    path: '/discover',
    title: t('viewer.discoverTitle'),
    description: t('viewer.discoverDescription'),
    index: true,
  });
}

export default async function DiscoverPage({ params }: Props) {
  const { t } = await i18nOf(params);
  return (
    <>
      <h1 className="sr-only">{t('viewer.discoverTitle')}</h1>
      <Discover />
    </>
  );
}
