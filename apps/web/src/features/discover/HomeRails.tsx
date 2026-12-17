'use client';

import type { HomeRail } from '@platform/contracts';
import { useEffect, useRef } from 'react';
import { Rail } from '@/components/media/Rail';
import { SeriesPoster } from '@/components/media/SeriesPoster';
import { routes } from '@/config/routes';
import { useI18n } from '@/i18n/provider';
import { track } from '@/lib/analytics/track';

/** Rails in the order of the editors. An empty one leaves no gap. */
export function HomeRails({ rails }: { rails: readonly HomeRail[] }) {
  return (
    <>
      {rails
        .filter((rail) => rail.items.length > 0)
        .map((rail) => (
          <OneRail key={rail.id} rail={rail} />
        ))}
    </>
  );
}

const token = (id: string) => id.replace(/[^A-Za-z0-9_.:-]/g, '-').slice(0, 64);

function OneRail({ rail }: { rail: HomeRail }) {
  const { path } = useI18n();
  const box = useRef<HTMLDivElement>(null);
  const railId = token(rail.id);

  useEffect(() => {
    const element = box.current;
    if (!element || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return;
        observer.disconnect();
        track('home_rail_impression', { railId });
      },
      { threshold: 0.5 },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [railId]);

  return (
    <div ref={box} className="min-w-0">
      <Rail title={rail.title} subtitle={rail.subtitle} seeAllHref={rail.path ? path(rail.path) : null}>
        {rail.items.map((series, position) => (
          <SeriesPoster
            key={series.id}
            series={series}
            rank={rail.kind === 'TRENDING' ? position + 1 : undefined}
            href={path(routes.series(series))}
            onClick={() => track('home_item_click', { seriesId: series.id, railId, position })}
          />
        ))}
      </Rail>
    </div>
  );
}
