import { AppError } from '../../common/errors/app-error';
import type { Tx } from '../../prisma/prisma.service';

/**
 * Optimistic lock of the edit forms of series and episodes (W1-2 acceptance 5, K-011, migration 0007). Every save raises
 * `version` under the row lock that the save holds already, and a save that names the version it started from
 * (`expectedVersion`) is refused with VERSION_CONFLICT when another one came first.
 */
export type VersionedTable = 'series' | 'episodes';

export async function readVersion(db: Tx, table: VersionedTable, id: string): Promise<number> {
  const select = { version: true } as const;
  const row =
    table === 'series'
      ? await db.series.findUniqueOrThrow({ where: { id }, select })
      : await db.episode.findUniqueOrThrow({ where: { id }, select });
  return row.version;
}

/**
 * Call with the row locked, before the change is written. Returns the new version. `expected` undefined: a caller
 * without a form, which never conflicts.
 */
export async function claimVersion(
  tx: Tx,
  table: VersionedTable,
  id: string,
  expected: number | undefined,
): Promise<number> {
  const current = await readVersion(tx, table, id);
  if (expected !== undefined && expected !== current)
    throw new AppError('VERSION_CONFLICT', { currentVersion: current });
  // Raw, so the version alone does not touch `updated_at`: the save that follows does when it changes something.
  if (table === 'series')
    await tx.$executeRaw`UPDATE series SET version = version + 1 WHERE id = ${id}::uuid`;
  else await tx.$executeRaw`UPDATE episodes SET version = version + 1 WHERE id = ${id}::uuid`;
  return current + 1;
}
