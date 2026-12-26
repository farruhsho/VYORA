import type { EpisodePage } from '@platform/contracts';
import { catalogRoutes } from '@platform/contracts/dist/routes/catalog.routes';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { routes } from '@/config/routes';
import { WatchScreen } from '@/features/watch/WatchScreen';
import { localizePath, type Locale } from '@/i18n/locales';
import { pageI18n } from '@/i18n/page';
import { cached, publicApi } from '@/lib/api/server';
import { breadcrumbList, JsonLd } from '@/lib/seo/JsonLd';
import { catalogMetadata, orNotFound, requireSlug } from '@/lib/seo/catalogPage';

type Props = PageProps<'/[locale]/series/[slug]/ep/[number]'>;

const loadEpisode = cache(async (slug: string, number: string, locale: string): Promise<EpisodePage> => {
  const episodeNumber = Number(number);
  if (!/^[1-9]\d{0,5}$/.test(number)) notFound();
  const api = await publicApi({ catalog: catalogRoutes });
  return orNotFound(
    api.catalog.getEpisodePage({ params: { slug, episodeNumber }, query: { locale } }, cached()),
  );
});

async function load(params: Props['params'], locale: Locale): Promise<EpisodePage> {
  const { slug, number } = await params;
  return loadEpisode(decodeURIComponent(slug), number, locale.code);
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale, t } = await pageI18n(params);
  const page = await load(params, locale);
  const { series, episode } = page;
  const film = series.contentType === 'FILM';
  return catalogMetadata({
    locale,
    path: routes.episode(series, episode.number),
    title: film
      ? t('viewer.watchFilm', { title: series.title })
      : t('viewer.episodeOf', { title: series.title, n: episode.number }),
    description: page.recap ?? page.seriesSynopsis,
    image: [episode.thumbnail, series.cover, series.poster],
    type: 'video.episode',
  });
}

export default async function EpisodeScreen({ params, searchParams }: Props) {
  const { locale, t } = await pageI18n(params);
  const page = await load(params, locale);
  const { series, episode } = page;
  requireSlug(
    (await params).slug,
    series.slug,
    locale,
    routes.episode(series, episode.number),
    await searchParams,
  );
  return (
    <>
      <JsonLd
        data={breadcrumbList([
          { label: t('viewer.discoverTitle'), href: localizePath(routes.discover, locale) },
          { label: series.title, href: localizePath(routes.series(series), locale) },
          { label: t('access.episode', { n: episode.number }) },
        ])}
      />
      <WatchScreen key={series.id} page={page} />
    </>
  );
}
