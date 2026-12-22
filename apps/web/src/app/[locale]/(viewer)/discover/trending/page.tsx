import type { Metadata } from 'next';
import { routes } from '@/config/routes';
import { isPlain, readFilters } from '@/features/browse/filters';
import { catalog, from, loadGenres, loadLanguages } from '@/features/browse/load';
import { TrendingScreen } from '@/features/browse/TrendingScreen';
import { DiscoverCrumbs } from '@/features/discover/DiscoverCrumbs';
import { pageI18n } from '@/i18n/page';
import { cached } from '@/lib/api/server';
import { pageMetadata } from '@/lib/seo/metadata';

type Props = PageProps<'/[locale]/discover/trending'>;

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const { locale, t } = await pageI18n(params);
  return pageMetadata({
    locale,
    path: routes.trending,
    title: t('viewer.trendingTitle'),
    description: t('viewer.trendingDescription'),
    index: isPlain(readFilters(from(await searchParams))),
  });
}

export default async function TrendingPage({ params, searchParams }: Props) {
  const { locale } = await pageI18n(params);
  const { genre, audio, allLanguages } = readFilters(from(await searchParams));
  const [published, genres, languages] = await Promise.all([
    (await catalog()).listTrending({ query: { locale: locale.code, genre, audio, allLanguages } }, cached()),
    loadGenres(locale.code),
    loadLanguages(),
  ]);
  return (
    <>
      <DiscoverCrumbs current="trending" />
      <TrendingScreen published={published} genres={genres} languages={languages} />
    </>
  );
}
