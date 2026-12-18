import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { CacheService } from '../../kernel/cache/cache.service';
import { wasNeverPublic } from '../access/access-rules';
import { CatalogService } from '../catalog/catalog.service';
import type { EpisodeAccessFacts } from '../catalog/catalog.types';
import { ownerId, ownerSql, type Watcher } from './owner';
import type { EpisodeLength } from './progress-rules';
import type { SubtitlePreference } from './track-choice';

const TTL_SECONDS = 30;
/** The same defaults as `getPreferences`. */
const DEFAULT_SUBTITLES: SubtitlePreference = { isEnabled: true, languageCode: null };

export interface WatchableEpisode extends EpisodeLength {
  facts: EpisodeAccessFacts;
}

export interface NextEpisode {
  episodeId: string;
  positionMs: number;
}

/** The published episode after another one in its series. */
export interface FollowingEpisode {
  episodeId: string;
  seriesId: string;
  number: number;
}

/**
 * What playback needs to know from the owners below it. The credits marker, the next episodes, the subtitle and the
 * auto-unlock preference are read from their tables, because the services of `catalog` and `users` do not offer them yet.
 */
@Injectable()
export class PlaybackReads {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cache: CacheService,
    private readonly catalog: CatalogService,
  ) {}

  /** Episodes that people could ever open, also when they are offline now. Others are missing in the answer. */
  async episodes(ids: readonly string[]): Promise<Map<string, WatchableEpisode>> {
    const wanted = [...new Set(ids)];
    const [facts, credits] = await Promise.all([
      this.catalog.episodeFacts(wanted),
      this.prisma.episode.findMany({
        where: { id: { in: wanted }, creditsStartMs: { not: null } },
        select: { id: true, creditsStartMs: true },
      }),
    ]);
    const creditsOf = new Map(credits.map(({ id, creditsStartMs }) => [id, creditsStartMs]));
    return new Map(
      [...facts.values()]
        .filter((episode) => !wasNeverPublic(episode))
        .map((episode) => [
          episode.episodeId,
          {
            facts: episode,
            durationMs: episode.durationMs,
            creditsStartMs: creditsOf.get(episode.episodeId) ?? null,
          },
        ]),
    );
  }

  async creditsStart(episodeId: string): Promise<number | null> {
    const row = await this.prisma.episode.findUnique({
      where: { id: episodeId },
      select: { creditsStartMs: true },
    });
    return row?.creditsStartMs ?? null;
  }

  /** The first episode after each place that this person has not finished, by series. One statement for a whole page. */
  async nextEpisodes(
    actor: Watcher,
    places: readonly { seriesId: string; after: number }[],
  ): Promise<Map<string, NextEpisode>> {
    if (places.length === 0) return new Map();
    const rows = await this.prisma.$queryRaw<(NextEpisode & { seriesId: string })[]>`
      SELECT place.series_id AS "seriesId", next.id AS "episodeId", next.position_ms AS "positionMs"
        FROM unnest(${places.map(({ seriesId }) => seriesId)}::uuid[], ${places.map(({ after }) => after)}::int[])
             AS place(series_id, after)
       CROSS JOIN LATERAL (
          SELECT e.id, coalesce(p.position_ms, 0) AS position_ms
            FROM episodes e
            LEFT JOIN (SELECT episode_id, position_ms, completed FROM watch_progress WHERE ${ownerSql(actor)}) p
              ON p.episode_id = e.id
           WHERE e.series_id = place.series_id AND e.sequence_index > place.after AND e.kind = 'EPISODE'
             AND e.status = 'PUBLISHED' AND e.deleted_at IS NULL AND p.completed IS NOT TRUE
           ORDER BY e.sequence_index LIMIT 1) AS next`;
    return new Map(rows.map(({ seriesId, ...next }) => [seriesId, next]));
  }

  /** The published episode right after each of these, by position in the series. One statement for all of them. */
  async following(episodes: readonly EpisodeAccessFacts[]): Promise<FollowingEpisode[]> {
    const places = episodes.filter(({ kind, sequenceIndex }) => kind === 'EPISODE' && sequenceIndex !== null);
    if (places.length === 0) return [];
    return this.prisma.$queryRaw<FollowingEpisode[]>`
      SELECT DISTINCT next.id AS "episodeId", next.series_id AS "seriesId", next.sequence_index AS number
        FROM unnest(${places.map(({ seriesId }) => seriesId)}::uuid[],
                    ${places.map(({ sequenceIndex }) => sequenceIndex!)}::int[]) AS place(series_id, after)
       CROSS JOIN LATERAL (
          SELECT e.id, e.series_id, e.sequence_index FROM episodes e
           WHERE e.series_id = place.series_id AND e.sequence_index > place.after AND e.kind = 'EPISODE'
             AND e.status = 'PUBLISHED' AND e.deleted_at IS NULL
           ORDER BY e.sequence_index LIMIT 1) AS next`;
  }

  /** BR-215: off by default, and never on for a minor (`profiles` refuses it). Read fresh: switching it off counts at once. */
  async autoUnlockOn(userId: string): Promise<boolean> {
    const profile = await this.prisma.profile.findUnique({
      where: { userId },
      select: { autoUnlockEnabled: true },
    });
    return profile?.autoUnlockEnabled === true;
  }

  subtitles(actor: Watcher): Promise<SubtitlePreference> {
    const tag = actor.kind === 'user' ? `user:${actor.userId}` : `guest:${actor.guestSessionId}`;
    return this.cache.wrap(
      `playback:subtitles:${ownerId(actor)}`,
      TTL_SECONDS,
      () => this.readSubtitles(actor),
      [tag],
    );
  }

  private async readSubtitles(actor: Watcher): Promise<SubtitlePreference> {
    if (actor.kind === 'user') {
      const profile = await this.prisma.profile.findUnique({
        where: { userId: actor.userId },
        select: { subtitlesEnabled: true, subtitleLanguageCode: true },
      });
      return profile
        ? { isEnabled: profile.subtitlesEnabled, languageCode: profile.subtitleLanguageCode }
        : DEFAULT_SUBTITLES;
    }
    const guest = await this.prisma.guestSession.findUnique({
      where: { id: actor.guestSessionId },
      select: { preferences: true },
    });
    const kept = guest?.preferences as { subtitlesEnabled?: boolean; subtitleLanguage?: string } | null;
    return {
      isEnabled: kept?.subtitlesEnabled ?? DEFAULT_SUBTITLES.isEnabled,
      languageCode: kept?.subtitleLanguage ?? null,
    };
  }
}
