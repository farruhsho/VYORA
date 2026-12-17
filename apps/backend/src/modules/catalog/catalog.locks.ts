import type { Episode, Series } from '@prisma/client';
import type { Tx } from '../../prisma/prisma.service';

export type LockedEpisode = Episode & { series: Series };

/** Null when there is no such series or it is deleted. */
export async function lockSeries(tx: Tx, seriesId: string): Promise<Series | null> {
  await tx.$queryRaw`SELECT id FROM series WHERE id = ${seriesId}::uuid FOR NO KEY UPDATE`;
  return tx.series.findFirst({ where: { id: seriesId, deletedAt: null } });
}

/**
 * The series is always locked before its episodes: numbering and publication change both, and two of them in a
 * different order would wait for each other.
 */
export async function lockEpisode(tx: Tx, episodeId: string): Promise<LockedEpisode | null> {
  const found = await tx.episode.findUnique({ where: { id: episodeId }, select: { seriesId: true } });
  if (!found) return null;
  await tx.$queryRaw`SELECT id FROM series WHERE id = ${found.seriesId}::uuid FOR NO KEY UPDATE`;
  await tx.$queryRaw`SELECT id FROM episodes WHERE id = ${episodeId}::uuid FOR NO KEY UPDATE`;
  return tx.episode.findFirst({ where: { id: episodeId, deletedAt: null }, include: { series: true } });
}
