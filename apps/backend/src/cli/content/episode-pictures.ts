import type { INestApplicationContext } from '@nestjs/common';
import { EpisodePictures, type PictureGap } from '../../modules/media/render/episode-pictures.service';
import { PrismaService } from '../../prisma/prisma.service';

export interface PicturesRequest {
  /** Address of one title. Left out: every title. */
  series?: string | undefined;
  /** Only says which episodes have no picture. */
  isDryRun: boolean;
  signal: AbortSignal;
  log: (line: string) => void;
}
export interface PicturesResult {
  /** Episodes that had no picture when the command started. */
  missing: number;
  made: number;
  /** The opening is dark or empty. A person chooses a picture for these in the panel. */
  withoutGoodFrame: string[];
  failed: string[];
}

/**
 * Gives every episode that has a finished video and no picture a frame of that video, the same way the media worker
 * does it for new episodes. A picture that a person chose is never touched, and a second run finds nothing to do.
 */
export async function fillPictures(
  app: INestApplicationContext,
  { series, isDryRun, signal, log }: PicturesRequest,
): Promise<PicturesResult> {
  const prisma = app.get(PrismaService, { strict: false });
  if (series !== undefined && (await prisma.series.count({ where: { slug: series, deletedAt: null } })) === 0)
    throw new Error(`There is no title with the address ${series}`);
  const pictures = app.get(EpisodePictures, { strict: false });
  const gaps = await pictures.gaps(series);
  const result: PicturesResult = { missing: gaps.length, made: 0, withoutGoodFrame: [], failed: [] };
  for (const gap of gaps) {
    const name = nameOf(gap);
    if (isDryRun) {
      log(`${name}: no picture`);
      continue;
    }
    signal.throwIfAborted();
    try {
      const outcome = await pictures.fill(gap.videoAssetId, signal);
      if (outcome === 'SET') result.made += 1;
      if (outcome === 'NO_GOOD_FRAME') result.withoutGoodFrame.push(name);
      log(`${name}: ${SAID[outcome]}`);
    } catch (error) {
      if (signal.aborted) throw error;
      // One damaged file must not keep the others without a picture.
      result.failed.push(name);
      log(`${name}: failed, ${error instanceof Error ? error.message.split('\n')[0] : String(error)}`);
    }
  }
  return result;
}

const SAID = {
  SET: 'picture made',
  KEPT: 'has a picture by now',
  NO_GOOD_FRAME: 'no good frame, choose a picture in the panel',
} as const;

const nameOf = ({ seriesSlug, episodeNumber }: PictureGap): string =>
  `${seriesSlug}, episode ${episodeNumber}`;

export function picturesReport({ missing, made, withoutGoodFrame, failed }: PicturesResult): string {
  if (missing === 0) return 'Every episode with a video has a picture';
  return [
    `${missing} episodes without a picture, ${made} made`,
    ...(withoutGoodFrame.length > 0 ? [`No good frame: ${withoutGoodFrame.join('; ')}`] : []),
    ...(failed.length > 0 ? [`Failed: ${failed.join('; ')}`] : []),
  ].join('\n');
}
