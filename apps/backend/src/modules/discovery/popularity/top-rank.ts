import type { TopRank } from '@platform/contracts';
import type { SeriesView } from '../../catalog/catalog.types';

/** A Top-10: the TOP_10 rail and the chips of the feed count the same ten places. */
export const TOP_PLACES = 10;

/** Where a title stands, without the language of a request. */
export interface TopPlace {
  position: number;
  /** `all`: the overall ranking. Else the slug of the primary genre of the title. */
  scope: 'all' | string;
}

export interface TopPlaces {
  places: Record<string, TopPlace>;
  /** Titles with a score above 0: fewer than 10 make the overall list «Топ недели» instead of «Топ-10». */
  rankedCount: number;
}

/**
 * The places of the Top-10s from titles that are already in the order of popularity. Only a title with a score above 0
 * has a place (as in the TOP_10 rail). The overall place wins; else the place among the titles of its primary genre (a
 * title is in a genre when it has the genre at all, as in the rail of the genre).
 */
export function topPlacesOf(
  ordered: readonly SeriesView[],
  scoreOf: (view: SeriesView) => number,
): TopPlaces {
  const ranked = ordered.filter((view) => scoreOf(view) > 0);
  const places: Record<string, TopPlace> = {};
  ranked.slice(0, TOP_PLACES).forEach(({ id }, index) => {
    places[id] = { position: index + 1, scope: 'all' };
  });
  // One pass: how many titles of each genre stand before this one, so a large catalog costs little.
  const inGenre = new Map<string, number>();
  for (const view of ranked) {
    for (const slug of new Set(view.genres.map((genre) => genre.slug))) {
      inGenre.set(slug, (inGenre.get(slug) ?? 0) + 1);
    }
    const primary = view.genres[0]?.slug;
    if (places[view.id] || primary === undefined) continue;
    const position = inGenre.get(primary)!;
    if (position <= TOP_PLACES) places[view.id] = { position, scope: primary };
  }
  return { places, rankedCount: ranked.length };
}

const OVERALL: Record<'en' | 'ru', { full: string; short: string }> = {
  en: { full: `Top ${TOP_PLACES}`, short: 'Top of the week' },
  ru: { full: `Топ-${TOP_PLACES}`, short: 'Топ недели' },
};

/**
 * The place of a title in the language of the request. `view` is the title as the request reads it, so the name of the
 * genre is in that language. Null without a place: no rank is made up.
 */
export function topRankOf(
  { places, rankedCount }: TopPlaces,
  view: Pick<SeriesView, 'id' | 'genres'>,
  locale: string,
): TopRank | null {
  const place = places[view.id];
  if (!place) return null;
  if (place.scope === 'all') {
    const texts = OVERALL[locale.split('-')[0] === 'ru' ? 'ru' : 'en'];
    return {
      position: place.position,
      scope: 'all',
      scopeLabel: rankedCount >= TOP_PLACES ? texts.full : texts.short,
    };
  }
  const genre = view.genres.find(({ slug }) => slug === place.scope);
  return genre ? { position: place.position, scope: place.scope, scopeLabel: genre.name } : null;
}
