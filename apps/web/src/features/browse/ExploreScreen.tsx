'use client';

import type { CatalogCollection, CatalogGenre, CatalogLanguageCount, SeriesList } from '@platform/contracts';
import { useInfiniteQuery } from '@tanstack/react-query';
import { clsx } from 'clsx';
import Link from 'next/link';
import { useEffect, useEffectEvent, type ReactNode } from 'react';
import { LinkPending } from '@/components/media/LinkPending';
import { MediaImage } from '@/components/media/MediaImage';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { LoadMore } from '@/components/ui/Pagination';
import { routes } from '@/config/routes';
import { useI18n } from '@/i18n/provider';
import { track } from '@/lib/analytics/track';
import { useSession } from '@/lib/session/provider';
import { FilterBar } from './FilterBar';
import { EXPLORE_PAGE } from './filters';
import { CollectionList, LanguageLinks } from './links';
import { SeriesGrid } from './SeriesGrid';
import { browseApi, useBrowseFilters } from './useBrowse';

/** V05: the whole catalog by genre, language and collection, and as one list with filters. */
export function ExploreScreen({
  published,
  genres,
  languages,
  collections,
}: {
  published: SeriesList;
  genres: readonly CatalogGenre[];
  languages: readonly CatalogLanguageCount[];
  collections: readonly CatalogCollection[];
}) {
  const { t, locale, path } = useI18n();
  const { ready } = useSession();
  const { values, filters, set, pending } = useBrowseFilters();
  const { audio, subtitles, status, contentType, sort, allLanguages } = filters;
  const used = { audio, subtitles, status, contentType, allLanguages };
  const query = { locale: locale.code, limit: EXPLORE_PAGE, sort, ...used };
  const list = useInfiniteQuery({
    queryKey: ['catalog', 'explore', query],
    queryFn: ({ pageParam, signal }) =>
      browseApi.catalog.listSeries({ query: { ...query, cursor: pageParam } }, { signal }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    enabled: ready,
  });
  const pages = list.data?.pages ?? [published];
  const items = pages.flatMap((page) => page.items);
  const { totalCount } = pages[0]!;

  const applied = Object.entries(used)
    .filter(([, value]) => value !== undefined)
    .map(([name]) => name)
    .join(',');
  const onApplied = useEffectEvent((names: string) =>
    track('explore_filter_apply', { filters: names.split(','), resultCount: totalCount }),
  );
  useEffect(() => {
    if (applied) onApplied(applied);
  }, [applied]);

  return (
    <div className="grid grid-cols-1 gap-11 px-4 pt-5 pb-10 md:px-8">
      {genres.length > 0 && (
        <Part title={t('viewer.genres')}>
          <ul className="grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-3 md:grid-cols-4 md:gap-x-5 lg:grid-cols-6">
            {genres.map((genre) => (
              <li key={genre.id} className="min-w-0">
                <Link
                  href={path(routes.genre(genre.slug))}
                  className="group block rounded-frame outline-offset-4"
                >
                  <span className="relative block aspect-landscape overflow-hidden rounded-frame bg-surface-2 transition-[filter] group-hover:brightness-110">
                    <LinkPending />
                    <MediaImage
                      image={genre.cover}
                      alt=""
                      sizes="(min-width: 1200px) 16vw, (min-width: 840px) 24vw, 50vw"
                      className="*:object-[50%_25%]"
                    />
                  </span>
                  <span className="mt-2 block type-title-sm" dir="auto">
                    {genre.name}
                  </span>
                  <span className="block text-caption text-fg-muted">
                    {t('viewer.titleCount', { n: genre.seriesCount })}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </Part>
      )}

      {collections.length > 0 && (
        <Part title={t('viewer.collections')}>
          <CollectionList collections={collections} />
        </Part>
      )}

      {languages.length > 1 && (
        <Part title={t('viewer.languages')}>
          <LanguageLinks languages={languages} />
        </Part>
      )}

      <Part title={t('viewer.allTitles')}>
        <FilterBar
          kinds={['sort', 'type', 'audio', 'subtitles', 'status']}
          values={values}
          onChange={set}
          languages={languages}
        />
        <p className="mt-3 mb-5 text-body-sm text-fg-muted" role="status">
          {t('viewer.titleCount', { n: totalCount })}
        </p>
        <div aria-busy={pending} className={clsx('transition-opacity', pending && 'opacity-60')}>
          {items.length > 0 ? (
            <SeriesGrid items={items} hrefOf={(series) => path(routes.series(series))} />
          ) : (
            <EmptyState
              variant="no-results"
              title={t('viewer.noTitlesHere')}
              body={t('viewer.noTitlesBody')}
              action={{
                label: t('viewer.allLanguages'),
                onClick: () => set({ audio: '', subtitles: '', status: '', type: '', all: '1' }),
              }}
            />
          )}
        </div>
        {list.isFetchNextPageError && (
          <ErrorState error={list.error} onRetry={() => void list.fetchNextPage()} compact />
        )}
        <LoadMore
          hasMore={list.hasNextPage && !list.isFetchNextPageError}
          loading={list.isFetchingNextPage}
          loadedCount={items.length}
          onLoadMore={() => void list.fetchNextPage()}
          auto={false}
        />
      </Part>
    </div>
  );
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="min-w-0">
      <h2 className="mb-4 type-headline-md">{title}</h2>
      {children}
    </section>
  );
}
