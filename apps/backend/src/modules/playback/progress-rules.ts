import { PROGRESS_BATCH_LIMITS, type ProgressBatchResult, type ProgressEvent } from '@platform/contracts';
import { DAY, MINUTE, SECOND } from '../../kernel/util/time';

export type RejectReason = ProgressBatchResult['rejected'][number]['reason'];

const MAX_AGE_MS = PROGRESS_BATCH_LIMITS.maxAgeDays * DAY;
/** BR-762 */
const MAX_LIVE_DELAY_MS = 5 * MINUTE;
/** BR-760 */
const COMPLETED_AT = 0.9;
/** BR-462: nobody watches faster than this. */
const MAX_SPEED = 2;
/** Two reports can arrive closer together than they were made. */
const SPEED_TOLERANCE_MS = 5 * SECOND;

export interface EpisodeLength {
  durationMs: number | null;
  creditsStartMs: number | null;
}

/** Null: the report counts. */
export function refusalOf(
  { positionMs, clientTs }: ProgressEvent,
  episode: EpisodeLength | undefined,
  now: Date,
): RejectReason | null {
  if (now.getTime() - Date.parse(clientTs) > MAX_AGE_MS) return 'TOO_OLD';
  if (!episode || episode.durationMs === null) return 'EPISODE_NOT_FOUND';
  return positionMs > episode.durationMs ? 'INVALID_POSITION' : null;
}

export const isCompletedAt = (positionMs: number, { durationMs, creditsStartMs }: EpisodeLength): boolean =>
  (durationMs !== null && positionMs >= COMPLETED_AT * durationMs) ||
  (creditsStartMs !== null && positionMs >= creditsStartMs);

/** When a player opens an episode: where the person stopped, or the start after the episode was seen to the end. */
export const startPosition = (progress: { positionMs: number } | null, length: EpisodeLength): number =>
  progress && !isCompletedAt(progress.positionMs, length) ? progress.positionMs : 0;

interface SessionTimes {
  createdAt: Date;
  leaseExpiresAt: Date;
  endedAt: Date | null;
}

/**
 * The moment of a report as it counts between devices (BR-762). The clock of a phone can be wrong, so nothing is later than
 * now, and a report of a player that is running is five minutes old at most. A report from the offline queue keeps its own
 * time (BR-763), but is never older than its session.
 */
export function momentOf(clientTs: string, session: SessionTimes | null, now: Date): Date {
  const told = Date.parse(clientTs);
  const isRunning = session !== null && session.endedAt === null && session.leaseExpiresAt > now;
  const earliest =
    session === null
      ? -Infinity
      : isRunning
        ? now.getTime() - MAX_LIVE_DELAY_MS
        : session.createdAt.getTime();
  return new Date(Math.min(now.getTime(), Math.max(told, earliest)));
}

/** A phone clock that is off by less than this keeps the order of its own reports in the history of its session. */
export const CLOCK_TOLERANCE_MS = MAX_LIVE_DELAY_MS;

/**
 * The moment of a report in the history of its session: the clock of the phone, so that a batch that comes again can be
 * recognised by it (BR-760). Unlike `momentOf` it may be a little ahead of the server. A clock that is further off is held
 * at the limit, and then a repeated batch cannot be told from a new one.
 */
export function sessionMomentOf(
  clientTs: string,
  { createdAt }: Pick<SessionTimes, 'createdAt'>,
  now: Date,
): Date {
  const earliest = createdAt.getTime() - CLOCK_TOLERANCE_MS;
  return new Date(Math.min(now.getTime() + CLOCK_TOLERANCE_MS, Math.max(Date.parse(clientTs), earliest)));
}

/** A report that is not later than the last one that the history of its session holds was sent before. */
export function isRepeated(
  clientTs: string,
  { createdAt }: Pick<SessionTimes, 'createdAt'>,
  endedAt: Date | null,
): boolean {
  const told = Date.parse(clientTs);
  // A moment at the lower limit may stand for any earlier one, so it proves nothing.
  return endedAt !== null && told > createdAt.getTime() - CLOCK_TOLERANCE_MS && told <= endedAt.getTime();
}

/**
 * Time of a session that counts (BR-462): what the player says, but not more than has passed on the server since its last
 * report. Much more than that is not a person watching.
 */
export function watchedTime(
  toldMs: number,
  passedMs: number,
  isClockPlausible: boolean,
): { watchedMs: number; isImpossible: boolean } {
  return {
    watchedMs: Math.min(toldMs, Math.max(0, passedMs)),
    // A report that was sent twice with a wrong clock looks the same, so only a plausible clock proves anything.
    isImpossible: isClockPlausible && toldMs > MAX_SPEED * passedMs + SPEED_TOLERANCE_MS,
  };
}

export interface ValidViewRule {
  minSeconds: number;
  minPercent: number;
  dedupeMinutes: number;
}

/** BR-765 without the window, which needs the other sessions of the person. */
export const isLongEnough = (
  watchedMs: number,
  durationMs: number,
  { minSeconds, minPercent }: ValidViewRule,
): boolean => watchedMs >= minSeconds * SECOND || watchedMs >= (minPercent / 100) * durationMs;
