import { AppError } from '../../common/errors/app-error';
import type { Tx } from '../../prisma/prisma.service';

/**
 * Optimistic lock of the edit forms of series and episodes (W1-2 acceptance 5, K-011). Every save raises `version`
 * under the row lock that the save holds already, and a save that names the version it started from is refused with
 * VERSION_CONFLICT when another one came first.
 *
 * Seam until the change request of K-011 is applied: the column `version` (migration) and the request field
 * `expectedVersion` (contract) do not exist yet. Without the column the reads below answer null and the last save wins,
 * as before; with it, versions work without another change here.
 */
export type VersionedTable = 'series' | 'episodes';

/** A request of the edit form, with the version its editor read. Becomes the contract type with the K-011 change. */
export type EditRequest<T> = T & { readonly expectedVersion?: number };

/** Null while the column does not exist. */
export async function readVersion(db: Tx, table: VersionedTable, id: string): Promise<number | null> {
  // `to_jsonb` of the whole row reads a column that may not exist without failing.
  const rows =
    table === 'series'
      ? await db.$queryRaw<{ version: number | null }[]>`
          SELECT (to_jsonb(s) ->> 'version')::int AS version FROM series s WHERE s.id = ${id}::uuid`
      : await db.$queryRaw<{ version: number | null }[]>`
          SELECT (to_jsonb(e) ->> 'version')::int AS version FROM episodes e WHERE e.id = ${id}::uuid`;
  return rows[0]?.version ?? null;
}

/**
 * Call with the row locked, before the change is written. Returns the new version, or null without the column.
 * `expected` undefined: a caller without a form, which never conflicts.
 */
export async function claimVersion(
  tx: Tx,
  table: VersionedTable,
  id: string,
  expected: number | undefined,
): Promise<number | null> {
  const current = await readVersion(tx, table, id);
  if (current === null) return null;
  if (expected !== undefined && expected !== current)
    throw new AppError('VERSION_CONFLICT', { currentVersion: current });
  if (table === 'series')
    await tx.$executeRaw`UPDATE series SET version = version + 1 WHERE id = ${id}::uuid`;
  else await tx.$executeRaw`UPDATE episodes SET version = version + 1 WHERE id = ${id}::uuid`;
  return current + 1;
}

/** The detail of the form with its version, once the column exists. The contract drops the field until it names it. */
export function withVersion<T extends object>(detail: T, version: number | null): T {
  return version === null ? detail : { ...detail, version };
}
