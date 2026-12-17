import type { SeriesCard, SeriesResume } from '@platform/contracts';
import type { GuestActor, UserActor } from '../../kernel/context/actor';

/** A person or device that can like, save and watch. Only what names the owner of a row, because events know no more. */
export type Fan = Pick<UserActor, 'kind' | 'userId'> | Pick<GuestActor, 'kind' | 'guestSessionId'>;

export interface EngagementCounts {
  likes: number;
  favorites: number;
  follows: number;
}

/** What this person did with a series. */
export interface SeriesEngagement {
  isFavorite: boolean;
  isFollowing: boolean;
  notifyNewEpisodes: boolean;
}

/** A saved series as the list shows it. */
export interface ShelfEntry {
  series: SeriesCard;
  completedEpisodes: number;
  lastWatchedAt: Date | null;
  resume: SeriesResume | null;
}

/**
 * Provided by `discovery` (layer 7), which knows cards, lock states and progress. Series that are offline or not available
 * to this person are missing in the answer: their rows stay and come back with the series.
 */
export const SERIES_SHELF = Symbol('SERIES_SHELF');
export interface SeriesShelfPort {
  entries(seriesIds: readonly string[], locale?: string): Promise<Map<string, ShelfEntry>>;
}
