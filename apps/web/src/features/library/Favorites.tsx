'use client';

import type { FavoriteItem, FavoriteListQuery } from '@platform/contracts';
import { Check } from 'lucide-react';
import { clsx } from 'clsx';
import { useState } from 'react';
import { MediaImage } from '@/components/media/MediaImage';
import { SeriesPoster } from '@/components/media/SeriesPoster';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { Select } from '@/components/ui/Select';
import { LoadingRegion, Skeleton } from '@/components/ui/Skeleton';
import { routes } from '@/config/routes';
import { QueryView } from '@/features/account/QueryView';
import { useI18n } from '@/i18n/provider';
import { track } from '@/lib/analytics/track';
import { LoadMore } from './LoadMore';
import { libraryApi, useFavorites, useForget } from './queries';
import { useRemoval } from './useRemoval';

const idOf = (item: FavoriteItem) => item.series.id;
const GRID =
  'grid grid-cols-[repeat(auto-fill,minmax(6.5rem,1fr))] gap-x-3 gap-y-6 md:grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] md:gap-x-5 md:gap-y-8';

type Sort = NonNullable<FavoriteListQuery['sort']>;
const SORTS = [
  { value: '-addedAt', label: 'account.sortAdded' },
  { value: '-watchedAt', label: 'account.sortWatched' },
  { value: 'title', label: 'account.sortTitle' },
] as const satisfies readonly { value: Sort; label: string }[];

/** V20. */
export function Favorites() {
  const { t, path } = useI18n();
  const [sort, setSort] = useState<Sort>('-addedAt');
  const [editing, setEditing] = useState(false);
  const [chosen, setChosen] = useState<readonly string[]>([]);
  const query = useFavorites(sort);
  const { remove, isHidden, bar } = useRemoval({
    send: (seriesId, init) => libraryApi.engagement.removeFavorite({ params: { seriesId } }, { init }),
    onRemoved: useForget('favorites', idOf),
    track: (seriesId) => track('favorite_toggle', { seriesId, on: false }),
  });
  const toggle = (id: string) =>
    setChosen((ids) => (ids.includes(id) ? ids.filter((other) => other !== id) : [...ids, id]));
  const stop = () => {
    setEditing(false);
    setChosen([]);
  };

  return (
    <>
      <QueryView
        query={query}
        skeleton={
          <LoadingRegion className={GRID}>
            {[0, 1, 2, 3, 4, 5].map((key) => (
              <Skeleton key={key} shape="poster" />
            ))}
          </LoadingRegion>
        }
      >
        {(data) => {
          const items = data.pages.flatMap((page) => page.items).filter((item) => !isHidden(idOf(item)));
          if (items.length === 0) {
            return (
              <EmptyState
                title={t('account.favoritesEmptyTitle')}
                body={t('account.favoritesEmptyBody')}
                action={{ label: t('account.browse'), href: path(routes.discover) }}
              />
            );
          }
          return (
            <>
              <div className="mb-6 flex min-h-11 flex-wrap items-center justify-between gap-3">
                {editing ? (
                  <p role="status" className="text-title-sm">
                    {t('account.chosen', { n: chosen.length })}
                  </p>
                ) : (
                  <div className="w-56 max-w-full">
                    <Select
                      ariaLabel={t('account.sort')}
                      options={SORTS.map(({ value, label }) => ({ value, label: t(label) }))}
                      value={sort}
                      onChange={(value) =>
                        setSort(SORTS.find((option) => option.value === value)?.value ?? '-addedAt')
                      }
                    />
                  </div>
                )}
                <div className="flex gap-2">
                  {editing && (
                    <Button
                      variant="danger"
                      label={t('account.removeChosen', { n: chosen.length })}
                      disabled={chosen.length === 0}
                      onClick={() => {
                        remove(chosen, t('account.removedCount', { n: chosen.length }));
                        stop();
                      }}
                    />
                  )}
                  <Button
                    variant="ghost"
                    label={editing ? t('account.done') : t('account.edit')}
                    onClick={() => (editing ? stop() : setEditing(true))}
                  />
                </div>
              </div>
              <ul className={GRID}>
                {items.map((item) => (
                  <li key={idOf(item)} className="min-w-0">
                    {editing ? (
                      <Choice
                        item={item}
                        checked={chosen.includes(idOf(item))}
                        onToggle={() => toggle(idOf(item))}
                      />
                    ) : (
                      <SeriesPoster
                        series={item.series}
                        variant="grid"
                        href={path(routes.series(item.series))}
                        progress={progressOf(item)}
                      />
                    )}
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

/** Share of the whole series. Nothing is drawn before the person started it. */
function progressOf({ series, completedEpisodes, resume }: FavoriteItem): number | undefined {
  if (series.episodeCount === 0 || (completedEpisodes === 0 && resume?.reason !== 'CONTINUE'))
    return undefined;
  const current = resume?.durationMs ? resume.positionMs / resume.durationMs : 0;
  return Math.min(1, (completedEpisodes + current) / series.episodeCount);
}

function Choice({
  item: { series },
  checked,
  onToggle,
}: {
  item: FavoriteItem;
  checked: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      onClick={onToggle}
      className="block w-full cursor-pointer rounded-frame text-start outline-offset-4"
    >
      <span className="relative block aspect-poster overflow-hidden rounded-frame bg-(--vy-poster-placeholder)">
        <MediaImage image={series.poster} alt="" sizes="(min-width: 840px) 176px, 33vw" />
        <span
          className={clsx(
            'absolute inset-0 rounded-frame',
            checked ? 'ring-3 ring-focus ring-inset' : 'bg-black/32',
          )}
        />
        <span
          className={clsx(
            'absolute end-2 top-2 grid size-7 place-items-center rounded-full border-2',
            checked
              ? 'border-transparent bg-surface-inverse text-fg-inverse'
              : 'border-media-icon bg-black/48',
          )}
        >
          {checked && <Check size={18} strokeWidth={2.5} aria-hidden />}
        </span>
      </span>
      <span className="mt-(--vy-poster-gap) line-clamp-2 type-title-sm text-(--vy-poster-title)" dir="auto">
        {series.title}
      </span>
    </button>
  );
}
