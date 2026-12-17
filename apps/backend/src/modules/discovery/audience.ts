import type { ContentRating } from '@platform/contracts';
import type { SeriesView } from '../catalog/catalog.types';
import type { ViewerContext } from '../users/users.types';

/** Who may see a title in lists (BR-1340, BR-1402). Whether an episode plays is decided by `access` alone. */

const RATING_ORDER: Record<ContentRating, number> = { ALL: 0, AGE_13: 1, AGE_16: 2, AGE_18: 3 };

export function unavailableBecause(
  series: Pick<SeriesView, 'geo' | 'rating' | 'countryRatings'>,
  { countryCode, maxRating }: Pick<ViewerContext, 'countryCode' | 'maxRating'>,
): 'GEO_BLOCKED' | 'RATING_RESTRICTED' | null {
  const { mode, countries } = series.geo;
  // Rights are contracts: where we do not know the country, only worldwide titles are shown.
  const isInRegion =
    mode === 'WORLDWIDE' ||
    (countryCode !== null && countries.includes(countryCode) === (mode === 'ALLOW_LIST'));
  if (!isInRegion) return 'GEO_BLOCKED';
  const rating = (countryCode === null ? undefined : series.countryRatings[countryCode]) ?? series.rating;
  return RATING_ORDER[rating] > RATING_ORDER[maxRating] ? 'RATING_RESTRICTED' : null;
}

export const isRunningIn = (countries: readonly string[], countryCode: string | null): boolean =>
  countries.length === 0 || (countryCode !== null && countries.includes(countryCode));

/** `en-GB` and `en-US` understand each other. The scripts of one language (`zh-Hans`) do too. */
export const sameLanguage = (a: string, b: string): boolean => a.split('-')[0] === b.split('-')[0];

export const speaksOneOf = (tracks: readonly { code: string }[], languages: readonly string[]): boolean =>
  tracks.some(({ code }) => languages.some((language) => sameLanguage(language, code)));

/** The filters that every list of titles has. */
export interface LanguageFilter {
  audio?: string | undefined;
  subtitles?: string | undefined;
  allLanguages?: boolean | undefined;
}

/** Without a filter, lists cover the languages the person understands (BR-902). */
export function matchesLanguages(
  series: Pick<SeriesView, 'audioLanguages' | 'subtitleLanguages'>,
  { audio, subtitles, allLanguages = false }: LanguageFilter,
  contentLanguages: readonly string[],
): boolean {
  if (audio !== undefined && !speaksOneOf(series.audioLanguages, [audio])) return false;
  if (subtitles !== undefined && !speaksOneOf(series.subtitleLanguages, [subtitles])) return false;
  if (audio !== undefined || subtitles !== undefined || allLanguages) return true;
  return (
    speaksOneOf(series.audioLanguages, contentLanguages) ||
    speaksOneOf(series.subtitleLanguages, contentLanguages)
  );
}
