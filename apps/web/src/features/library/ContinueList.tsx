'use client';

import type { PlaybackContinueItem } from '@platform/contracts';
import { ContinueWatchingCard } from '@/components/media/ContinueWatchingCard';
import { EmptyState } from '@/components/ui/EmptyState';
import { LoadingRegion, Skeleton } from '@/components/ui/Skeleton';
import { routes } from '@/config/routes';
import { QueryView } from '@/features/account/QueryView';
import { useI18n } from '@/i18n/provider';
import { track } from '@/lib/analytics/track';
import { LoadMore } from './LoadMore';
import { libraryApi, useContinueWatching, useForget } from './queries';
import { useRemoval } from './useRemoval';

const idOf = (item: PlaybackContinueItem) => item.series.id;
export const trackOpen = ({ series, episode }: PlaybackContinueItem) =>
  track('continue_card_click', { seriesId: series.id, episodeId: episode.id });

/** V21. One tap leads back to the second where the person stopped, on any device. */
export function ContinueList() {
  const { t, path } = useI18n();
  const query = useContinueWatching();
  const { remove, isHidden, bar } = useRemoval({
    send: (seriesId, init) => libraryApi.playback.deleteContinueWatching({ params: { seriesId } }, { init }),
    onRemoved: useForget('continue', idOf),
    track: (seriesId) => track('continue_remove', { seriesId }),
  });
  return (
    <>
      <QueryView
        query={query}
        skeleton={
          <LoadingRegion className="flex flex-wrap gap-4 md:gap-6">
            {[0, 1, 2, 3].map((key) => (
              <Skeleton key={key} shape="poster" className="w-37! md:w-55!" />
            ))}
          </LoadingRegion>
        }
      >
        {(data) => {
          const items = data.pages.flatMap((page) => page.items).filter((item) => !isHidden(idOf(item)));
          if (items.length === 0) {
            return (
              <EmptyState
                title={t('account.continueEmptyTitle')}
                body={t('account.continueEmptyBody')}
                action={{ label: t('account.browse'), href: path(routes.discover) }}
              />
            );
          }
          return (
            <>
              <ul className="flex flex-wrap gap-x-4 gap-y-8 max-sm:justify-between md:gap-x-6">
                {items.map((item) => (
                  <li key={idOf(item)}>
                    <ContinueWatchingCard
                      item={item}
                      href={path(routes.episode(item.series, item.episode.number))}
                      onClick={() => trackOpen(item)}
                      onRemove={() =>
                        remove([idOf(item)], t('account.removedFrom', { name: item.series.title }))
                      }
                    />
                  </li>
                ))}
              </ul>
              <LoadMore query={query} />
            </>
          );
        }}
      </QueryView>
      {bar}
    </>
  );
}
