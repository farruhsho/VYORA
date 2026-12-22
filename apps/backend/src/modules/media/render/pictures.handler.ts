import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import type { MediaAsset, VideoAsset } from '@prisma/client';
import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { PrismaService } from '../../../prisma/prisma.service';
import { PermanentJobError } from '../../../kernel/jobs/job-handler';
import { StorageService } from '../../../kernel/storage/storage.service';
import { MINUTE, SECOND } from '../../../kernel/util/time';
import { MediaToolError, MediaTools, localInput } from '../ffmpeg/media-tools';
import { contentTypeOf } from '../gate/media-gate';
import {
  MediaAssetsService,
  ROLES_OF_CUT,
  type DerivedFile,
  type StoredPicture,
} from '../media-assets.service';
import { RenderHandlers, type RenderHandler, type RenderResult, type RenderWork } from '../media.types';
import { vttTime } from '../upload/subtitles';
import { FileRejected } from '../upload/validation';
import { uploadDirectory } from './hls-package';
import { EpisodePictures } from './episode-pictures.service';
import { targetOf } from './render-requests.service';
import { fetchSource } from './source-file';

/** One small picture in a sheet, and the sheet. */
const TILE = { width: 144, height: 256, columns: 8, rows: 8 } as const;
const PER_SHEET = TILE.columns * TILE.rows;
const PREVIEW = { seconds: 3, width: 360, height: 640, fps: 15 } as const;
const TIMEOUT_MS = 15 * MINUTE;

type Cut = VideoAsset & { source: MediaAsset };

async function cutOfJob(prisma: PrismaService, work: RenderWork): Promise<Cut> {
  const video = await prisma.videoAsset.findUnique({
    where: { id: targetOf(work.job.params) },
    include: { source: true },
  });
  if (!video?.durationMs) throw new PermanentJobError('NOT_PACKAGED', 'This cut has no finished package');
  return video;
}

async function derived(
  directory: string,
  name: string,
  key: string,
  rest: Pick<DerivedFile, 'kind'> & Partial<DerivedFile>,
): Promise<DerivedFile> {
  const content = await readFile(path.join(directory, name));
  return {
    ref: { bucket: 'media', key },
    mimeType: contentTypeOf(name).split(';')[0]!,
    sha256: createHash('sha256').update(content).digest('hex'),
    sizeBytes: content.length,
    ...rest,
  };
}

/**
 * Pictures for the timeline of the player: sheets of small frames with a WebVTT index. And the picture of the episode, when
 * nobody gave it one.
 */
@Injectable()
export class ThumbnailsHandler implements RenderHandler, OnModuleInit {
  readonly kind = 'THUMBNAILS' as const;
  private readonly logger = new Logger(ThumbnailsHandler.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly tools: MediaTools,
    private readonly handlers: RenderHandlers,
    private readonly assets: MediaAssetsService,
    private readonly pictures: EpisodePictures,
  ) {}

  onModuleInit(): void {
    this.handlers.add(this);
  }

  async run(work: RenderWork): Promise<RenderResult> {
    const { directory, signal } = work;
    const video = await cutOfJob(this.prisma, work);
    const durationMs = video.durationMs!;
    const file = await fetchSource(this.storage, video.source, directory, signal);
    const everyMs = intervalOf(durationMs);
    const output = path.join(directory, 't');
    await mkdir(output);
    await this.tools.ffmpeg(
      [
        ...['-v', 'error', ...localInput(file), '-map', '0:v:0', '-an'],
        '-vf',
        `fps=${1000 / everyMs}:start_time=0:round=down,scale=${TILE.width}:${TILE.height},tile=${TILE.columns}x${TILE.rows}`,
        ...['-q:v', '5', '-f', 'image2', '-start_number', '1', path.join(output, 'sprite_%03d.jpg')],
      ],
      { signal, timeoutMs: TIMEOUT_MS },
    );
    const sheets = (await readdir(output)).sort();
    if (sheets.length === 0) throw new Error('FFmpeg made no pictures');
    await writeFile(path.join(output, 'thumbs.vtt'), indexOf(durationMs, everyMs, sheets.length));

    const prefix = `e/${video.episodeId}/t/${video.id}`;
    await uploadDirectory(this.storage, output, prefix, signal);
    const tiles = await Promise.all(
      sheets.map((name) =>
        derived(output, name, `${prefix}/${name}`, {
          kind: 'IMAGE',
          width: TILE.width * TILE.columns,
          height: TILE.height * TILE.rows,
        }),
      ),
    );
    const index = await derived(output, 'thumbs.vtt', `${prefix}/thumbs.vtt`, { kind: 'OTHER' });
    const picture = await this.pictureOf(video, file, directory, signal);
    return {
      commit: async (tx) => {
        // First, because it locks the episode, and whoever changes its files holds that lock.
        if (picture) await this.pictures.set(tx, video, picture);
        for (const tile of tiles) {
          const assetId = await this.assets.addDerived(tx, video.source, tile);
          await setEpisodeFile(tx, video, assetId, 'SPRITE_SHEET');
        }
        await setEpisodeFile(
          tx,
          video,
          await this.assets.addDerived(tx, video.source, index),
          'THUMBNAIL_VTT',
        );
      },
    };
  }

  /** A frame that cannot be taken costs the viewers no timeline: the tile keeps its number until somebody looks. */
  private async pictureOf(
    video: Cut,
    file: string,
    directory: string,
    signal: AbortSignal,
  ): Promise<StoredPicture | null> {
    try {
      return await this.pictures.take(video, file, directory, signal);
    } catch (error) {
      if (!(error instanceof MediaToolError) && !(error instanceof FileRejected)) throw error;
      this.logger.warn({ err: error, episodeId: video.episodeId }, 'An episode stays without a picture');
      return null;
    }
  }
}

/** Three silent seconds for cards that play when a person rests on them. */
@Injectable()
export class PreviewClipHandler implements RenderHandler, OnModuleInit {
  readonly kind = 'PREVIEW_CLIP' as const;

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly tools: MediaTools,
    private readonly handlers: RenderHandlers,
    private readonly assets: MediaAssetsService,
  ) {}

  onModuleInit(): void {
    this.handlers.add(this);
  }

  async run(work: RenderWork): Promise<RenderResult> {
    const { directory, signal } = work;
    const video = await cutOfJob(this.prisma, work);
    const durationMs = video.durationMs!;
    const file = await fetchSource(this.storage, video.source, directory, signal);
    const output = path.join(directory, 'p');
    await mkdir(output);
    // A quarter in: past the opening picture, and far from the ending.
    const start = Math.min(durationMs / 4, Math.max(0, durationMs - PREVIEW.seconds * SECOND)) / 1000;
    await this.tools.ffmpeg(
      [
        ...['-v', 'error', '-ss', start.toFixed(3), ...localInput(file), '-map', '0:v:0', '-an'],
        ...['-t', String(PREVIEW.seconds), '-map_metadata', '-1'],
        ...['-vf', `fps=${PREVIEW.fps},scale=${PREVIEW.width}:${PREVIEW.height},setsar=1`],
        ...['-c:v', 'libx264', '-crf', '28', '-pix_fmt', 'yuv420p', '-movflags', '+faststart'],
        path.join(output, 'preview.mp4'),
      ],
      { signal, timeoutMs: TIMEOUT_MS },
    );
    const prefix = `e/${video.episodeId}/t/${video.id}`;
    await uploadDirectory(this.storage, output, prefix, signal);
    const clip = await derived(output, 'preview.mp4', `${prefix}/preview.mp4`, {
      kind: 'VIDEO',
      width: PREVIEW.width,
      height: PREVIEW.height,
      durationMs: Math.min(durationMs, PREVIEW.seconds * SECOND),
    });
    return {
      commit: async (tx) =>
        setEpisodeFile(tx, video, await this.assets.addDerived(tx, video.source, clip), 'PREVIEW_CLIP'),
    };
  }
}

/** The sheets of one cut are all current together. A cut that was replaced in the meantime changes nothing. */
async function setEpisodeFile(
  tx: Parameters<RenderResult['commit']>[0],
  video: VideoAsset,
  assetId: string,
  role: (typeof ROLES_OF_CUT)[number],
): Promise<void> {
  const { episodeId, id: videoAssetId } = video;
  const isCurrent = (await tx.episode.count({ where: { currentVideoAssetId: videoAssetId } })) > 0;
  if (isCurrent) {
    await tx.episodeAsset.updateMany({
      where: { episodeId, role, isCurrent: true, videoAssetId: { not: videoAssetId } },
      data: { isCurrent: false },
    });
  }
  await tx.episodeAsset.upsert({
    where: { episodeId_assetId_role: { episodeId, assetId, role } },
    create: { episodeId, assetId, role, videoAssetId, isCurrent },
    update: { isCurrent, videoAssetId },
  });
}

/** Films get fewer pictures per minute, so the index stays small. */
const intervalOf = (durationMs: number): number =>
  durationMs <= 10 * MINUTE ? 2 * SECOND : durationMs <= 60 * MINUTE ? 5 * SECOND : 10 * SECOND;

function indexOf(durationMs: number, everyMs: number, sheets: number): string {
  const count = Math.min(Math.ceil(durationMs / everyMs), sheets * PER_SHEET);
  const cues = Array.from({ length: count }, (_, i) => {
    const at = i % PER_SHEET;
    const x = (at % TILE.columns) * TILE.width;
    const y = Math.floor(at / TILE.columns) * TILE.height;
    const sheet = `sprite_${String(Math.floor(i / PER_SHEET) + 1).padStart(3, '0')}.jpg`;
    const end = i === count - 1 ? durationMs : (i + 1) * everyMs;
    return `${vttTime(i * everyMs)} --> ${vttTime(end)}\n${sheet}#xywh=${x},${y},${TILE.width},${TILE.height}`;
  });
  return `WEBVTT\n\n${cues.join('\n\n')}\n`;
}
