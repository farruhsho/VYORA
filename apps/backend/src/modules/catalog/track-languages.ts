import { Prisma } from '@prisma/client';
import type { Tx } from '../../prisma/prisma.service';

/*
 * Reads of the track tables of media. Lists are filtered and counted by language inside the database: asking media for
 * the tracks of every episode of every series would load the whole catalogue for one page.
 */

/** A track of an older cut is not in the playlist of the current one. One cut can have several packages. */
const FITS = Prisma.sql`(t.video_asset_id IS NULL OR t.video_asset_id = e.current_video_asset_id OR EXISTS (
  SELECT 1 FROM video_assets own JOIN video_assets now ON now.content_hash = own.content_hash
  WHERE own.id = t.video_asset_id AND now.id = e.current_video_asset_id))`;
/** Forced subtitles only translate signs, and commentary or audio description is no language version. */
const AUDIO = Prisma.sql`t.state = 'PUBLISHED' AND t.kind IN ('ORIGINAL', 'DUB') AND ${FITS}`;
const SUBTITLES = Prisma.sql`t.state = 'PUBLISHED' AND t.kind <> 'FORCED' AND ${FITS}`;
const PUBLIC_EPISODE = Prisma.sql`e.status = 'PUBLISHED' AND e.deleted_at IS NULL AND e.kind = 'EPISODE'`;

export interface SeriesLanguages {
  audio: { code: string; isAiVoice: boolean }[];
  subtitles: { code: string; isMachineTranslated: boolean }[];
}

/** Languages with a published track of a published episode, per series. */
export async function languagesOfSeries(
  db: Tx,
  seriesIds: readonly string[],
): Promise<Map<string, SeriesLanguages>> {
  const result = new Map<string, SeriesLanguages>();
  if (seriesIds.length === 0) return result;
  const ids = Prisma.sql`e.series_id = ANY (${[...seriesIds]}::uuid[])`;
  const of = (id: string) => {
    const found = result.get(id) ?? { audio: [], subtitles: [] };
    result.set(id, found);
    return found;
  };
  // A language counts as made by a machine only when no episode has a human version of it.
  const audio = await db.$queryRaw<{ seriesId: string; code: string; isAiVoice: boolean }[]>`
    SELECT e.series_id AS "seriesId", t.language_code AS code, bool_and(t.is_ai_voice) AS "isAiVoice"
    FROM audio_tracks t JOIN episodes e ON e.id = t.episode_id
    WHERE ${ids} AND ${PUBLIC_EPISODE} AND ${AUDIO}
    GROUP BY 1, 2 ORDER BY 2`;
  for (const { seriesId, code, isAiVoice } of audio) of(seriesId).audio.push({ code, isAiVoice });
  const subtitles = await db.$queryRaw<{ seriesId: string; code: string; isMachineTranslated: boolean }[]>`
    SELECT e.series_id AS "seriesId", t.language_code AS code,
           bool_and(t.is_machine_translated) AS "isMachineTranslated"
    FROM subtitle_tracks t JOIN episodes e ON e.id = t.episode_id
    WHERE ${ids} AND ${PUBLIC_EPISODE} AND ${SUBTITLES}
    GROUP BY 1, 2 ORDER BY 2`;
  for (const { seriesId, code, isMachineTranslated } of subtitles)
    of(seriesId).subtitles.push({ code, isMachineTranslated });
  return result;
}

/** Condition on `series s`: at least one published episode has sound or subtitles in the language. */
export const hasLanguage = (languageCode: string): Prisma.Sql => Prisma.sql`EXISTS (
  SELECT 1 FROM episodes e WHERE e.series_id = s.id AND ${PUBLIC_EPISODE} AND (
    EXISTS (SELECT 1 FROM audio_tracks t WHERE t.episode_id = e.id AND t.language_code = ${languageCode} AND ${AUDIO})
    OR EXISTS (SELECT 1 FROM subtitle_tracks t
               WHERE t.episode_id = e.id AND t.language_code = ${languageCode} AND ${SUBTITLES})))`;

/** Published series per language. */
export async function countSeriesByLanguage(
  db: Tx,
): Promise<Map<string, { audio: number; subtitles: number }>> {
  const rows = await db.$queryRaw<{ code: string; audio: number; subtitles: number }[]>`
    SELECT code, count(DISTINCT series_id) FILTER (WHERE audio)::int AS audio,
           count(DISTINCT series_id) FILTER (WHERE NOT audio)::int AS subtitles
    FROM (
      SELECT t.language_code AS code, e.series_id, true AS audio
      FROM audio_tracks t JOIN episodes e ON e.id = t.episode_id WHERE ${PUBLIC_EPISODE} AND ${AUDIO}
      UNION ALL
      SELECT t.language_code, e.series_id, false
      FROM subtitle_tracks t JOIN episodes e ON e.id = t.episode_id WHERE ${PUBLIC_EPISODE} AND ${SUBTITLES}
    ) tracks
    JOIN series s ON s.id = tracks.series_id AND s.status = 'PUBLISHED' AND s.deleted_at IS NULL
    GROUP BY code`;
  return new Map(rows.map(({ code, audio, subtitles }) => [code, { audio, subtitles }]));
}
