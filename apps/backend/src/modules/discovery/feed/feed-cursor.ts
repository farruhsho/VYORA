import { FeedModeSchema, type FeedMode } from '@platform/contracts';
import { createHash } from 'node:crypto';
import { AppError } from '../../../common/errors/app-error';

/**
 * Position in a feed session. The server keeps no session: the cursor carries marks of everything already shown, so a
 * page never repeats an item, also after a restart, on another process or when the ranking has moved.
 */
export interface FeedCursor {
  readonly mode: FeedMode;
  readonly feedSessionId: string;
  readonly shown: number;
  readonly lastLocked: number;
  /** Marks of the last series, oldest first. */
  readonly recentSeries: readonly string[];
  /** Marks of the episodes already shown. */
  readonly episodes: readonly string[];
}

const MODES = FeedModeSchema.options;
const MARK_LENGTH = 4;
const RECENT = 4;
/** The contract allows 512 characters. Beyond this the oldest marks are dropped. */
const MAX_MARKS = 112;
const FORMAT = /^([0-2])\.([0-9a-f]{32})\.([0-9a-z]{1,6})\.([0-9a-z]{1,6})\.([\w-]*)\.([\w-]*)$/;

/** 24 bits of the id. A collision hides one other item of one session, which nobody notices. */
export const markOf = (id: string): string =>
  createHash('sha256').update(id).digest('base64url').slice(0, MARK_LENGTH);

export const encodeFeedCursor = (cursor: FeedCursor): string =>
  [
    MODES.indexOf(cursor.mode),
    cursor.feedSessionId.replaceAll('-', ''),
    cursor.shown.toString(36),
    cursor.lastLocked.toString(36),
    cursor.recentSeries.slice(-RECENT).join(''),
    cursor.episodes.slice(-MAX_MARKS).join(''),
  ].join('.');

export function decodeFeedCursor(value: string, mode: FeedMode): FeedCursor {
  const match = FORMAT.exec(value);
  const marks = (text: string) => text.match(/.{4}/g) ?? [];
  if (!match || MODES[Number(match[1])] !== mode) {
    throw new AppError('VALIDATION_FAILED', [
      { path: 'query.cursor', code: 'custom', message: 'The cursor is not valid for this feed' },
    ]);
  }
  const [, , id = '', shown = '0', lastLocked = '0', recent = '', episodes = ''] = match;
  return {
    mode,
    feedSessionId: id.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5'),
    shown: parseInt(shown, 36),
    lastLocked: parseInt(lastLocked, 36),
    recentSeries: marks(recent),
    episodes: marks(episodes),
  };
}
