import type { CatalogGenrePage } from '@platform/contracts';
import type { Metadata } from 'next';
import { cache } from 'react';
import { routes } from '@/config/routes';
import { GENRE_PAGE, isPlain, readFilters, type ListFilters } from '@/features/browse/filters';
import { GenreScreen } from '@/features/browse/GenreScreen';
import { catalog, from, loadIntro } from '@/features/browse/load';
import { localizePath } from '@/i18n/locales';
import { pageI18n } from '@/i18n/page';
import { cached } from '@/lib/api/server';
import { breadcrumbList, JsonLd } from '@/lib/seo/JsonLd';
import { catalogMetadata, loadSeoPage, orNotFound, requireSlug } from '@/lib/seo/catalogPage';

type Props = PageProps<'/[locale]/discover/genre/[slug]'>;

/** One call for the metadata and the page. The filters travel as text: two objects are never the same to `cache`. */
const load = cache(async (slug: string, locale: string, filters: string): Promise<CatalogGenrePage> => {
  const { genre: _genre, ...used } = JSON.parse(filters) as ListFilters;
  const api = await catalog();
  return orNotFound(
    api.getGenre({ params: { slug }, query: { locale, limit: GENRE_PAGE, ...used } }, cached()),
  );
});

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const { locale, t } = await pageI18n(params);
  const filters = readFilters(from(await searchParams));
  const { genre } = await load((await params).slug, locale.code, JSON.stringify(filters));
  const path = routes.genre(genre.slug);
  return catalogMetadata({
    locale,
    path: filters.page > 1 ? `${path}?page=${filters.page}` : path,
    title: t('viewer.genreTitle', { name: genre.name }),
    description: t('viewer.genreDescription', { name: genre.name, n: genre.seriesCount }),
    seo: await loadSeoPage('GENRE', genre.id, locale.code),
    index: isPlain(filters),
    image: genre.cover,
  });
}

export default async function GenrePage({ params, searchParams }: Props) {
  const { locale, t } = await pageI18n(params);
  const { slug } = await params;
  const filters = readFilters(from(await searchParams));
  const page = await load(slug, locale.code, JSON.stringify(filters));
  requireSlug(slug, page.genre.slug, locale, routes.genre(page.genre.slug));
  const path = (to: string) => localizePath(to, locale);
  return (
    <>
      <JsonLd
        data={breadcrumbList([
          { label: t('viewer.discoverTitle'), href: path(routes.discover) },
          { label: t('viewer.tabExplore'), href: path(routes.explore) },
          { label: page.genre.name },
        ])}
      />
      <GenreScreen published={page} intro={await loadIntro('GENRE', page.genre.id, locale.code)} />
    </>
  );
}
