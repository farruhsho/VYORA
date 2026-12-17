import { AppError } from '../../common/errors/app-error';
import type { Tx } from '../../prisma/prisma.service';

/**
 * Numbers the episodes of a locked series from 1 by season and episode (BR-100). The position of an episode decides
 * whether it is free, so it never changes after the first publication.
 */
export async function renumber(tx: Tx, seriesId: string): Promise<void> {
  const episodes = await tx.episode.findMany({
    where: { seriesId, kind: 'EPISODE', deletedAt: null },
    select: { id: true, sequenceIndex: true, firstPublishedAt: true },
    orderBy: [{ seasonNumber: 'asc' }, { episodeNumber: 'asc' }],
  });
  const moved = episodes
    .map((episode, index) => ({ ...episode, position: index + 1 }))
    .filter(({ sequenceIndex, position }) => sequenceIndex !== position);
  if (moved.some(({ firstPublishedAt }) => firstPublishedAt !== null)) throw new AppError('SEQUENCE_LOCKED');
  // Every position is unique at every moment, so all of them are freed before they are given again.
  await tx.episode.updateMany({
    where: { id: { in: moved.filter(({ sequenceIndex }) => sequenceIndex !== null).map(({ id }) => id) } },
    data: { sequenceIndex: null },
  });
  for (const { id, position } of moved)
    await tx.episode.update({ where: { id }, data: { sequenceIndex: position } });
}
