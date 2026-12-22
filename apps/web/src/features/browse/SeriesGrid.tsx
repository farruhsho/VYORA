import type { SeriesCard } from '@platform/contracts';
import type { ReactNode } from 'react';
import { commonBadges } from '@/components/media/badges';
import { SeriesPoster } from '@/components/media/SeriesPoster';

/** Posters in as many columns as the screen can carry. */
export function SeriesGrid({
  items,
  hrefOf,
  onOpen,
  first = 0,
}: {
  items: readonly SeriesCard[];
  hrefOf: (series: SeriesCard) => string;
  onOpen?: (series: SeriesCard, position: number) => void;
  /** Number of posters that are visible at once and load first. */
  first?: number;
}) {
  // A badge that most posters of the list carry says nothing about any one of them.
  const hiddenBadges = commonBadges(items);
  return (
    <ul
      className="grid grid-cols-2 gap-x-3 gap-y-7 sm:grid-cols-4 md:grid-cols-5 md:gap-x-5 lg:grid-cols-7"
      data-testid="app-series-grid"
    >
      {items.map((series, position) => (
        <li key={series.id} className="min-w-0">
          <SeriesPoster
            series={series}
            variant="grid"
            href={hrefOf(series)}
            onClick={onOpen && (() => onOpen(series, position))}
            priority={position < first}
            hiddenBadges={hiddenBadges}
          />
        </li>
      ))}
    </ul>
  );
}

/** Title, one line and the picture-free head of a list page. */
export function PageHead({ title, children }: { title: ReactNode; children?: ReactNode }) {
  return (
    <header className="pt-4 md:pt-6">
      <h1 className="type-display-md text-balance md:type-display-lg" dir="auto">
        {title}
      </h1>
      {children}
    </header>
  );
}
