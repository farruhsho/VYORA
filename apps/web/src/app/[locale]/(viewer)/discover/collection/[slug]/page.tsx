import type { CatalogCollectionPage } from '@platform/contracts';
import type { Metadata } from 'next';
import { cache } from 'react';
import { routes } from '@/config/routes';
import { CollectionScreen } from '@/features/browse/CollectionScreen';
import { COLLECTION_PAGE, isPlain, readFilters } from '@/features/browse/filters';
import { catalog, from, loadIntro } from '@/features/browse/load';
import { localizePath } from '@/i18n/locales';
import { pageI18n } from '@/i18n/page';
import { cached } from '@/lib/api/server';
import { breadcrumbList, JsonLd } from '@/lib/seo/JsonLd';
import { catalogMetadata, loadSeoPage, orNotFound, requireSlug } from '@/lib/seo/catalogPage';

type Props = PageProps<'/[locale]/discover/collection/[slug]'>;

const load = cache(
  async (slug: string, locale: string, page: number, allLanguages?: true): Promise<CatalogCollectionPage> => {
    const api = await catalog();
    return orNotFound(
      api.getCollection(
        { params: { slug }, query: { locale, limit: COLLECTION_PAGE, page, allLanguages } },
        cached(),
      ),
    );
  },
);

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const { locale } = await pageI18n(params);
  const filters = readFilters(from(await searchParams));
  const { slug } = await params;
  const { collection } = await load(slug, locale.code, filters.page, filters.allLanguages);
  const path = routes.collection(collection.slug);
  return catalogMetadata({
    locale,
    path: filters.page > 1 ? `${path}?page=${filters.page}` : path,
    title: collection.title,
    description: collection.subtitle,
    seo: await loadSeoPage('COLLECTION', collection.id, locale.code),
    index: isPlain(filters),
    image: collection.cover,
  });
}

export default async function CollectionPage({ params, searchParams }: Props) {
  const { locale, t } = await pageI18n(params);
  const { slug } = await params;
  const { page, allLanguages } = readFilters(from(await searchParams));
  const published = await load(slug, locale.code, page, allLanguages);
  const { collection } = published;
  requireSlug(slug, collection.slug, locale, routes.collection(collection.slug));
  const path = (to: string) => localizePath(to, locale);
  return (
    <>
      <JsonLd
        data={breadcrumbList([
          { label: t('viewer.discoverTitle'), href: path(routes.discover) },
          { label: t('viewer.tabExplore'), href: path(routes.explore) },
          { label: collection.title },
        ])}
      />
      <CollectionScreen
        published={published}
        intro={await loadIntro('COLLECTION', collection.id, locale.code)}
      />
    </>
  );
}
