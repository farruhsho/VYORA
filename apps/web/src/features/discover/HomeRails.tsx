'use client';

import type { HomeRail, SeriesBadge } from '@platform/contracts';
import { useEffect, useMemo, useRef, useState } from 'react';
import { commonBadges } from '@/components/media/badges';
import { Rail } from '@/components/media/Rail';
import { SeriesPoster } from '@/components/media/SeriesPoster';
import { routes } from '@/config/routes';
import { useContinueWatching } from '@/features/library/queries';
import { useI18n } from '@/i18n/provider';
import { track } from '@/lib/analytics/track';

const LANGUAGE_KINDS: ReadonlySet<HomeRail['kind']> = new Set(['AUDIO_LANGUAGE', 'SUBTITLE_LANGUAGE']);
/** A language rail with this share of titles already on the page above it is the same rail in another order. */
const REPEATED = 0.8;

/** The language of a language rail, from its "See all" address (`/discover/language/ru`, `?audio=ru`) or its id. */
function languageOf(rail: HomeRail): string | undefined {
  const fromPath = rail.path?.match(/\/language\/([^/?#]+)|[?&](?:audio|subtitles)=([^&#]+)/);
  return fromPath?.[1] ?? fromPath?.[2] ?? rail.id.split(':')[1];
}

/**
 * The rails that are worth a row, in the order of the editors. An empty one leaves no gap. A language rail goes when most
 * of its titles were already shown above it (`seen`: the titles of "Continue watching"), and subtitles in a language go
 * when its audio rail is there. Editorial rails always stay: the category strip links to them.
 */
export function visibleRails(rails: readonly HomeRail[], seen: Iterable<string> = []): HomeRail[] {
  const shown = new Set(seen);
  const audio = new Set<string>();
  const result: HomeRail[] = [];
  for (const rail of rails) {
    if (rail.items.length === 0) continue;
    if (LANGUAGE_KINDS.has(rail.kind)) {
      const language = languageOf(rail);
      if (rail.kind === 'SUBTITLE_LANGUAGE' && language && audio.has(language)) continue;
      const repeated = rail.items.filter((series) => shown.has(series.id)).length;
      if (repeated >= rail.items.length * REPEATED) continue;
      if (rail.kind === 'AUDIO_LANGUAGE' && language) audio.add(language);
    }
    for (const series of rail.items) shown.add(series.id);
    result.push(rail);
  }
  return result;
}

export function HomeRails({ rails }: { rails: readonly HomeRail[] }) {
  const continuing = useContinueWatching();
  // "Continue watching" as it is when the page appears, and not later: the server renders without it, so a list that
  // arrives after the first paint would pull a rail out from under the reader. On a later visit it is in the cache.
  const [seen] = useState(() => (continuing.data?.pages[0]?.items ?? []).map((item) => item.series.id));
  const visible = useMemo(() => visibleRails(rails, seen), [rails, seen]);
  // A badge that most posters on the page carry says nothing, so none of them shows it.
  const common = useMemo(() => commonBadges(visible.flatMap((rail) => rail.items)), [visible]);
  return (
    <>
      {visible.map((rail) => (
        <OneRail key={rail.id} rail={rail} hiddenBadges={common} />
      ))}
    </>
  );
}

const token = (id: string) => id.replace(/[^A-Za-z0-9_.:-]/g, '-').slice(0, 64);

function OneRail({ rail, hiddenBadges }: { rail: HomeRail; hiddenBadges: ReadonlySet<SeriesBadge> }) {
  const { path } = useI18n();
  const box = useRef<HTMLDivElement>(null);
  const railId = token(rail.id);
  const ranked = rail.kind === 'TRENDING' || rail.kind === 'TOP_10';
  // The numeral of a top already says it is a hit.
  const hidden = useMemo(
    () => (ranked ? new Set<SeriesBadge>([...hiddenBadges, 'HOT']) : hiddenBadges),
    [ranked, hiddenBadges],
  );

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
            rank={ranked ? position + 1 : undefined}
            rankTone={rail.kind === 'TOP_10' ? 'top' : 'quiet'}
            hiddenBadges={hidden}
            href={path(routes.series(series))}
            onClick={() => track('home_item_click', { seriesId: series.id, railId, position })}
          />
        ))}
      </Rail>
    </div>
  );
}
