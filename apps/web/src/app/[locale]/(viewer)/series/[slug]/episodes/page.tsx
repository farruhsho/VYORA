import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { routes } from '@/config/routes';
import { EpisodesScreen } from '@/features/series/EpisodesScreen';
import { loadSeries } from '@/features/series/load';
import { localizePath } from '@/i18n/locales';
import { pageI18n } from '@/i18n/page';
import { locationOf, requireSlug } from '@/lib/seo/catalogPage';
import { pageMetadata } from '@/lib/seo/metadata';

type Props = PageProps<'/[locale]/series/[slug]/episodes'>;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale, t } = await pageI18n(params);
  const series = await loadSeries(decodeURIComponent((await params).slug), locale.code);
  // The series page is the one to find: this list says nothing that is not there.
  return pageMetadata({
    locale,
    path: routes.episodes(series),
    title: t('viewer.episodesTitle', { title: series.title }),
    index: false,
  });
}

export default async function EpisodesPage({ params, searchParams }: Props) {
  const { locale } = await pageI18n(params);
  const { slug } = await params;
  const series = await loadSeries(decodeURIComponent(slug), locale.code);
  requireSlug(slug, series.slug, locale, routes.episodes(series), await searchParams);
  if (series.contentType === 'FILM') redirect(locationOf(localizePath(routes.series(series), locale)));
  return <EpisodesScreen key={series.id} series={series} />;
}
