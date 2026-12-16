'use client';

import { catalogRoutes } from '@platform/contracts/dist/routes/catalog.routes';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { LoadingRegion, Skeleton } from '@/components/ui/Skeleton';
import { routes } from '@/config/routes';
import { useI18n } from '@/i18n/provider';
import { apiFor } from '@/lib/api/client';
import { useSession } from '@/lib/session/provider';
import { Hero } from './Hero';
import { HomeRails } from './HomeRails';

const api = apiFor({ catalog: catalogRoutes });

/** V03: heroes, then the rails of the editors. */
export function Discover() {
  const { t, locale, path } = useI18n();
  const { ready } = useSession();
  const home = useQuery({
    queryKey: ['catalog', 'home', locale.code],
    queryFn: ({ signal }) => api.catalog.getHome({ query: { locale: locale.code } }, { signal }),
    // The first visit opens a guest session before anything else.
    enabled: ready,
  });

  if (home.isError) return <ErrorState error={home.error} onRetry={() => void home.refetch()} />;
  if (!home.data) return <DiscoverSkeleton />;
  const [hero] = home.data.heroes;
  if (!hero && home.data.rails.every((rail) => rail.items.length === 0)) {
    return <EmptyState title={t('viewer.catalogEmptyTitle')} body={t('viewer.catalogEmptyBody')} />;
  }
  return (
    <>
      {hero && (
        <Hero hero={hero}>
          <h2 className="max-w-reading type-display-lg" dir="auto">
            {hero.series.title}
          </h2>
          {hero.tagline && (
            <p className="mt-3 max-w-reading text-body-lg text-media-fg-muted">{hero.tagline}</p>
          )}
          <div className="mt-6">
            <Button
              label={t('viewer.startWatching')}
              variant="primary"
              size="lg"
              href={path(routes.series(hero.series))}
            />
          </div>
        </Hero>
      )}
      <HomeRails rails={home.data.rails} />
    </>
  );
}

function DiscoverSkeleton() {
  return (
    <LoadingRegion>
      <Skeleton className="h-[min(78dvh,46rem)]! w-full rounded-none!" />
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
