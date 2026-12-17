import type { NetworkMode } from '@platform/contracts';
import type { PlaybackHeight } from '../media/media.types';
import type { AudioSource, SubtitleSource } from '../media/media.types';

const LADDER: readonly PlaybackHeight[] = [360, 540, 720, 1080];

/** NFR-PERF-08: 360p has 0.6 Mbps (Data Saver allows 0.8), 540p has 1.3 Mbps (cellular allows 1.6). */
const NETWORK_LIMIT: Record<NetworkMode, number> = {
  DATA_SAVER: 360,
  CELLULAR: 540,
  WIFI: 1080,
  UNKNOWN: 1080,
};

export interface PictureLimits {
  planHeight: number;
  networkMode: NetworkMode;
  ownLimit: number | undefined;
}

/** Highest picture of the token, and the highest one that the manifest then really has. */
export function pictureOf(
  heights: readonly number[],
  { planHeight, networkMode, ownLimit = 1080 }: PictureLimits,
): { allowed: PlaybackHeight; maxHeight: number } {
  const limit = Math.min(planHeight, NETWORK_LIMIT[networkMode], ownLimit);
  const lowest = Math.min(...heights);
  // Every cut has a small picture. If one had not, its smallest is better than a black screen.
  const wanted = Math.max(limit, lowest);
  const allowed = LADDER.findLast((height) => height <= wanted) ?? LADDER[0]!;
  return { allowed, maxHeight: Math.max(...heights.filter((height) => height <= allowed), lowest) };
}

/** `en` and `en-US` are one language for a listener. The exact one wins. */
function trackIn<T extends { languageCode: string }>(tracks: readonly T[], language: string): T | undefined {
  const base = (code: string) => code.split('-', 1)[0]!.toLowerCase();
  return (
    tracks.find(({ languageCode }) => languageCode.toLowerCase() === language.toLowerCase()) ??
    tracks.find(({ languageCode }) => base(languageCode) === base(language))
  );
}

export interface AudioChoice {
  track: AudioSource | null;
  /** The first language of the person, when the episode does not have it. */
  missingLanguage: string | null;
}

/** LANG-003: the first content language with sound, otherwise the default track of the episode. */
export function chooseAudio(tracks: readonly AudioSource[], languages: readonly string[]): AudioChoice {
  // Comments and descriptions are for people who ask for them.
  const spoken = tracks.filter(({ kind }) => kind === 'ORIGINAL' || kind === 'DUB');
  const [favorite] = languages;
  const missingLanguage =
    spoken.length > 0 && favorite !== undefined && !trackIn(spoken, favorite) ? favorite : null;
  for (const language of languages) {
    const track = trackIn(spoken, language);
    if (track) return { track, missingLanguage };
  }
  const track =
    spoken.find(({ isDefault }) => isDefault) ??
    spoken.find(({ kind }) => kind === 'ORIGINAL') ??
    spoken[0] ??
    null;
  return { track, missingLanguage };
}

export interface SubtitlePreference {
  isEnabled: boolean;
  /** Null: the language that the person understands best. */
  languageCode: string | null;
}

const SUBTITLE_ORDER: readonly SubtitleSource['kind'][] = ['SUBTITLES', 'CAPTIONS', 'SDH'];

export function chooseSubtitle(
  tracks: readonly SubtitleSource[],
  preference: SubtitlePreference,
  languages: readonly string[],
): SubtitleSource | null {
  if (!preference.isEnabled) return null;
  const wanted = preference.languageCode === null ? languages : [preference.languageCode, ...languages];
  // Forced subtitles translate only signs and foreign words: players show them by themselves.
  const readable = SUBTITLE_ORDER.flatMap((kind) => tracks.filter((track) => track.kind === kind));
  for (const language of wanted) {
    const track = trackIn(readable, language);
    if (track) return track;
  }
  return null;
}
