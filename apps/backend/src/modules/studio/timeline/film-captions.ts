import type { CaptionLine, CaptionShot } from '@platform/contracts/dist/captions';
import type { FilmParams } from './film-plan';

/**
 * The subtitles that a person has looked at: `render_jobs.params.captions` of the film he saw. They belong to the film and
 * not to the episode, because another film has other shots at other times.
 */
export interface FilmCaptions {
  savedAt: string;
  /** The `.srt` file. */
  assetId: string;
  lines: CaptionLine[];
}

/** Null for a film without subtitles. */
export const captionsOf = (params: unknown): FilmCaptions | null =>
  (params as { captions?: FilmCaptions } | null)?.captions ?? null;

/** For the one who writes the params of a film anew. */
export function keptCaptions(params: unknown): { captions?: FilmCaptions } {
  const captions = captionsOf(params);
  return captions ? { captions } : {};
}

/** When each shot is on the picture: its frames in the finished film, without what was cut from the edges of its take. */
export function windowsOf({ fps, report }: FilmParams): Omit<CaptionShot, 'speeches'>[] {
  let frames = 0;
  return (report?.parts ?? []).map(({ shotId, first, end }) => {
    const startMs = Math.round((frames * 1000) / fps);
    frames += end - first;
    return { shotId, startMs, endMs: Math.round((frames * 1000) / fps) };
  });
}
