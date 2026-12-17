import type { AccessSource } from '@platform/contracts';
import type { Prisma } from '@prisma/client';

export type { Watcher } from './owner';

/** One row per unfinished series, last watched first. The side of `discovery`: ids and times, no texts. */
export interface ContinueCandidate {
  seriesId: string;
  nextEpisodeId: string;
  positionMs: number;
  lastWatchedAt: Date;
}

/** What a session remembers for the progress of the person. */
export const SESSION_FACTS = {
  id: true,
  episodeId: true,
  accessSource: true,
  audioLanguageCode: true,
  countryCode: true,
  isStaffPreview: true,
  issuedAt: true,
  leaseExpiresAt: true,
  endedAt: true,
  createdAt: true,
} as const satisfies Prisma.PlaybackSessionSelect;
export type SessionFacts = Prisma.PlaybackSessionGetPayload<{ select: typeof SESSION_FACTS }>;

/** A visit that ended before this was a swipe past the title, not a start (BR-904). */
export const STARTED_MS = 3_000;

/** Sources of BR-202 whose view counts. A staff preview never does. */
export type ViewSource = Exclude<AccessSource, 'STAFF_PREVIEW'>;
