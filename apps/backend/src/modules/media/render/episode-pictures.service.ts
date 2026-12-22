import { Injectable, Logger } from '@nestjs/common';
import type { MediaAsset, Prisma, VideoAsset } from '@prisma/client';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { setImmediate as breathe } from 'node:timers/promises';
import { PrismaService, type Tx } from '../../../prisma/prisma.service';
import { PortsService } from '../../../kernel/ports/ports';
import { StorageService } from '../../../kernel/storage/storage.service';
import {
  FRAME_TIMEOUT_MS,
  PROBE,
  PROBE_BYTES,
  chooseFrame,
  measureFrame,
  windowOf,
  type FrameMeasure,
} from '../ffmpeg/frame-choice';
import { MediaTools, localInput } from '../ffmpeg/media-tools';
import { MediaAssetsService, type StoredPicture } from '../media-assets.service';
import { EPISODE_DIRECTORY, type EpisodeDirectoryPort } from '../media.types';
import { inWorkDirectory } from '../work-directory';
import { fetchSource } from './source-file';

/** Widest picture that a screen asks for. */
const MAX_WIDTH = 1080;

type Cut = VideoAsset & { source: MediaAsset };

/** A cut whose episode shows no picture to viewers, or one from footage that was replaced. */
export interface PictureGap {
  episodeId: string;
  videoAssetId: string;
  seriesSlug: string;
  episodeNumber: number;
}
/** KEPT: the episode has a picture already. NO_GOOD_FRAME: the opening is dark or empty, so the tile keeps its number. */
export type PictureOutcome = 'SET' | 'KEPT' | 'NO_GOOD_FRAME';

/**
 * The picture of an episode that nobody gave one: a frame of its own video, chosen by `frame-choice.ts`. It is a file
 * of the cut like the pictures of the timeline, so `episode_assets.video_asset_id` names the cut. A picture that a
 * person chose names none, and nothing here ever replaces it.
 */
@Injectable()
export class EpisodePictures {
  private readonly logger = new Logger(EpisodePictures.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly tools: MediaTools,
    private readonly ports: PortsService,
    private readonly assets: MediaAssetsService,
  ) {}

  /** Takes and sets the picture of one cut. Safe to repeat, and to run next to the media worker. */
  async fill(videoAssetId: string, signal: AbortSignal): Promise<PictureOutcome> {
    const video = await this.prisma.videoAsset.findUniqueOrThrow({
      where: { id: videoAssetId },
      include: { source: true },
    });
    if (!(await this.isMissing(this.prisma, video))) return 'KEPT';
    return inWorkDirectory(async (directory) => {
      const file = await fetchSource(this.storage, video.source, directory, signal);
      const picture = await this.take(video, file, directory, signal);
      if (!picture) {
        // No picture is better than one of footage that viewers no longer get.
        await this.prisma.inTransaction((tx) => this.follow(tx, video));
        return 'NO_GOOD_FRAME';
      }
      return (await this.prisma.inTransaction((tx) => this.set(tx, video, picture))) ? 'SET' : 'KEPT';
    });
  }

  /**
   * Stores a frame of `file`, the master of this cut. Nobody sees it before `set`. Null when the episode has a picture,
   * or when no frame is good enough.
   */
  async take(
    video: Cut,
    file: string,
    directory: string,
    signal: AbortSignal,
  ): Promise<StoredPicture | null> {
    if (!video.durationMs || !(await this.isMissing(this.prisma, video))) return null;
    const { startMs, endMs, rate } = windowOf(video.durationMs);
    const options = { signal, timeoutMs: FRAME_TIMEOUT_MS };
    const input = [
      ...['-v', 'error', '-ss', (startMs / 1000).toFixed(3), '-t', ((endMs - startMs) / 1000).toFixed(3)],
      ...[...localInput(file), '-map', '0:v:0', '-an'],
    ];
    // Both runs count the same frames, so the one that was measured is the one that is stored.
    const frames = `fps=${rate}:start_time=0`;
    const { stdout } = await this.tools.ffmpeg(
      [
        ...input,
        '-vf',
        `${frames},scale=${PROBE.width}:${PROBE.height}:flags=area:out_range=tv,format=yuv420p`,
        ...['-f', 'rawvideo', '-'],
      ],
      options,
    );
    const chosen = chooseFrame(await measureAll(stdout));
    if (chosen === null) {
      this.logger.log({ episodeId: video.episodeId }, 'No frame of the opening is good enough for a picture');
      return null;
    }
    const work = path.join(directory, 'picture');
    await mkdir(work);
    const frame = path.join(work, 'frame.jpg');
    await this.tools.ffmpeg(
      [
        ...input,
        ...['-vf', `${frames},select='eq(n,${chosen})',${PICTURE}`],
        ...['-frames:v', '1', '-map_metadata', '-1', '-c:v', 'mjpeg', '-q:v', '2', '-f', 'image2', frame],
      ],
      options,
    );
    return this.assets.storePicture({ file: frame, directory: work, mimeType: 'image/jpeg' }, signal);
  }

  /**
   * Gives the episode its picture. False when somebody chose one in the meantime, or another cut is current: what was
   * stored is deleted then.
   */
  async set(tx: Tx, video: Cut, picture: StoredPicture): Promise<boolean> {
    const { episodeId } = video;
    // Under the lock a person who chooses a picture at this moment is first or second, never overwritten.
    const episode = await this.episodes.find(episodeId, tx);
    if (!episode || !(await this.isMissing(tx, video))) {
      this.prisma.afterCommit(tx, () => this.assets.discardPicture(picture));
      return false;
    }
    const assetId = await this.assets.addDerived(tx, video.source, picture);
    await tx.episodeAsset.create({
      data: { episodeId, assetId, role: 'POSTER', videoAssetId: video.id, isCurrent: true },
    });
    await this.use(tx, episodeId, assetId);
    return true;
  }

  /**
   * This cut is the current one from now on. A picture that was taken from other footage goes at once and does not wait
   * for the next one, which may never come: the new opening can be black. A picture of this footage comes back.
   */
  async follow(tx: Tx, video: VideoAsset): Promise<void> {
    const episode = await this.episodes.find(video.episodeId, tx);
    if (!episode || !(await this.isMissing(tx, video))) return;
    const own = await tx.episodeAsset.findFirst({
      where: {
        episodeId: video.episodeId,
        role: 'POSTER',
        videoAsset: { contentHash: video.contentHash },
        asset: { status: 'READY', deletedAt: null },
      },
      orderBy: { createdAt: 'desc' },
      select: { assetId: true },
    });
    await this.use(tx, video.episodeId, own?.assetId ?? null);
  }

  /** Episodes with a finished video and no picture, title by title. */
  async gaps(seriesSlug?: string): Promise<PictureGap[]> {
    const rows = await this.prisma.episode.findMany({
      where: {
        deletedAt: null,
        status: { not: 'REMOVED' },
        currentVideoAsset: { status: 'READY', source: { status: 'READY', deletedAt: null } },
        series: { deletedAt: null, ...(seriesSlug === undefined ? {} : { slug: seriesSlug }) },
      },
      select: {
        id: true,
        episodeNumber: true,
        currentVideoAsset: true,
        series: { select: { slug: true } },
      },
      orderBy: [{ series: { slug: 'asc' } }, { seasonNumber: 'asc' }, { episodeNumber: 'asc' }],
    });
    const gaps: PictureGap[] = [];
    for (const { id, episodeNumber, currentVideoAsset, series } of rows) {
      if (!(await this.isMissing(this.prisma, currentVideoAsset!))) continue;
      gaps.push({
        episodeId: id,
        videoAssetId: currentVideoAsset!.id,
        seriesSlug: series.slug,
        episodeNumber,
      });
    }
    return gaps;
  }

  /**
   * True when viewers of this cut see no picture, or see a frame of other footage. A picture that a person chose is
   * never missing, unless the file itself was removed.
   */
  private async isMissing(db: Tx | PrismaService, video: VideoAsset): Promise<boolean> {
    const episode = await db.episode.findFirst({
      where: { id: video.episodeId, deletedAt: null, currentVideoAssetId: video.id },
      select: { posterAssetId: true },
    });
    if (!episode) return false;
    if (episode.posterAssetId === null) return true;
    const poster = await db.mediaAsset.findUnique({
      where: { id: episode.posterAssetId },
      select: { deletedAt: true },
    });
    if (!poster || poster.deletedAt !== null) return true;
    const taken = await db.episodeAsset.findFirst({
      where: { episodeId: video.episodeId, assetId: episode.posterAssetId, role: 'POSTER' },
      select: { videoAsset: { select: { contentHash: true } } },
    });
    return Boolean(taken?.videoAsset && taken.videoAsset.contentHash !== video.contentHash);
  }

  private async use(tx: Tx, episodeId: string, assetId: string | null): Promise<void> {
    const taken: Prisma.EpisodeAssetWhereInput = { episodeId, role: 'POSTER', videoAssetId: { not: null } };
    await tx.episodeAsset.updateMany({
      where: { ...taken, ...(assetId === null ? {} : { assetId: { not: assetId } }) },
      data: { isCurrent: false },
    });
    if (assetId !== null)
      await tx.episodeAsset.updateMany({ where: { ...taken, assetId }, data: { isCurrent: true } });
    await this.episodes.setPoster(tx, episodeId, assetId);
  }

  private get episodes(): EpisodeDirectoryPort {
    return this.ports.require<EpisodeDirectoryPort>(EPISODE_DIRECTORY);
  }
}

/** JPEG counts its colours by BT.601. Without the conversion red and green would shift a little against the video. */
const PICTURE = `scale='min(${MAX_WIDTH},iw)':-2:flags=lanczos:out_color_matrix=bt601:out_range=pc,setsar=1,format=yuvj420p`;

async function measureAll(raw: Buffer): Promise<FrameMeasure[]> {
  const frames: FrameMeasure[] = [];
  let before: Buffer | null = null;
  for (let at = 0; at + PROBE_BYTES <= raw.length; at += PROBE_BYTES) {
    const frame = raw.subarray(at, at + PROBE_BYTES);
    frames.push(measureFrame(frame, before));
    before = frame;
    // In development the same process answers requests.
    if (frames.length % 8 === 0) await breathe();
  }
  return frames;
}
