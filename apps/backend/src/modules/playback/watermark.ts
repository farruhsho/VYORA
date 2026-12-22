import { writeFile } from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import path from 'node:path';
import { MINUTE } from '../../kernel/util/time';
import { localInput, type MediaTools } from '../media/ffmpeg/media-tools';
import { WATERMARK_PNG_BASE64 } from './watermark-image';

/**
 * Our faint wordmark at the bottom centre of a downloaded episode, as the player draws it over every episode (founder,
 * 2026-12-20; apps/web/src/components/player/Watermark.tsx): 24 % white with a soft dark edge, 22 % of the frame wide.
 */
export const DOWNLOAD_WATERMARK = {
  opacity: 0.24,
  widthShare: 0.22,
  /** Distance of its bottom edge from the bottom of the frame: a file has no controls, so a small margin is enough. */
  bottomShare: 0.04,
  /** Part of the stored name: a new mark makes new files instead of serving old ones. */
  version: 'w1',
} as const;

/** One encode of the picture with the fast preset of x264: about the length of the film on a small server. */
export const WATERMARK_TIMEOUT_MS = 20 * MINUTE;

/** Threads of one encode: half of the cores, so the API beside it keeps the other half. */
export const WATERMARK_THREADS = Math.max(1, Math.floor(availableParallelism() / 2));

export interface WatermarkJob {
  /** The joined picture and sound (null: picture only). */
  picture: string;
  sound: string | null;
  /** The PNG of the mark. */
  mark: string;
  output: string;
  /** Width of the picture in pixels, from its rendition. */
  width: number;
}

/** Width of the mark for a frame: even, as the chroma of yuv420p wants it. */
export function markWidth(frameWidth: number): number {
  return Math.max(2, Math.round((frameWidth * DOWNLOAD_WATERMARK.widthShare) / 2) * 2);
}

/** The FFmpeg arguments that burn the mark into the picture and copy the sound. */
export function watermarkArgs({ picture, sound, mark, output, width }: WatermarkJob): string[] {
  const { opacity, bottomShare } = DOWNLOAD_WATERMARK;
  const filter =
    `[1:v]format=rgba,scale=${markWidth(width)}:-1,colorchannelmixer=aa=${opacity}[mark];` +
    `[0:v][mark]overlay=x=(main_w-overlay_w)/2:y=main_h-overlay_h-main_h*${bottomShare}:format=auto,format=yuv420p[v]`;
  return [
    ...['-v', 'error'],
    ...localInput(picture),
    ...localInput(mark),
    ...(sound ? localInput(sound) : []),
    ...['-filter_complex', filter],
    ...['-map', '[v]', ...(sound ? ['-map', '2:a:0'] : [])],
    ...['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-threads', String(WATERMARK_THREADS)],
    ...(sound ? ['-c:a', 'copy'] : []),
    ...['-movflags', '+faststart', output],
  ];
}

/** The FFmpeg arguments of the plain remux: the streams copied, nothing encoded. */
export function copyArgs({ picture, sound, output }: Omit<WatermarkJob, 'mark' | 'width'>): string[] {
  return [
    ...['-v', 'error'],
    ...localInput(picture),
    ...(sound ? localInput(sound) : []),
    ...['-map', '0:v:0', ...(sound ? ['-map', '1:a:0'] : [])],
    ...['-c', 'copy', '-movflags', '+faststart', output],
  ];
}

/**
 * Burns the mark in. False when FFmpeg could not (no x264 on this server, a timeout, no FFmpeg at all): the reason goes to
 * the log as a warning, and the caller serves the plain stream copy instead, so a missing x264 never fails a download.
 * Without FFmpeg at all the copy cannot be made either (`DownloadsService`).
 */
export async function burnWatermark(
  tools: Pick<MediaTools, 'ffmpeg'>,
  job: Omit<WatermarkJob, 'mark'> & { directory: string },
  warn: (message: string) => void,
): Promise<boolean> {
  const mark = path.join(job.directory, 'mark.png');
  try {
    await writeFile(mark, Buffer.from(WATERMARK_PNG_BASE64, 'base64'));
    await tools.ffmpeg(watermarkArgs({ ...job, mark }), {
      signal: AbortSignal.timeout(WATERMARK_TIMEOUT_MS),
      timeoutMs: WATERMARK_TIMEOUT_MS,
    });
    return true;
  } catch (error) {
    warn(
      `The download is stored without the watermark: ${error instanceof Error ? error.message : String(error)}`,
    );
    return false;
  }
}
