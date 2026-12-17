'use client';

import type { EpisodePage } from '@platform/contracts';
import { catalogRoutes } from '@platform/contracts/dist/routes/catalog.routes';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { MediaImage } from '@/components/media/MediaImage';
import { Rating } from '@/components/media/Rating';
import { Breadcrumbs } from '@/components/shell/Breadcrumbs';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { routes } from '@/config/routes';
import { useI18n } from '@/i18n/provider';
import { apiFor } from '@/lib/api/client';

const api = apiFor({ catalog: catalogRoutes });

/** The text around the player (V31). It is in the HTML of the page, and follows the strip on a wide screen. */
export function EpisodeText({ page, number }: { page: EpisodePage; number: number }) {
  const { t, locale, path } = useI18n();
  const { slug } = page.series;
  const landed = number === page.episode.number;
  const query = useQuery({
    queryKey: ['series', 'episode-page', slug, number, locale.code],
    queryFn: ({ signal }) =>
      api.catalog.getEpisodePage(
        { params: { slug, episodeNumber: number }, query: { locale: locale.code } },
        { signal },
      ),
    enabled: !landed,
    staleTime: 5 * 60_000,
  });
  const shown = landed ? page : query.data;
  const { series } = page;
  const film = series.contentType === 'FILM';
  const [genre] = series.genres;
  const episode = t('access.episode', { n: number });
  const title = shown?.episode.title;
  const seriesPath = path(routes.series(series));

  return (
    <div className="mx-auto mt-6 max-w-reading px-4 pb-12 md:mt-10 md:px-0">
      <Breadcrumbs
        label={t('viewer.breadcrumbs')}
        items={[
          { label: t('viewer.discoverTitle'), href: path(routes.discover) },
          ...(genre ? [{ label: genre.name, href: path(routes.genre(genre.slug)) }] : []),
          ...(film
            ? [{ label: series.title }]
            : [{ label: series.title, href: seriesPath }, { label: episode }]),
        ]}
      />
      <h1 className="mt-2 type-display-md md:type-display-lg" dir="auto">
        {film ? series.title : title ? `${episode}. ${title}` : episode}
      </h1>
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-body-md text-fg-muted">
        <Rating rating={series.rating} />
        {shown?.isFree && <span>{t('access.free')}</span>}
        {shown?.episode.isAiGenerated && <Badge variant="ai" label={t('common.aiGenerated')} />}
      </div>

      {shown?.recap && (
        <p className="mt-5 text-body-lg" lang={shown.textLanguage} dir="auto">
          {shown.recap}
        </p>
      )}
      {shown?.recap && shown.isTextMachineTranslated && (
        <p className="mt-2 text-body-sm text-fg-subtle">{t('common.autoTranslated')}</p>
      )}
      {shown?.transcriptExcerpt && (
        <section className="mt-8">
          <h2 className="type-title-md">{t('viewer.firstScene')}</h2>
          <p
            className="mt-2 text-body-md whitespace-pre-line text-fg-muted"
            lang={shown.transcriptExcerpt.languageCode}
            dir="auto"
          >
            {shown.transcriptExcerpt.text}
          </p>
        </section>
      )}

      {(shown?.previous || shown?.next) && (
        <nav aria-label={t('player.episodes')} className="mt-8 flex flex-wrap gap-3">
          {shown.previous && (
            <Button
              label={t('access.episode', { n: shown.previous.number })}
              iconStart={ArrowLeft}
              href={path(routes.episode(series, shown.previous.number))}
            />
          )}
          {shown.next && (
            <Button
              label={t('access.episode', { n: shown.next.number })}
              iconEnd={ArrowRight}
              href={path(routes.episode(series, shown.next.number))}
            />
          )}
        </nav>
      )}

      <section className="mt-10 border-t border-line-subtle pt-6">
        <h2 className="type-title-md">{t(film ? 'viewer.aboutFilm' : 'viewer.aboutSeries')}</h2>
        <div className="mt-4 flex gap-4">
          <span className="relative block aspect-poster w-24 shrink-0 self-start overflow-hidden rounded-frame bg-surface-2">
            <MediaImage image={series.poster} alt="" sizes="96px" />
          </span>
          <div className="min-w-0">
            <p className="type-title-lg" dir="auto">
              {series.title}
            </p>
            {page.seriesSynopsis && (
              <p className="mt-2 line-clamp-5 text-body-md text-fg-muted" lang={page.textLanguage} dir="auto">
                {page.seriesSynopsis}
              </p>
            )}
            <div className="mt-2">
              <Button
                variant="link"
                label={t(film ? 'access.backToFilm' : 'access.backToSeries')}
                href={seriesPath}
              />
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
