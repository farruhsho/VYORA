'use client';

import type { CatalogLanding, HomeHero } from '@platform/contracts';
import { catalogRoutes } from '@platform/contracts/dist/routes/catalog.routes';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Banner } from '@/components/ui/Banner';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { LoadingRegion, Skeleton } from '@/components/ui/Skeleton';
import { routes } from '@/config/routes';
import { useI18n } from '@/i18n/provider';
import { apiFor } from '@/lib/api/client';
import { describeError } from '@/lib/api/errors';
import { useSession } from '@/lib/session/provider';
import { CategoryStrip, genreCategories, railCategories } from './CategoryStrip';
import { ContinueRail } from './ContinueRail';
import { HomeHeroes } from './HomeHeroes';
import { HomeRails } from './HomeRails';

const api = apiFor({ catalog: catalogRoutes });

/**
 * V03. `published` is the catalog as everybody sees it. The server puts it into the page, so titles and links are there
 * before any script runs and stay when the personal part cannot be loaded.
 */
export function Discover({ published }: { published: CatalogLanding | null }) {
  const { t, locale, path } = useI18n();
  const session = useSession();
  const home = useQuery({
    queryKey: ['catalog', 'home', locale.code],
    queryFn: ({ signal }) => api.catalog.getHome({ query: { locale: locale.code } }, { signal }),
    // The first visit opens a guest session before anything else.
    enabled: session.ready,
  });
  // The same for everybody, so it needs no session. Without it the home still works, only without genres in the row.
  const genres = useQuery({
    queryKey: ['catalog', 'genres', locale.code],
    queryFn: ({ signal }) => api.catalog.listGenres({ query: { locale: locale.code } }, { signal }),
    staleTime: 5 * 60_000,
  });

  // A query that waits for a session would wait forever when none can be opened.
  const error = session.status === 'error' ? session.error : home.error;
  const retry = () => (session.status === 'error' ? session.retry() : void home.refetch());

  // The picture that is on screen stays when the personal answer arrives.
  const [first] = useState(published?.hero ?? null);
  const heroes = home.data ? keepFirst(home.data.heroes, first) : first ? [first] : [];
  const rails = home.data?.rails ?? published?.rails ?? [];
  const empty = heroes.length === 0 && rails.every((rail) => rail.items.length === 0);
  const listed = [...railCategories(rails, t, path), ...genreCategories(genres.data?.items ?? [], path)];
  // The way into the whole catalog with its filters comes first: the strip has no arrows, so a mouse never reaches its end.
  const categories =
    listed.length > 0
      ? [{ key: 'all', label: t('viewer.categoryAll'), href: path(routes.explore) }, ...listed]
      : [];

  if (empty && error) return <ErrorState error={error} onRetry={retry} />;
  if (empty && !home.data) return <DiscoverSkeleton />;
  if (empty) return <EmptyState title={t('viewer.catalogEmptyTitle')} body={t('viewer.catalogEmptyBody')} />;
  return (
    <>
      {categories.length > 0 && (
        <div className="pt-1 pb-2">
          <CategoryStrip categories={categories} />
        </div>
      )}
      {heroes.length > 0 && <HomeHeroes heroes={heroes} />}
      <div className="grid grid-cols-1 gap-9 py-8 md:gap-11">
        {error !== null && !home.data && (
          <div className="px-4 md:px-8">
            <Banner
              variant="warning"
              body={`${t('viewer.personalError')} ${describeError(t, error).message}`}
              action={{ label: t('common.retry'), onClick: retry }}
            />
          </div>
        )}
        <ContinueRail />
        <HomeRails rails={rails} />
      </div>
    </>
  );
}

const keepFirst = (heroes: readonly HomeHero[], first: HomeHero | null): HomeHero[] => {
  const same = heroes.find((hero) => hero.series.id === first?.series.id);
  return same ? [same, ...heroes.filter((hero) => hero !== same)] : [...heroes];
};

function DiscoverSkeleton() {
  return (
    <LoadingRegion>
      <Skeleton className="aspect-[4/5] max-h-[56svh] w-full rounded-none! lg:aspect-auto lg:h-[min(72vh,40rem)]!" />
      <div className="grid gap-4 px-4 py-8 md:px-8">
        <Skeleton shape="title" className="w-48" />
        <div className="flex gap-3 overflow-hidden">
          {Array.from({ length: 8 }, (_, index) => (
            <Skeleton
              key={index}
              shape="poster"
              className="w-(--vy-poster-width-mobile) shrink-0 md:w-(--vy-poster-width-desktop)"
            />
          ))}
        </div>
      </div>
    </LoadingRegion>
  );
}
