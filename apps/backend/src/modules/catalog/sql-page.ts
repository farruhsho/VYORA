import { Prisma } from '@prisma/client';
import { decodeCursor, encodeCursor } from '../../kernel/util/pagination';
import type { Tx } from '../../prisma/prisma.service';

/** Rows `id, value`. `value` is what the list is sorted by. Equal values are ordered by id. */
export interface SortedRows {
  rows: Prisma.Sql;
  type: 'number' | 'text';
  descending: boolean;
}

/** A cursor carries milliseconds, so a date is compared as a number of them. A missing date counts as the oldest. */
export const millis = (column: Prisma.Sql): Prisma.Sql =>
  Prisma.sql`coalesce(extract(epoch FROM ${column}) * 1000, 0)::float8`;
/** Sorts every alphabet the way people expect, without a difference between capital and small letters. */
export const alphabetical = (text: Prisma.Sql): Prisma.Sql => Prisma.sql`lower(${text}) COLLATE "und-x-icu"`;

export function sortedPage(
  db: Tx,
  { rows, type, descending }: SortedRows,
  cursor: string | null | undefined,
  limit: number,
): Prisma.PrismaPromise<{ id: string; value: string | number }[]> {
  const position = decodeCursor(cursor ?? undefined);
  const comparison = descending ? Prisma.sql`<` : Prisma.sql`>`;
  const value =
    type === 'number'
      ? Prisma.sql`${Number(position?.[0])}::float8`
      : Prisma.sql`${String(position?.[0])}::text`;
  const after = position
    ? Prisma.sql`WHERE (value, id) ${comparison} (${value}, ${position[1]}::uuid)`
    : Prisma.empty;
  const direction = descending ? Prisma.sql`DESC` : Prisma.sql`ASC`;
  return db.$queryRaw`
    SELECT id, value FROM (${rows}) sorted ${after}
    ORDER BY value ${direction}, id ${direction} LIMIT ${limit + 1}`;
}

/** Cuts the extra row, which only says that there is a next page. */
export function cutPage(
  rows: readonly { id: string; value: string | number }[],
  limit: number,
): { ids: string[]; nextCursor: string | null } {
  const visible = rows.slice(0, limit);
  const last = visible.at(-1);
  return {
    ids: visible.map(({ id }) => id),
    nextCursor: rows.length > limit && last ? encodeCursor([last.value, last.id]) : null,
  };
}

/** Rows in the order of the ids. */
export function inOrder<T extends { id: string }>(ids: readonly string[], rows: readonly T[]): T[] {
  const byId = new Map(rows.map((row) => [row.id, row]));
  return ids.flatMap((id) => byId.get(id) ?? []);
}
