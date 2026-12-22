import type { CatalogLanding } from '@platform/contracts';
import { catalogRoutes } from '@platform/contracts/dist/routes/catalog.routes';
import type { Metadata } from 'next';
import { Suspense } from 'react';
import { BrandSplash } from '@/components/brand/BrandLoader';
import { Discover } from '@/features/discover/Discover';
import { pageI18n } from '@/i18n/page';
import { ApiError } from '@/lib/api/errors';
import { cached, publicApi } from '@/lib/api/server';
import { JsonLd, organization } from '@/lib/seo/JsonLd';
import { pageMetadata } from '@/lib/seo/metadata';

type Props = PageProps<'/[locale]/discover'>;

/** Null when the catalog does not answer. The browser then tries on its own and shows the reason. */
async function loadPublished(locale: string): Promise<CatalogLanding | null> {
  const api = await publicApi({ catalog: catalogRoutes });
  try {
    return await api.catalog.getLanding({ query: { locale } }, cached());
  } catch (error) {
    console.error(`[discover] catalog is not available: ${error instanceof ApiError ? error.code : error}`);
    return null;
  }
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale, t } = await pageI18n(params);
  return pageMetadata({
    locale,
    path: '/discover',
    title: t('viewer.discoverTitle'),
    description: t('viewer.discoverDescription'),
    index: true,
  });
}

export default async function DiscoverPage({ params }: Props) {
  const { locale, t } = await pageI18n(params);
  return (
    <>
      <JsonLd data={organization()} />
      <h1 className="sr-only">{t('viewer.discoverTitle')}</h1>
      {/* The catalog streams in behind the brand loader (no status to lose: always 200). */}
      <Suspense fallback={<BrandSplash label={t('common.loading')} />}>
        <Landing locale={locale.code} />
      </Suspense>
    </>
  );
}

async function Landing({ locale }: { locale: string }) {
  return <Discover published={await loadPublished(locale)} />;
}
