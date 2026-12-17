'use client';

import type { PlaybackContinueItem } from '@platform/contracts';
import { ContinueWatchingCard } from '@/components/media/ContinueWatchingCard';
import { Rail } from '@/components/media/Rail';
import { routes } from '@/config/routes';
import { libraryApi, useContinueWatching, useForget } from '@/features/library/queries';
import { useRemoval } from '@/features/library/useRemoval';
import { useI18n } from '@/i18n/provider';
import { track } from '@/lib/analytics/track';

const idOf = (item: PlaybackContinueItem) => item.series.id;

/** Unfinished series of this person. Nothing to go on with, or no answer: the rail is not there. */
export function ContinueRail() {
  const { t, path } = useI18n();
  const { data } = useContinueWatching();
  const { remove, isHidden, bar } = useRemoval({
    send: (seriesId, init) => libraryApi.playback.deleteContinueWatching({ params: { seriesId } }, { init }),
    onRemoved: useForget('continue', idOf),
    track: (seriesId) => track('continue_remove', { seriesId }),
  });
  const items = data?.pages[0]?.items.filter((item) => !isHidden(idOf(item))) ?? [];
  return (
    <>
      {items.length > 0 && (
        <Rail title={t('viewer.continueWatching')} seeAllHref={path('/my-list')}>
          {items.map((item) => (
            <ContinueWatchingCard
              key={item.series.id}
              item={item}
              href={path(routes.episode(item.series, item.resume.number))}
              onClick={() =>
                track('continue_card_click', {
                  seriesId: item.series.id,
                  episodeId: item.resume.episodeId,
                })
              }
              onRemove={() => remove([item.series.id], t('account.removedFrom', { name: item.series.title }))}
            />
          ))}
        </Rail>
      )}
      {bar}
    </>
  );
}
