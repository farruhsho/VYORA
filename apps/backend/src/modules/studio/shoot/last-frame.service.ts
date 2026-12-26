import { Injectable } from '@nestjs/common';
import path from 'node:path';
import { mkdir } from 'node:fs/promises';
import { PrismaService } from '../../../prisma/prisma.service';
import { StorageService } from '../../../kernel/storage/storage.service';
import { MINUTE, SECOND } from '../../../kernel/util/time';
import { PROBE, PROBE_BYTES, measureFrame } from '../../media/ffmpeg/frame-choice';
import { MediaTools, localInput } from '../../media/ffmpeg/media-tools';
import { MediaAssetsService, type StoredFile } from '../../media/media-assets.service';
import { fetchSource } from '../../media/render/source-file';
import { inWorkDirectory } from '../../media/work-directory';
import { lastPicture } from './last-frame';

/** So much of the end is looked at: a take rarely ends in more empty frames than this. */
const TAIL_SECONDS = 1;
const TIMEOUT_MS = 2 * MINUTE;

/** Cuts the last frame out of a finished take and stores it as a picture. Nobody sees it before it has a row. */
@Injectable()
export class LastFrames {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly tools: MediaTools,
    private readonly assets: MediaAssetsService,
  ) {}

  async cut(assetId: string, signal: AbortSignal): Promise<StoredFile> {
    const video = await this.prisma.mediaAsset.findUniqueOrThrow({ where: { id: assetId } });
    return inWorkDirectory(async (directory) => {
      const file = await fetchSource(this.storage, video, directory, signal);
      const from = Math.max(0, (video.durationMs ?? 0) / SECOND - TAIL_SECONDS);
      const input = ['-v', 'error', '-ss', from.toFixed(3), ...localInput(file), '-map', '0:v:0', '-an'];
      const options = { signal, timeoutMs: TIMEOUT_MS };
      const { stdout } = await this.tools.ffmpeg(
        [
          ...input,
          ...['-vf', `scale=${PROBE.width}:${PROBE.height}:flags=area:out_range=tv,format=yuv420p`],
          ...['-fps_mode', 'passthrough', '-f', 'rawvideo', '-'],
        ],
        options,
      );
      const frames = [];
      for (let at = 0; at + PROBE_BYTES <= stdout.length; at += PROBE_BYTES)
        frames.push(measureFrame(stdout.subarray(at, at + PROBE_BYTES), null));
      const chosen = lastPicture(frames);
      if (chosen === null) throw new Error('The take has no frame at its end');
      const work = path.join(directory, 'frame');
      await mkdir(work);
      const picture = path.join(work, 'frame.jpg');
      // Full size and full quality: every scene inherits it, so a loss here would grow from scene to scene.
      await this.tools.ffmpeg(
        [
          ...input,
          ...['-vf', `select='eq(n,${chosen})',${FULL}`, '-fps_mode', 'passthrough', '-frames:v', '1'],
          ...['-map_metadata', '-1', '-c:v', 'mjpeg', '-q:v', '1', '-qmin', '1', '-f', 'image2', picture],
        ],
        options,
      );
      return this.assets.storePicture({ file: picture, directory: work, mimeType: 'image/jpeg' }, signal);
    });
  }
}

const FULL = 'scale=out_color_matrix=bt601:out_range=pc,setsar=1,format=yuvj420p';
