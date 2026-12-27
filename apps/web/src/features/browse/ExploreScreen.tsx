'use client';

import type { CatalogCollection, CatalogGenre, CatalogLanguageCount, SeriesList } from '@platform/contracts';
import { useInfiniteQuery } from '@tanstack/react-query';
import { clsx } from 'clsx';
import { useEffect, useEffectEvent, type ReactNode } from 'react';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { LoadMore } from '@/components/ui/Pagination';
import { routes } from '@/config/routes';
import { useI18n } from '@/i18n/provider';
import { track } from '@/lib/analytics/track';
import { useSession } from '@/lib/session/provider';
import { CategoryStrip, genreCategories, type Category } from '../discover/CategoryStrip';
import { FilterBar } from './FilterBar';
import { EXPLORE_PAGE } from './filters';
import { CollectionList } from './links';
import { SeriesGrid } from './SeriesGrid';
import { browseApi, useBrowseFilters } from './useBrowse';

/**
 * V05: the whole catalog as one list with filters. The row above it holds the genres; the languages are in
 * the filters. Collections come after the list.
 */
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

  // A genre is listed only while it has a published title, so with genres there is a top and something new.
  const categories: Category[] =
    genres.length > 0
      ? [
          { key: 'all', label: t('viewer.categoryAll'), href: path(routes.explore) },
          { key: 'top', label: t('viewer.categoryTop'), href: path(routes.trending) },
          { key: 'new', label: t('viewer.categoryNew'), href: path(`${routes.explore}?sort=-publishedAt`) },
          ...genreCategories(genres, path),
        ]
      : [];

  return (
    <div className="grid grid-cols-1 gap-11 px-4 pt-1 pb-10 md:px-8">
      {categories.length > 0 && (
        <div className="-mx-4 -mb-7 md:-mx-8">
          <CategoryStrip categories={categories} current="all" />
        </div>
      )}
      <section className="min-w-0">
        <header className="mb-5 flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
          <div className="min-w-0">
            <h1 className="type-display-md text-balance md:type-display-lg">{t('viewer.tabExplore')}</h1>
            <p className="mt-1 text-body-md text-fg-muted" role="status">
              {t('viewer.titleCount', { n: totalCount })}
            </p>
          </div>
          <FilterBar
            kinds={['sort', 'type', 'audio', 'subtitles', 'status']}
            values={values}
            onChange={set}
            languages={languages}
          />
        </header>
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
      </section>

      {collections.length > 0 && (
        <Part title={t('viewer.collections')}>
          <CollectionList collections={collections} />
        </Part>
      )}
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
