import { ContentRatingSchema, type ContentRating } from '@platform/contracts';
import type { Prisma } from '@prisma/client';
import { contentHash } from '../../kernel/util/canonical-json';
import type { AiDisclosure, EpisodeDetails, GeoRule } from './catalog.types';

export const DETAILS = {
  series: { include: { countryRatings: true, productionProject: { select: { id: true } } } },
  translations: true,
} satisfies Prisma.EpisodeInclude;
export type DetailsRow = Prisma.EpisodeGetPayload<{ include: typeof DETAILS }>;

export function disclosureOf(value: Prisma.JsonValue | null): AiDisclosure | null {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return null;
  const { aiVideo, aiAudio, aiTranslation, labelText } = value;
  return {
    video: aiVideo === true,
    audio: aiAudio === true,
    translation: aiTranslation === true,
    label: typeof labelText === 'string' ? labelText : null,
  };
}

export const geoOf = (
  episode: { geoMode: GeoRule['mode'] | null; geoCountryCodes: string[] },
  series: { geoMode: GeoRule['mode']; geoCountryCodes: string[] },
): GeoRule =>
  episode.geoMode === null
    ? { mode: series.geoMode, countries: series.geoCountryCodes }
    : { mode: episode.geoMode, countries: episode.geoCountryCodes };

export function detailsOf(episode: DetailsRow): EpisodeDetails {
  const { series } = episode;
  const original = episode.translations.find(
    ({ languageCode }) => languageCode === episode.originalLanguageCode,
  );
  const { mode, countries } = geoOf(episode, series);
  return {
    kind: episode.kind,
    seasonNumber: episode.seasonNumber,
    episodeNumber: episode.episodeNumber,
    creditsStartMs: episode.creditsStartMs,
    title: original?.title ?? null,
    synopsis: original?.synopsis ?? null,
    rating: episode.ratingOverride ?? series.rating,
    countryRatings: Object.fromEntries(
      series.countryRatings.map(({ countryCode, rating }) => [countryCode, rating]),
    ),
    geo: { mode, countries: [...countries].sort() },
    isAiGenerated: episode.isAiGenerated,
    isSeriesAiGenerated: series.isAiGenerated,
    aiDisclosure: disclosureOf(series.aiDisclosure),
  };
}

const rank = (rating: ContentRating): number => ContentRatingSchema.options.indexOf(rating);

/**
 * True when `after` shows nobody anything that `before` did not show them: every country keeps at least its rating, no
 * country is added, labels are only added, and every text and number stays. Unknown countries see only worldwide titles.
 */
export function isNarrowing(before: EpisodeDetails, after: EpisodeDetails): boolean {
  const fixed = ({ kind, seasonNumber, episodeNumber, creditsStartMs, title, synopsis }: EpisodeDetails) => ({
    kind,
    seasonNumber,
    episodeNumber,
    creditsStartMs,
    title,
    synopsis,
  });
  if (contentHash(fixed(before)) !== contentHash(fixed(after))) return false;
  if ((before.aiDisclosure?.label ?? null) !== (after.aiDisclosure?.label ?? null)) return false;

  const ratingIn = ({ rating, countryRatings }: EpisodeDetails, country: string) =>
    countryRatings[country] ?? rating;
  const countries = new Set([...Object.keys(before.countryRatings), ...Object.keys(after.countryRatings)]);
  if (rank(after.rating) < rank(before.rating)) return false;
  for (const country of countries)
    if (rank(ratingIn(after, country)) < rank(ratingIn(before, country))) return false;
  if (!isWithin(after.geo, before.geo)) return false;

  const labels = (details: EpisodeDetails) => [
    details.isAiGenerated,
    details.isSeriesAiGenerated,
    details.aiDisclosure?.video === true,
    details.aiDisclosure?.audio === true,
    details.aiDisclosure?.translation === true,
  ];
  const [was, is] = [labels(before), labels(after)];
  return was.every((label, index) => !label || is[index]);
}

/** Every country where `inner` plays, `outer` plays too. */
function isWithin(inner: GeoRule, outer: GeoRule): boolean {
  if (outer.mode === 'WORLDWIDE') return true;
  if (inner.mode === 'WORLDWIDE') return false;
  if (outer.mode === 'ALLOW_LIST')
    return inner.mode === 'ALLOW_LIST' && inner.countries.every((code) => outer.countries.includes(code));
  return inner.mode === 'ALLOW_LIST'
    ? inner.countries.every((code) => !outer.countries.includes(code))
    : outer.countries.every((code) => inner.countries.includes(code));
}
