import { createHash } from 'node:crypto';
import { compare } from './signals';

/** A candidate with its final score. Higher episodes of a series come after lower ones. */
export interface RankedItem {
  readonly seriesId: string;
  readonly genreId: string | null;
  /** Position in the series. */
  readonly sequence: number;
  readonly score: number;
  /** For exploration (BR-907). */
  readonly quality: number;
  readonly isContinuation: boolean;
  readonly isLocked: boolean;
  /** Outside the favourite genres of the person, or published in the last 72 hours. */
  readonly isNovel: boolean;
}
export interface PlacedItem<T extends RankedItem> {
  readonly item: T;
  /** 1 for the first item of the feed session. */
  readonly position: number;
  readonly isExploration: boolean;
}

/** What the next page must know about the pages before it. */
export interface FeedTail {
  /** Number of items already shown in this session. */
  readonly shown: number;
  /** The last items, oldest first. At most four count. */
  readonly recent: readonly { readonly seriesId: string; readonly genreId: string | null }[];
  /** Position of the last locked card, 0 = none. */
  readonly lastLocked: number;
}
export const FIRST_PAGE: FeedTail = { shown: 0, recent: [], lastLocked: 0 };

const WINDOW = 5;
const MAX_PER_SERIES = 2;
const MAX_PER_GENRE = 3;
const LOCKED_DISTANCE = 10;
const EXPLORATION_POOL = 50;

/** Best first. Ties: series id, then the earlier episode (BR-911). */
export const byScore = (a: RankedItem, b: RankedItem): number =>
  b.score - a.score || compare(a.seriesId, b.seriesId) || a.sequence - b.sequence;

/**
 * Puts one page together (BR-905 to BR-907, BR-912): the best continuation opens a session, every n-th item is an
 * exploration, at most one of ten consecutive items is locked, and the rest is the greedy diversity re-rank. A feed that
 * is a plain ranking, such as "Trending", is not varied and has no exploration (`explorationEvery` Infinity).
 */
export function arrange<T extends RankedItem>(
  candidates: readonly T[],
  options: { tail: FeedTail; limit: number; explorationEvery: number; seed: string; isVaried: boolean },
): { items: PlacedItem<T>[]; hasMore: boolean } {
  const { tail, limit, explorationEvery, seed, isVaried } = options;
  const left = [...candidates].sort(byScore);
  const recent = [...tail.recent];
  const placed: PlacedItem<T>[] = [];
  let { lastLocked } = tail;

  const mayLock = (position: number) => lastLocked === 0 || position - lastLocked >= LOCKED_DISTANCE;
  while (placed.length < limit) {
    const position = tail.shown + placed.length + 1;
    const open = left.filter((item) => !item.isLocked || mayLock(position));
    if (open.length === 0) break;
    const continuation = position === 1 ? open.find((item) => item.isContinuation) : undefined;
    const explored =
      position % explorationEvery === Math.floor(explorationEvery / 2)
        ? explore(open, recent, `${seed}:${position}`)
        : undefined;
    const item = continuation ?? explored ?? (isVaried ? pick(open, recent) : open[0]!);
    placed.push({ item, position, isExploration: explored !== undefined && item === explored });
    left.splice(left.indexOf(item), 1);
    recent.push(item);
    if (item.isLocked) lastLocked = position;
  }
  // Locked cards that found no place do not count: a page with nothing but them would never end.
  return { items: placed, hasMore: left.some((item) => !item.isLocked) };
}

/** The highest item that keeps the feed varied. Without one the genre rule is dropped first, then the series rule. */
function pick<T extends RankedItem>(open: readonly T[], recent: FeedTail['recent']): T {
  return (
    open.find((item) => seriesFits(item, recent) && genreFits(item, recent)) ??
    open.find((item) => seriesFits(item, recent)) ??
    open.find((item) => item.seriesId !== recent.at(-1)?.seriesId) ??
    open[0]!
  );
}

function explore<T extends RankedItem>(
  open: readonly T[],
  recent: FeedTail['recent'],
  seed: string,
): T | undefined {
  const pool = open
    .filter((item) => item.isNovel && !item.isLocked && seriesFits(item, recent) && genreFits(item, recent))
    .sort((a, b) => b.quality - a.quality || byScore(a, b))
    .slice(0, EXPLORATION_POOL);
  return pool[Math.floor(unitOf(seed) * pool.length)];
}

const lastOf = (recent: FeedTail['recent']) => recent.slice(-(WINDOW - 1));

const seriesFits = (item: RankedItem, recent: FeedTail['recent']): boolean =>
  recent.at(-1)?.seriesId !== item.seriesId &&
  lastOf(recent).filter(({ seriesId }) => seriesId === item.seriesId).length < MAX_PER_SERIES;

const genreFits = (item: RankedItem, recent: FeedTail['recent']): boolean =>
  item.genreId === null ||
  lastOf(recent).filter(({ genreId }) => genreId === item.genreId).length < MAX_PER_GENRE;

/** A number in [0, 1) that depends on the text only. */
export const unitOf = (text: string): number =>
  createHash('sha256').update(text).digest().readUIntBE(0, 6) / 2 ** 48;
