import type { Metadata } from 'next';
import { routes } from '@/config/routes';
import { loadRelated, loadSeries } from '@/features/series/load';
import { SeriesScreen } from '@/features/series/SeriesScreen';
import { localizePath } from '@/i18n/locales';
import { pageI18n } from '@/i18n/page';
import { breadcrumbList, JsonLd } from '@/lib/seo/JsonLd';
import { catalogMetadata, loadSeoPage, requireSlug } from '@/lib/seo/catalogPage';

type Props = PageProps<'/[locale]/series/[slug]'>;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale, t } = await pageI18n(params);
  const series = await loadSeries(decodeURIComponent((await params).slug), locale.code);
  return catalogMetadata({
    locale,
    path: routes.series(series),
    title: t(series.contentType === 'FILM' ? 'viewer.filmTitle' : 'viewer.seriesTitle', {
      title: series.title,
    }),
    description: series.synopsis ?? series.tagline,
    seo: await loadSeoPage('SERIES', series.id, locale.code),
    image: series.cover ?? series.poster,
    type: 'video.tv_show',
  });
}

export default async function SeriesPage({ params }: Props) {
  const { locale, t } = await pageI18n(params);
  const { slug } = await params;
  const series = await loadSeries(decodeURIComponent(slug), locale.code);
  requireSlug(slug, series.slug, locale, routes.series(series));
  const related = await loadRelated(series.id, locale.code);
  const [genre] = series.genres;
  const { trailer } = series;
  const path = (to: string) => localizePath(to, locale);

  return (
    <>
      <JsonLd
        data={breadcrumbList([
          { label: t('viewer.discoverTitle'), href: path(routes.discover) },
          ...(genre ? [{ label: genre.name, href: path(routes.genre(genre.slug)) }] : []),
          { label: series.title },
        ])}
      />
      {trailer?.contentUrl && (
        <JsonLd
          data={{
            '@type': 'VideoObject',
            name: trailer.title ?? series.title,
            description: series.synopsis ?? series.title,
            thumbnailUrl: trailer.poster?.url ?? series.cover?.url ?? series.poster?.url,
            uploadDate: trailer.publishedAt,
            duration: trailer.durationMs ? `PT${Math.round(trailer.durationMs / 1000)}S` : undefined,
            contentUrl: trailer.contentUrl,
          }}
        />
      )}
      <SeriesScreen key={series.id} series={series} related={related} />
    </>
  );
}
