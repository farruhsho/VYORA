/**
 * Short links for posts and descriptions of clips: `/s/4bf3rz/1` opens episode 1 of the title with the short id 4bf3rz.
 * The short id is a part of the id of the title (NAVIGATION 5.1), so the link survives a new name, another language and
 * a new slug.
 */
const SHORT_ID = /(?:^|-)([0-9a-hjkmnp-tv-z]{6})$/;

/** `ранг-пепел-4bf3rz` -> `4bf3rz`. Null when the address has no short id. */
export const shortIdOf = (slug: string): string | null => SHORT_ID.exec(slug)?.[1] ?? null;

export const shortPath = (shortId: string, episode: number): string => `/s/${shortId}/${episode}`;

/** Where a clip is posted. The value is the `utm_source` of its link. */
export const CLIP_PLACES = ['tiktok', 'instagram', 'youtube', 'telegram', 'whatsapp'] as const;
export type ClipPlace = (typeof CLIP_PLACES)[number];

/** Name of a clip as a label: lower case, no spaces, at most 64 signs (the limit of the API). */
export const clipLabel = (name: string): string =>
  name
    .normalize('NFC')
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, '-')
    .slice(0, 64)
    .replace(/^-+|-+$/g, '');

export function clipLink({
  origin,
  shortId,
  episode,
  place,
  clip,
}: {
  origin: string;
  shortId: string;
  episode: number;
  place: ClipPlace;
  /** What to tell apart later: the name or number of the clip. */
  clip: string;
}): string {
  const query = new URLSearchParams({ utm_source: place, utm_medium: 'clip' });
  const label = clipLabel(clip);
  if (label) query.set('utm_campaign', label);
  return `${origin}${shortPath(shortId, episode)}?${query}`;
}
