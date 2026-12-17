import type { Page } from '@platform/contracts';
import { AppError } from '../../common/errors/app-error';

/** Sort value and id of the last row: the position of a keyset query. */
export type CursorValue = readonly [sortValue: string | number | null, id: string];

/** Opaque cursor: base64url of JSON `[sortValue, id]` (ARCHITECTURE section 7). */
export const encodeCursor = (value: CursorValue): string =>
  Buffer.from(JSON.stringify(value)).toString('base64url');

export function decodeCursor(cursor: string | undefined): CursorValue | null {
  if (cursor === undefined) return null;
  try {
    const value: unknown = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (
      Array.isArray(value) &&
      value.length === 2 &&
      (value[0] === null || typeof value[0] === 'string' || typeof value[0] === 'number') &&
      typeof value[1] === 'string' &&
      /^[0-9a-f-]{36}$/i.test(value[1])
    ) {
      return [value[0], value[1]];
    }
  } catch {
    // Falls through: a damaged cursor and a wrong shape get the same answer.
  }
  throw new AppError('VALIDATION_FAILED', [
    { path: 'query.cursor', code: 'custom', message: 'The cursor is not valid' },
  ]);
}

/** Cursor of a date-sorted list. */
export function decodeDateCursor(cursor: string | undefined): { at: Date; id: string } | null {
  const value = decodeCursor(cursor);
  if (!value) return null;
  const at = new Date(String(value[0]));
  if (Number.isNaN(at.getTime())) {
    throw new AppError('VALIDATION_FAILED', [
      { path: 'query.cursor', code: 'custom', message: 'The cursor is not valid' },
    ]);
  }
  return { at, id: value[1] };
}

/** Keyset filter for `(column, id)` in a Prisma `where`. Merge it with `AND`. */
export function keysetWhere(
  column: string,
  cursor: { at: Date; id: string } | null,
  direction: 'asc' | 'desc',
): Record<string, unknown> {
  if (!cursor) return {};
  const op = direction === 'asc' ? 'gt' : 'lt';
  return { OR: [{ [column]: { [op]: cursor.at } }, { [column]: cursor.at, id: { [op]: cursor.id } }] };
}

/** Builds a page from `limit + 1` rows: the extra row only says that there is a next page. */
export function toPage<R, T>(
  rows: readonly R[],
  limit: number,
  cursorOf: (row: R) => CursorValue,
  map: (row: R) => T,
): Page<T> {
  const visible = rows.slice(0, limit);
  const last = visible.at(-1);
  return {
    items: visible.map(map),
    nextCursor: rows.length > limit && last !== undefined ? encodeCursor(cursorOf(last)) : null,
  };
}
