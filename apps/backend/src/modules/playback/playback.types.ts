import type { AccessSource, NetworkMode } from '@platform/contracts';
import type { GuestActor, UserActor } from '../../kernel/context/actor';

/** People who can have progress, history and streams. */
export type Watcher = GuestActor | UserActor;

/** One row per unfinished series, last watched first. The side of `discovery`: ids and times, no texts. */
export interface ContinueCandidate {
  seriesId: string;
  nextEpisodeId: string;
  positionMs: number;
  lastWatchedAt: Date;
}

/** What a running session remembers for the progress of the person. */
export interface SessionFacts {
  id: string;
  episodeId: string;
  accessSource: AccessSource;
  networkMode: NetworkMode;
  issuedAt: Date;
  isStaffPreview: boolean;
}
