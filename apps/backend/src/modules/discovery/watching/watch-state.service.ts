import type { EpisodeProgress, SeriesResume } from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import type { Actor } from '../../../kernel/context/actor';
import type { EpisodeView } from '../../catalog/catalog.types';
import { isFan } from '../../engagement/engagement.service';
import { WatchRecords, type WatchedEpisode } from './watch-records';

/** How far one person is in one series. */
export interface SeriesWatchState {
  lastWatchedAt: Date;
  /** Last watched first. */
  episodes: readonly WatchedEpisode[];
}

@Injectable()
export class WatchStates {
  constructor(private readonly records: WatchRecords) {}

  /** Without ids: every series this person has ever opened. Series without a row are missing. */
  async of(actor: Actor, seriesIds?: readonly string[]): Promise<Map<string, SeriesWatchState>> {
    const states = new Map<string, { lastWatchedAt: Date; episodes: WatchedEpisode[] }>();
    if (!isFan(actor) || seriesIds?.length === 0) return states;
    for (const row of await this.records.episodes(actor, seriesIds)) {
      const state = states.get(row.seriesId);
      if (state) state.episodes.push(row);
      else states.set(row.seriesId, { lastWatchedAt: row.watchedAt, episodes: [row] });
    }
    return states;
  }
}

export const completedOf = (state: SeriesWatchState | undefined): Set<string> =>
  new Set(state?.episodes.filter(({ completed }) => completed).map(({ episodeId }) => episodeId));

export const progressOf = (row: WatchedEpisode | undefined): EpisodeProgress | null =>
  row
    ? {
        // The new cut of an episode can be shorter than the old one.
        positionMs: Math.min(row.positionMs, row.durationMs),
        durationMs: row.durationMs,
        completed: row.completed,
      }
    : null;

/**
 * Where "Play" or "Continue" goes on: the episode that was open last, or the next one when that was finished. `episodes`
 * are the published ones in order. `isFinished`: nothing is left, so it starts again.
 */
export function resumeOf(
  state: SeriesWatchState | undefined,
  episodes: readonly EpisodeView[],
): { resume: SeriesResume; isFinished: boolean } | null {
  const [first] = episodes;
  if (!first) return null;
  const at = (episode: EpisodeView, positionMs: number, reason: SeriesResume['reason']): SeriesResume => ({
    episodeId: episode.id,
    number: episode.number!,
    positionMs,
    durationMs: episode.durationMs,
    reason,
  });
  const places = new Map(episodes.map(({ id }, place) => [id, place]));
  // Rows of episodes that are offline now say nothing about where to go on.
  const rows = state?.episodes.filter(({ episodeId }) => places.has(episodeId)) ?? [];
  const last = rows[0];
  if (!last) return { resume: at(first, 0, 'START'), isFinished: false };
  const place = places.get(last.episodeId)!;
  if (!last.completed) {
    const reason = last.positionMs > 0 ? 'CONTINUE' : 'START';
    return { resume: at(episodes[place]!, last.positionMs, reason), isFinished: false };
  }
  const seen = new Map(rows.map((row) => [row.episodeId, row]));
  const next = episodes.slice(place + 1).find(({ id }) => !seen.get(id)?.completed);
  if (!next) return { resume: at(first, 0, 'START'), isFinished: true };
  return { resume: at(next, seen.get(next.id)?.positionMs ?? 0, 'NEXT_EPISODE'), isFinished: false };
}
