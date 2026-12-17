'use client';

import type { EpisodeListItem } from '@platform/contracts';
import { clsx } from 'clsx';
import { useState } from 'react';
import { Tabs } from '@/components/ui/Tabs';
import { useI18n } from '@/i18n/provider';
import { EpisodeTile } from './EpisodeTile';

export interface EpisodeGridProps {
  episodes: readonly EpisodeListItem[];
  currentNumber?: number;
  onSelect: (episode: EpisodeListItem) => void;
  className?: string;
}

const RANGE = 40;

/** More than one price in the series: then each locked frame shows its own. */
export const hasSeveralPrices = (episodes: readonly EpisodeListItem[]): boolean =>
  new Set(episodes.flatMap(({ access }) => (access.price === null ? [] : [access.price]))).size > 1;

/** Contact sheet of a series: upright stills edge to edge. A long series is cut into ranges. */
export function EpisodeGrid({ episodes, currentNumber, onSelect, className }: EpisodeGridProps) {
  const { t } = useI18n();
  const position = Math.max(
    0,
    episodes.findIndex((episode) => episode.number === currentNumber),
  );
  const [picked, setPicked] = useState<number>();
  const range = picked ?? Math.floor(position / RANGE);
  const showPrice = hasSeveralPrices(episodes);
  const ranges = Array.from({ length: Math.ceil(episodes.length / RANGE) }, (_, index) => {
    const part = episodes.slice(index * RANGE, (index + 1) * RANGE);
    return {
      id: String(index),
      label: t('player.range', { from: part[0]!.number, to: part.at(-1)!.number }),
    };
  });
  const grid = (
    <ul className={clsx('grid gap-0.5', className ?? 'grid-cols-4')}>
      {episodes.slice(range * RANGE, (range + 1) * RANGE).map((episode) => (
        <li key={episode.id}>
          <EpisodeTile
            episode={episode}
            isCurrent={episode.number === currentNumber}
            showPrice={showPrice}
            onSelect={() => onSelect(episode)}
          />
        </li>
      ))}
    </ul>
  );
  if (ranges.length < 2) return grid;
  return (
    <Tabs
      variant="pill"
      label={t('player.episodes')}
      items={ranges}
      value={String(range)}
      onChange={(id) => setPicked(Number(id))}
    >
      {grid}
    </Tabs>
  );
}
