import { AppError } from '../../common/errors/app-error';
import type { Tx } from '../../prisma/prisma.service';

/**
 * Optimistic lock of the edit forms of series and episodes (W1-2 acceptance 5, K-011). The save of the edit form (the
 * PATCH of the series or the episode) raises `version` under the row lock that the save holds already, and is refused
 * with VERSION_CONFLICT (409, `currentVersion`) when it names a version that another save of the form replaced.
 *
 * Only the form raises the version. Saves with their own screens and their own fields, such as a translation, the
 * access rules, publication or a licence, leave it alone: they cannot overwrite what the form holds, and raising the
 * version there would refuse a form whose owner just saved a translation next to it. Every caller, the content importer
 * included, goes through the route schema and so names the version it read.
 */
export type VersionedTable = 'series' | 'episodes';

/** Call with the row locked, before the change is written. Returns the new version. */
export async function claimVersion(
  tx: Tx,
  table: VersionedTable,
  id: string,
  expected: number,
): Promise<number> {
  const where = { id };
  const select = { version: true } as const;
  const { version: current } =
    table === 'series'
      ? await tx.series.findUniqueOrThrow({ where, select })
      : await tx.episode.findUniqueOrThrow({ where, select });
  if (expected !== current)
    throw new AppError('VERSION_CONFLICT', { currentVersion: current });
  const data = { version: { increment: 1 } };
  if (table === 'series') await tx.series.update({ where, data, select });
  else await tx.episode.update({ where, data, select });
  return current + 1;
}
