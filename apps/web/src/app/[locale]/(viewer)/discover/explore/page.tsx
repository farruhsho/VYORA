import type { Metadata } from 'next';
import { routes } from '@/config/routes';
import { ExploreScreen } from '@/features/browse/ExploreScreen';
import { EXPLORE_PAGE, isPlain, readFilters } from '@/features/browse/filters';
import { catalog, from, loadGenres, loadLanguages } from '@/features/browse/load';
import { DiscoverCrumbs } from '@/features/discover/DiscoverCrumbs';
import { pageI18n } from '@/i18n/page';
import { cached } from '@/lib/api/server';
import { pageMetadata } from '@/lib/seo/metadata';

type Props = PageProps<'/[locale]/discover/explore'>;

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const { locale, t } = await pageI18n(params);
  return pageMetadata({
    locale,
    path: routes.explore,
    title: t('viewer.exploreTitle'),
    description: t('viewer.exploreDescription'),
    index: isPlain(readFilters(from(await searchParams))),
  });
}

export default async function ExplorePage({ params, searchParams }: Props) {
  const { locale, t } = await pageI18n(params);
  const { audio, subtitles, status, contentType, sort, allLanguages } = readFilters(from(await searchParams));
  const api = await catalog();
  const [published, genres, languages, collections] = await Promise.all([
    api.listSeries(
      {
        query: {
          locale: locale.code,
          limit: EXPLORE_PAGE,
          audio,
          subtitles,
          status,
          contentType,
          sort,
          allLanguages,
        },
      },
      cached(),
    ),
    loadGenres(locale.code),
    loadLanguages(),
    api.listCollections({ query: { locale: locale.code } }, cached()).then(
      ({ items }) => items,
      () => [],
    ),
  ]);
  return (
    <>
      <DiscoverCrumbs current="explore" />
      <h1 className="sr-only">{t('viewer.exploreTitle')}</h1>
      <ExploreScreen published={published} genres={genres} languages={languages} collections={collections} />
    </>
  );
}
