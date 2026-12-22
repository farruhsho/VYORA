'use client';

import type { CatalogGenrePage } from '@platform/contracts';
import { clsx } from 'clsx';
import { useEffect } from 'react';
import { Rail } from '@/components/media/Rail';
import { SeriesPoster } from '@/components/media/SeriesPoster';
import { Breadcrumbs } from '@/components/shell/Breadcrumbs';
import { EmptyState } from '@/components/ui/EmptyState';
import { Tabs } from '@/components/ui/Tabs';
import { routes } from '@/config/routes';
import { useI18n } from '@/i18n/provider';
import { track } from '@/lib/analytics/track';
import { categoryLook } from '../discover/categories';
import { FilterBar } from './FilterBar';
import { GENRE_PAGE, isPlain, type SortName } from './filters';
import { GenreLinks, LanguageLinks, PageLinks } from './links';
import { PageHead, SeriesGrid } from './SeriesGrid';
import { browseApi, useBrowseFilters, usePersonal } from './useBrowse';

const SORT_TEXT = {
  popular: 'viewer.sortPopular',
  new: 'viewer.sortNew',
  title: 'viewer.sortTitle',
} as const satisfies Record<SortName, string>;

/** V07 and V32: one genre, with links for every title and every page of the list. */
export function GenreScreen({ published }: { published: CatalogGenrePage }) {
  const { t, locale, path } = useI18n();
  const { values, filters, set, pending } = useBrowseFilters();
  const { genre: _genre, page, ...used } = filters;
  const { slug, name } = published.genre;
  const query = { locale: locale.code, limit: GENRE_PAGE, page, ...used };
  const data = usePersonal(['genre', slug, query], published, (signal) =>
    browseApi.catalog.getGenre({ params: { slug }, query }, { signal }),
  );
  useEffect(() => track('category_view', { slug, type: 'GENRE' }), [slug]);

  const { icon: Icon, style } = categoryLook(slug);
  const address = path(routes.genre(slug));
  const hrefOf = (target: number) => {
    const next = new URLSearchParams(Object.entries(values).filter(([, value]) => value));
    if (target > 1) next.set('page', String(target));
    else next.delete('page');
    return next.size > 0 ? `${address}?${next}` : address;
  };

  return (
    <div className="pb-10">
      {/* The colour of the category, the same as its tile on the home. The text stays on the full colour in both
          themes; only the space below it fades into the page. */}
      <div
        style={style}
        data-category={slug}
        className="relative overflow-hidden bg-linear-to-b from-(--from) via-(--to) via-70% to-transparent px-4 pb-12 text-white md:px-8"
      >
        <Icon
          aria-hidden
          strokeWidth={1.25}
          className="pointer-events-none absolute -end-6 -top-4 size-40 rotate-[-12deg] opacity-15 md:size-56"
        />
        <PageHead
          title={
            <span className="flex items-center gap-3">
              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-white/15 md:size-12">
                <Icon aria-hidden className="size-5 md:size-6" />
              </span>
              <span className="min-w-0">{t('viewer.genreTitle', { name })}</span>
            </span>
          }
        >
          <p className="mt-2 text-body-md text-white/85">{t('viewer.titleCount', { n: data.totalCount })}</p>
        </PageHead>
      </div>

      {/* A small genre would show the same titles twice: in the rail and in the grid right under it. */}
      {isPlain(filters) && page === 1 && data.popular.length > 3 && data.totalCount > 6 && (
        <div className="mt-8">
          <Rail title={t('viewer.popularIn', { name })}>
            {data.popular.map((series, position) => (
              <SeriesPoster
                key={series.id}
                series={series}
                rank={position + 1}
                href={path(routes.series(series))}
                priority={position < 4}
                onClick={() => track('home_item_click', { seriesId: series.id, railId: 'popular', position })}
              />
            ))}
          </Rail>
        </div>
      )}

      <section className="mt-8 px-4 md:px-8" aria-label={t('viewer.allTitles')}>
        <Tabs
          label={t('viewer.sort')}
          value={values.sort || 'popular'}
          items={(['popular', 'new', 'title'] as const).map((id) => ({ id, label: t(SORT_TEXT[id]) }))}
          onChange={(sort) => set({ sort: sort === 'popular' ? '' : sort, page: '' })}
        />
        <div className="mt-4 mb-6">
          <FilterBar
            kinds={['audio', 'subtitles', 'status', 'type']}
            values={values}
            onChange={set}
            languages={published.languages}
          />
        </div>
        <div aria-busy={pending} className={clsx('transition-opacity', pending && 'opacity-60')}>
          {data.items.length > 0 ? (
            <SeriesGrid
              items={data.items}
              first={4}
              hrefOf={(series) => path(routes.series(series))}
              onOpen={(series, position) =>
                track('home_item_click', { seriesId: series.id, railId: 'category', position })
              }
            />
          ) : (
            <EmptyState
              variant="no-results"
              title={t('viewer.noTitlesHere')}
              body={t('viewer.noTitlesBody')}
              action={{
                label: t('viewer.allLanguages'),
                onClick: () => set({ audio: '', subtitles: '', status: '', type: '', page: '', all: '1' }),
              }}
            />
          )}
        </div>
        <PageLinks page={page} pageCount={Math.ceil(data.totalCount / GENRE_PAGE)} hrefOf={hrefOf} />
      </section>

      <div className="mt-12 grid gap-9 px-4 md:px-8">
        {data.relatedGenres.length > 0 && (
          <section>
            <h2 className="mb-4 type-headline-md">{t('viewer.otherGenres')}</h2>
            <GenreLinks genres={data.relatedGenres} />
          </section>
        )}
        {published.languages.length > 1 && (
          <section>
            <h2 className="mb-4 type-headline-md">{t('viewer.languages')}</h2>
            <LanguageLinks languages={published.languages} />
          </section>
        )}
        <Breadcrumbs
          label={t('viewer.breadcrumbs')}
          items={[
            { label: t('viewer.discoverTitle'), href: path(routes.discover) },
            { label: t('viewer.tabExplore'), href: path(routes.explore) },
            { label: name },
          ]}
        />
      </div>
    </div>
  );
}
