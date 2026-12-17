import { FeedModeSchema, type FeedMode } from '@platform/contracts';
import { createHash } from 'node:crypto';
import { AppError } from '../../../common/errors/app-error';

/**
 * Position in a feed session. The server keeps no session: the cursor carries everything already shown, so a page never
 * repeats an item, also after a restart, on another process or when the ranking has moved.
 */
export interface FeedCursor {
  readonly mode: FeedMode;
  readonly feedSessionId: string;
  readonly shown: number;
  readonly lastLocked: number;
  /** Marks of the last series, oldest first. */
  readonly recentSeries: readonly string[];
  readonly episodes: ShownEpisodes;
}

const MODES = FeedModeSchema.options;
const MARK_LENGTH = 4;
const RECENT = 4;
/** 432 characters of base64url, so the whole cursor stays below the 512 of the contract. */
const FILTER_BYTES = 324;
const FILTER_BITS = FILTER_BYTES * 8;
const HASHES = 4;
const FILTER_CHARACTERS = (FILTER_BYTES / 3) * 4;
const FORMAT = new RegExp(
  `^([0-2])\\.([0-9a-f]{32})\\.([0-9a-z]{1,6})\\.([0-9a-z]{1,6})\\.([\\w-]{0,${RECENT * MARK_LENGTH}})\\.([\\w-]{${FILTER_CHARACTERS}})$`,
);

/** 24 bits of the id. A collision hides one other item of one session, which nobody notices. */
export const markOf = (id: string): string =>
  createHash('sha256').update(id).digest('base64url').slice(0, MARK_LENGTH);

/**
 * The episodes a session has shown, as a Bloom filter of a fixed size: it forgets none, however long somebody scrolls. A
 * false hit leaves out an episode that was not shown yet: one in 2,000 after 100 episodes, one in 50 after 300, one in
 * 3 after 1,000. A session of some thousand episodes ends because everything seems shown. The session id is part of
 * every hash, so each session leaves out other episodes.
 */
export class ShownEpisodes {
  private constructor(
    private readonly salt: string,
    private readonly bits: Uint8Array,
  ) {}

  static none(feedSessionId: string): ShownEpisodes {
    return new ShownEpisodes(feedSessionId, new Uint8Array(FILTER_BYTES));
  }

  static decode(feedSessionId: string, text: string): ShownEpisodes {
    return new ShownEpisodes(feedSessionId, new Uint8Array(Buffer.from(text, 'base64url')));
  }

  has(episodeId: string): boolean {
    return this.positions(episodeId).every((bit) => ((this.bits[bit >> 3] ?? 0) & (1 << (bit & 7))) !== 0);
  }

  /** A new filter, this one is not changed. */
  with(episodeIds: readonly string[]): ShownEpisodes {
    const bits = new Uint8Array(this.bits);
    for (const id of episodeIds) {
      for (const bit of this.positions(id)) bits[bit >> 3] = (bits[bit >> 3] ?? 0) | (1 << (bit & 7));
    }
    return new ShownEpisodes(this.salt, bits);
  }

  encode(): string {
    return Buffer.from(this.bits).toString('base64url');
  }

  private positions(episodeId: string): number[] {
    const digest = createHash('sha256').update(`${this.salt}:${episodeId}`).digest();
    return Array.from({ length: HASHES }, (_, index) => digest.readUInt32BE(index * 4) % FILTER_BITS);
  }
}

export const encodeFeedCursor = (cursor: FeedCursor): string =>
  [
    MODES.indexOf(cursor.mode),
    cursor.feedSessionId.replaceAll('-', ''),
    cursor.shown.toString(36),
    cursor.lastLocked.toString(36),
    cursor.recentSeries.slice(-RECENT).join(''),
    cursor.episodes.encode(),
  ].join('.');

export function decodeFeedCursor(value: string, mode: FeedMode): FeedCursor {
  const match = FORMAT.exec(value);
  if (!match || MODES[Number(match[1])] !== mode) {
    throw new AppError('VALIDATION_FAILED', [
      { path: 'query.cursor', code: 'custom', message: 'The cursor is not valid for this feed' },
    ]);
  }
  const [, , id = '', shown = '0', lastLocked = '0', recent = '', episodes = ''] = match;
  const feedSessionId = id.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
  return {
    mode,
    feedSessionId,
    shown: parseInt(shown, 36),
    lastLocked: parseInt(lastLocked, 36),
    recentSeries: recent.match(new RegExp(`.{${MARK_LENGTH}}`, 'g')) ?? [],
    episodes: ShownEpisodes.decode(feedSessionId, episodes),
  };
}
