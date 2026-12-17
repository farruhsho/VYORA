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
  /** Columns and gaps of the grid. */
  className?: string;
  /** `number`: small squares for the page of a long series (QUALITY_BAR, SCREENS V08). Stills otherwise. */
  variant?: 'frame' | 'number';
  /** Episodes per range tab. */
  rangeSize?: number;
  /** Address of each episode. Without it the tiles are buttons for `onSelect`. */
  href?: (episode: EpisodeListItem) => string;
  /** "Go to episode": a new object opens the range of this number. */
  target?: { number: number };
}

const RANGE = 40;

/** More than one price in the series: then each locked frame shows its own. */
export const hasSeveralPrices = (episodes: readonly EpisodeListItem[]): boolean =>
  new Set(episodes.flatMap(({ access }) => (access.price === null ? [] : [access.price]))).size > 1;

/** Contact sheet of a series: upright stills edge to edge. A long series is cut into ranges. */
export function EpisodeGrid({
  episodes,
  currentNumber,
  onSelect,
  className,
  variant = 'frame',
  rangeSize = RANGE,
  href,
  target,
}: EpisodeGridProps) {
  const { t } = useI18n();
  const rangeOf = (number: number | undefined) =>
    Math.floor(Math.max(0, episodes.findIndex((episode) => episode.number === number)) / rangeSize);
  const [picked, setPicked] = useState<number>();
  const [asked, setAsked] = useState(target);
  if (asked !== target) {
    setAsked(target);
    if (target) setPicked(rangeOf(target.number));
  }
  const range = picked ?? rangeOf(currentNumber);
  const showPrice = hasSeveralPrices(episodes);
  const ranges = Array.from({ length: Math.ceil(episodes.length / rangeSize) }, (_, index) => {
    const part = episodes.slice(index * rangeSize, (index + 1) * rangeSize);
    return {
      id: String(index),
      label: t('player.range', { from: part[0]!.number, to: part.at(-1)!.number }),
    };
  });
  const grid = (
    <ul className={clsx('grid', className ?? 'grid-cols-4 gap-0.5')}>
      {episodes.slice(range * rangeSize, (range + 1) * rangeSize).map((episode) => (
        <li key={episode.id}>
          <EpisodeTile
            episode={episode}
            variant={variant}
            isCurrent={episode.number === currentNumber}
            showPrice={showPrice}
            href={href?.(episode)}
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
