'use client';

import type { HomeRail } from '@platform/contracts';
import { Rail } from '@/components/media/Rail';
import { SeriesPoster } from '@/components/media/SeriesPoster';
import { routes } from '@/config/routes';
import { useI18n } from '@/i18n/provider';

/** Rails in the order of the editors. An empty one leaves no gap. */
export function HomeRails({ rails }: { rails: readonly HomeRail[] }) {
  const { path } = useI18n();
  return (
    <div className="grid grid-cols-1 gap-10 py-8 md:gap-12">
      {rails
        .filter((rail) => rail.items.length > 0)
        .map((rail) => (
          <Rail
            key={rail.id}
            title={rail.title}
            subtitle={rail.subtitle}
            seeAllHref={rail.path ? path(rail.path) : null}
          >
            {rail.items.map((series, index) => (
              <SeriesPoster
                key={series.id}
                series={series}
                rank={rail.kind === 'TRENDING' ? index + 1 : undefined}
                href={path(routes.series(series))}
              />
            ))}
          </Rail>
        ))}
    </div>
  );
}
