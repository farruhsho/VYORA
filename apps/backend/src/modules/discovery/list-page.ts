import type { Page } from '@platform/contracts';
import { decodeCursor, toPage } from '../../kernel/util/pagination';

export interface ListPosition {
  cursor?: string | undefined;
  limit: number;
  /** For links that a search engine can follow. A cursor wins. */
  page?: number | undefined;
}

/**
 * One page of a list that is already in memory. The cursor names the last item and its place: when the order has moved,
 * the list goes on behind the same item, and when the item is gone, at the same place.
 */
export function listPage<T, R>(
  all: readonly T[],
  { cursor, limit, page = 1 }: ListPosition,
  idOf: (item: T) => string,
  map: (item: T, index: number) => R,
): Page<R> & { totalCount: number } {
  const last = decodeCursor(cursor);
  const found = last ? all.findIndex((item) => idOf(item) === last[1]) : -1;
  const start = last ? (found >= 0 ? found + 1 : Number(last[0])) : (page - 1) * limit;
  const rows = all.slice(start, start + limit + 1).map((item, offset) => ({ item, index: start + offset }));
  return {
    ...toPage(
      rows,
      limit,
      ({ item, index }) => [index, idOf(item)],
      ({ item, index }) => map(item, index),
    ),
    totalCount: all.length,
  };
}
