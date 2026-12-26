'use client';

import type { CatalogGenre, CatalogLanguageCount } from '@platform/contracts';
import { useInfiniteQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { Rail } from '@/components/media/Rail';
import { SeriesPoster } from '@/components/media/SeriesPoster';
import { Banner } from '@/components/ui/Banner';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { LoadMore } from '@/components/ui/Pagination';
import { LoadingRegion, Skeleton } from '@/components/ui/Skeleton';
import { routes } from '@/config/routes';
import { FilterBar } from '@/features/browse/FilterBar';
import { SeriesGrid } from '@/features/browse/SeriesGrid';
import { browseApi, useBrowseFilters } from '@/features/browse/useBrowse';
import { useI18n } from '@/i18n/provider';
import { track } from '@/lib/analytics/track';
import { useSession } from '@/lib/session/provider';

export function SearchResults({
  text,
  languages,
  genres,
  onSearch,
}: {
  text: string;
  languages: readonly CatalogLanguageCount[];
  genres: readonly CatalogGenre[];
  /** Runs another search, for "Did you mean". */
  onSearch: (text: string) => void;
}) {
  const { t, path, locale } = useI18n();
  const session = useSession();
  const { values, filters, set } = useBrowseFilters();
  const { audio, subtitles, status, contentType, genre } = filters;
  const used = { audio, subtitles, status, contentType, genre };
  // A title that somebody looks for by its name must be found, also in a language they have not chosen.
  const query = { q: text, locale: locale.code, allLanguages: true, ...used };
  const list = useInfiniteQuery({
    queryKey: ['search', 'results', query],
    queryFn: ({ pageParam, signal }) =>
      browseApi.catalog.search({ query: { ...query, cursor: pageParam } }, { signal }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    enabled: session.ready,
  });
  const first = list.data?.pages[0];
  const items = list.data?.pages.flatMap((page) => page.items) ?? [];
  const count = first?.totalCount;
  const suggestion = first?.suggestion;

  const names = Object.entries(used)
    .filter(([, value]) => value !== undefined)
    .map(([name]) => name)
    .join(',');
  const { length } = text;
  useEffect(() => {
    if (count === undefined) return;
    track('search_submit', {
      queryLength: length,
      filters: names ? names.split(',') : [],
      resultCount: count,
    });
    if (count === 0) track('search_no_results', { queryLength: length });
  }, [length, names, count]);

  const error = session.status === 'error' ? session.error : list.error;
  return (
    <div className="mt-4">
      <FilterBar
        kinds={['type', 'genre', 'audio', 'subtitles', 'status']}
        values={values}
        onChange={set}
        languages={languages}
        genres={genres}
      />
      <p className="mt-4 text-body-sm text-fg-muted" role="status">
        {count !== undefined && t('viewer.resultCount', { n: count, query: text })}
      </p>
      {suggestion !== undefined && (
        <p className="mt-2 text-body-md" data-testid="app-did-you-mean">
          {t('viewer.didYouMean')}{' '}
          <button
            type="button"
            className="min-h-11 font-medium text-link underline underline-offset-4 hover:no-underline"
            onClick={() => onSearch(suggestion)}
            dir="auto"
          >
            {suggestion}
          </button>
        </p>
      )}
      {first?.matching === 'TITLE_PREFIX' && (
        <div className="mt-3">
          <Banner body={t('viewer.titleMatchesOnly')} />
        </div>
      )}
      {!first && error ? (
        <ErrorState
          error={error}
          onRetry={() => (session.status === 'error' ? session.retry() : void list.refetch())}
        />
      ) : !first ? (
        <LoadingRegion className="mt-4 grid grid-cols-2 gap-x-3 gap-y-7 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-7">
          {Array.from({ length: 7 }, (_, index) => (
            <Skeleton key={index} shape="poster" />
          ))}
        </LoadingRegion>
      ) : items.length > 0 ? (
        <div className="mt-4">
          <SeriesGrid
            items={items}
            first={4}
            hrefOf={(series) => path(routes.series(series))}
            onOpen={(series, position) => track('search_result_click', { seriesId: series.id, position })}
          />
          {list.isFetchNextPageError && (
            <ErrorState error={list.error} onRetry={() => void list.fetchNextPage()} compact />
          )}
          <LoadMore
            hasMore={list.hasNextPage && !list.isFetchNextPageError}
            loading={list.isFetchingNextPage}
            loadedCount={items.length}
            onLoadMore={() => void list.fetchNextPage()}
          />
        </div>
      ) : (
        <>
          <EmptyState
            variant="no-results"
            title={t('viewer.noResults', { query: text })}
            body={t(names ? 'viewer.noResultsFiltered' : 'viewer.noResultsBody')}
            action={
              names
                ? {
                    label: t('viewer.clearFilters'),
                    onClick: () => set({ audio: '', subtitles: '', status: '', type: '', genre: '' }),
                  }
                : { label: t('viewer.tabExplore'), href: path(routes.explore) }
            }
          />
          {first.fallback.length > 0 && (
            <div className="-mx-4 md:-mx-8">
              <Rail title={t('viewer.popularNow')}>
                {first.fallback.map((series) => (
                  <SeriesPoster key={series.id} series={series} href={path(routes.series(series))} />
                ))}
              </Rail>
            </div>
          )}
        </>
      )}
    </div>
  );
}
