'use client';

import type { CatalogGenre, CatalogLanguageCount, CatalogTrendingPage } from '@platform/contracts';
import { TrendingUp } from 'lucide-react';
import { clsx } from 'clsx';
import Link from 'next/link';
import { LinkPending } from '@/components/media/LinkPending';
import { MediaImage } from '@/components/media/MediaImage';
import { Chip } from '@/components/ui/Chip';
import { EmptyState } from '@/components/ui/EmptyState';
import { routes } from '@/config/routes';
import { useI18n } from '@/i18n/provider';
import { track } from '@/lib/analytics/track';
import { FilterBar } from './FilterBar';
import { PageHead } from './SeriesGrid';
import { browseApi, useBrowseFilters, usePersonal } from './useBrowse';

/** V04: what people watched in the last seven days, in order. */
export function TrendingScreen({
  published,
  genres,
  languages,
}: {
  published: CatalogTrendingPage;
  genres: readonly CatalogGenre[];
  languages: readonly CatalogLanguageCount[];
}) {
  const { t, locale, path, format } = useI18n();
  const { values, filters, set, pending } = useBrowseFilters();
  const { genre, audio, allLanguages } = filters;
  const query = { locale: locale.code, genre, audio, allLanguages };
  const { items, computedAt } = usePersonal(['trending', query], published, (signal) =>
    browseApi.catalog.listTrending({ query }, { signal }),
  );
  const change = (changes: Parameters<typeof set>[0]) => {
    set(changes);
    for (const filter of Object.keys(changes)) {
      if (filter !== 'page') track('trending_filter_change', { filter });
    }
  };
  const widest = allLanguages && !genre && !audio;

  return (
    <div className="px-4 pb-10 md:px-8">
      <PageHead title={t('viewer.trendingTitle')}>
        <p className="mt-1 text-body-md text-fg-muted">
          {computedAt
            ? t('viewer.trendingSince', { date: format.date(computedAt, 'dayLong') })
            : t('viewer.trendingLead')}
        </p>
      </PageHead>
      {genres.length > 1 && (
        <div className="no-scrollbar -mx-4 mt-4 flex gap-2 overflow-x-auto px-4 py-2 md:-mx-8 md:px-8">
          <Chip label={t('viewer.allGenres')} selected={!genre} onClick={() => change({ genre: '' })} />
          {genres.map(({ slug, name }) => (
            <Chip key={slug} label={name} selected={genre === slug} onClick={() => change({ genre: slug })} />
          ))}
        </div>
      )}
      <div className="mt-2">
        <FilterBar kinds={['audio']} values={values} onChange={change} languages={languages} />
      </div>
      {items.length === 0 ? (
        <EmptyState
          variant="no-results"
          title={t('viewer.noTitlesHere')}
          body={t('viewer.noTitlesBody')}
          action={
            widest
              ? { label: t('viewer.discoverTitle'), href: path(routes.discover) }
              : {
                  label: t('viewer.allLanguages'),
                  onClick: () => change({ audio: '', genre: '', all: '1' }),
                }
          }
        />
      ) : (
        <ol
          aria-busy={pending}
          className={clsx(
            'mt-4 grid gap-x-5 gap-y-1 transition-opacity md:grid-cols-4 md:gap-y-9 lg:grid-cols-6',
            pending && 'opacity-60',
          )}
          data-testid="app-trending"
        >
          {items.map(({ rank, isRising, series }) => (
            <li key={series.id}>
              <Link
                href={path(routes.series(series))}
                onClick={() => track('trending_item_click', { seriesId: series.id, rank })}
                className="group grid grid-cols-[2.5rem_4.5rem_1fr] items-center gap-x-3 rounded-frame py-2 outline-offset-2 md:grid-cols-[auto_1fr] md:items-baseline md:py-0"
              >
                <span
                  className="text-center type-display-md text-fg-muted tabular-nums md:text-start"
                  aria-hidden
                >
                  {format.number(rank)}
                </span>
                <span className="relative block aspect-poster overflow-hidden rounded-frame bg-surface-2 transition-[filter] group-hover:brightness-110 md:order-3 md:col-span-2 md:mt-2">
                  <LinkPending />
                  <MediaImage
                    image={series.poster}
                    alt=""
                    sizes="(min-width: 1200px) 16vw, (min-width: 840px) 22vw, 72px"
                    priority={rank <= 4}
                  />
                </span>
                <span className="min-w-0 md:order-4 md:col-span-2 md:mt-3">
                  <span className="sr-only">{t('access.rank', { n: rank })}, </span>
                  <span className="line-clamp-2 type-title-sm" dir="auto">
                    {series.title}
                  </span>
                  <span className="mt-0.5 block text-caption text-fg-muted">
                    {[
                      series.genres[0]?.name,
                      series.contentType === 'FILM'
                        ? t('access.film')
                        : t('access.episodeCount', { n: series.episodeCount }),
                    ]
                      .filter(Boolean)
                      .join(', ')}
                  </span>
                  {series.isAiGenerated && (
                    <span className="mt-0.5 block text-caption text-ai">{t('common.aiGenerated')}</span>
                  )}
                  {isRising && (
                    <span className="mt-1 flex items-center gap-1 text-caption text-success">
                      <TrendingUp size={14} strokeWidth={2} aria-hidden />
                      {t('viewer.rising')}
                    </span>
                  )}
                </span>
              </Link>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
