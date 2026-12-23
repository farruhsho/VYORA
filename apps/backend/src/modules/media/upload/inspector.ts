import { Injectable } from '@nestjs/common';
import type { MediaKind } from '@prisma/client';
import { createReadStream } from 'node:fs';
import { open, readFile, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import {
  MediaToolError,
  MediaToolTimeout,
  MediaTools,
  isOutOfMemory,
  localInput,
  type ToolOptions,
} from '../ffmpeg/media-tools';
import { probe, type MediaFacts } from '../ffmpeg/probe';
import { SNIFF_BYTES, detectType, isDeclaredType } from '../ffmpeg/sniff';
import { SubtitleError, decodeSubtitles, parseSubtitles } from './subtitles';
import { FileRejected, type RejectionCode, type StoredFacts, type ValidationCheck } from './validation';

export interface FileToInspect {
  /** Copy on the local disk. */
  file: string;
  /** Empty directory for what the inspection writes. */
  directory: string;
  kind: MediaKind;
  mimeType: string;
  /** Sent by a person. Files of our own pipeline may have other shapes, because the assembly crops them. */
  isUpload: boolean;
  /** Nobody waits for the answer, so the check gives way to everything else on this computer. */
  isBackground?: boolean;
}
/** A file that passed. `file` is what gets stored: for pictures a new encoding without metadata. */
export interface InspectedFile {
  file: string;
  mimeType: string;
  durationMs: number | null;
  width: number | null;
  height: number | null;
  facts: StoredFacts;
  /** Small pictures next to the file, as WebP. */
  pictures: { file: string; width: number; height: number }[];
}

const MINUTE = 60_000;
const VERTICAL = 9 / 16;
/** Half a percent, which is five pixels of a width of 1080. */
const SHAPE_TOLERANCE = 0.005;
const MIN_VIDEO_WIDTH = 360;
const MAX_VIDEO_WIDTH = 2160;
/** Longest film plus a margin. */
const MAX_DURATION_MS = 4 * 60 * MINUTE;
/** The header may promise a little more than the last packet ends with. */
const END_TOLERANCE_MS = 500;
const MAX_PICTURE_PIXELS = 50_000_000;
/** Widths of the small pictures (NFR-PERF-07). */
const PICTURE_WIDTHS = [360, 720, 1080];
const DECODE_TIMEOUT_MS = 8 * MINUTE;

/** Checks the real content of a file. The name and the declared type count for nothing (ARCHITECTURE section 20.4). */
@Injectable()
export class FileInspector {
  constructor(private readonly tools: MediaTools) {}

  async hash(file: string): Promise<{ sha256: string; sizeBytes: number }> {
    const hash = createHash('sha256');
    for await (const chunk of createReadStream(file)) hash.update(chunk as Buffer);
    return { sha256: hash.digest('hex'), sizeBytes: (await stat(file)).size };
  }

  /** Throws FileRejected with the cause. `checks` collects what was looked at, also when the file is refused. */
  async inspect(
    input: FileToInspect,
    checks: ValidationCheck[],
    signal: AbortSignal,
  ): Promise<InspectedFile> {
    await this.requireType(input, checks);
    const options: ToolOptions = {
      signal,
      timeoutMs: DECODE_TIMEOUT_MS,
      isBackground: input.isBackground ?? false,
    };
    try {
      switch (input.kind) {
        case 'VIDEO':
          return await this.video(input, checks, options);
        case 'AUDIO':
          return await this.audio(input, checks, options);
        case 'IMAGE':
          return await this.picture(input, checks, options);
        case 'SUBTITLE':
          return await this.subtitles(input, checks);
        case 'DOCUMENT':
          return await this.document(input, checks);
        default:
          return plain(input);
      }
    } catch (error) {
      if (error instanceof MediaToolTimeout) {
        throw new FileRejected(
          'TOO_SLOW',
          'The file takes too long to check. Export it again with a lower bitrate',
        );
      }
      throw error;
    }
  }

  private async requireType(
    { file, kind, mimeType }: FileToInspect,
    checks: ValidationCheck[],
  ): Promise<void> {
    if (kind === 'JSON' || kind === 'OTHER') return;
    const handle = await open(file, 'r');
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(SNIFF_BYTES), 0, SNIFF_BYTES, 0);
    await handle.close();
    const detected = detectType(buffer.subarray(0, bytesRead));
    const rejection: [RejectionCode, string] | null =
      detected === 'application/zip'
        ? ['ARCHIVE', 'This is an archive. Unpack it and upload the file itself']
        : detected === 'image/svg+xml'
          ? ['SVG', 'SVG pictures can contain scripts. Export the picture as PNG']
          : isDeclaredType(mimeType, detected)
            ? null
            : ['TYPE_MISMATCH', `The content is not ${mimeType}`];
    ensure(checks, 'type', rejection, detected, mimeType);
  }

  private async video(
    input: FileToInspect,
    checks: ValidationCheck[],
    options: ToolOptions,
  ): Promise<InspectedFile> {
    const facts = await this.probe(input.file, checks, options);
    const { video, audio } = facts;
    ensure(
      checks,
      'has_picture',
      video && video.width > 0 && video.height > 0 ? null : ['NO_PICTURE', 'The file contains no video'],
    );
    const { width, height, isHdr } = video!;
    if (input.isUpload) {
      const isVertical = Math.abs(width / height / VERTICAL - 1) <= SHAPE_TOLERANCE;
      ensure(
        checks,
        'aspect_ratio',
        isVertical
          ? null
          : ['NOT_VERTICAL', `The video is ${width}×${height}. Only vertical 9:16 is accepted`],
        `${width}x${height}`,
        '9:16',
      );
      ensure(
        checks,
        'resolution',
        width < MIN_VIDEO_WIDTH
          ? ['TOO_SMALL', `The video is only ${width} pixels wide. At least ${MIN_VIDEO_WIDTH} are needed`]
          : width > MAX_VIDEO_WIDTH
            ? ['TOO_LARGE', `The video is ${width} pixels wide. At most ${MAX_VIDEO_WIDTH} are accepted`]
            : null,
        String(width),
        `${MIN_VIDEO_WIDTH}-${MAX_VIDEO_WIDTH}`,
      );
    }
    ensure(
      checks,
      'dynamic_range',
      isHdr ? ['HDR', 'HDR video is not supported. Export it in Rec. 709'] : null,
      isHdr ? 'HDR' : 'SDR',
      'SDR',
    );
    this.requireDuration(facts, checks);
    const pictureMs = video!.durationMs ?? facts.durationMs;
    const soundMs = audio?.durationMs ?? pictureMs;
    if (input.isUpload || Math.abs(pictureMs - soundMs) <= END_TOLERANCE_MS) {
      // Read together, FFmpeg reports the end of the shorter track. So a master whose sound stops early is refused.
      await this.requireDecodable(input.file, facts.durationMs, checks, options);
    } else {
      // A take of a model may be like that. It is paid for, and the assembly fills the rest with silence.
      await this.requireDecodable(input.file, pictureMs, checks, options, ['0:v:0']);
      await this.requireDecodable(input.file, soundMs, checks, options, ['0:a:0']);
    }

    const atSeconds = Math.min(3, facts.durationMs / 3000).toFixed(3);
    const pictures = await this.smallPictures(input, { width, height }, [PICTURE_WIDTHS[0]!], options, [
      '-ss',
      atSeconds,
    ]);
    return {
      ...plain(input),
      durationMs: facts.durationMs,
      width,
      height,
      facts: { video, audio },
      pictures,
    };
  }

  private async audio(
    input: FileToInspect,
    checks: ValidationCheck[],
    options: ToolOptions,
  ): Promise<InspectedFile> {
    const facts = await this.probe(input.file, checks, options);
    ensure(
      checks,
      'has_sound',
      facts.audio && facts.audio.channels > 0 ? null : ['NO_SOUND', 'The file contains no sound'],
    );
    this.requireDuration(facts, checks);
    await this.requireDecodable(input.file, facts.durationMs, checks, options);
    return { ...plain(input), durationMs: facts.durationMs, facts: { audio: facts.audio } };
  }

  /** The stored picture is a new encoding: metadata, hidden payloads and places where a photo was taken are gone. */
  private async picture(
    input: FileToInspect,
    checks: ValidationCheck[],
    options: ToolOptions,
  ): Promise<InspectedFile> {
    const { video } = await this.probe(input.file, checks, options);
    const { width = 0, height = 0 } = video ?? {};
    ensure(
      checks,
      'resolution',
      width < 16 || height < 16
        ? ['TOO_SMALL', `The picture is only ${width}×${height} pixels`]
        : width * height > MAX_PICTURE_PIXELS
          ? ['TOO_LARGE', `The picture is ${width}×${height} pixels. At most 50 megapixels are accepted`]
          : null,
      `${width}x${height}`,
      `at most ${MAX_PICTURE_PIXELS} pixels`,
    );
    const [extension, mimeType, encoder] = PICTURE_ENCODERS[input.mimeType] ?? PICTURE_ENCODERS['image/png']!;
    const clean = path.join(input.directory, `clean.${extension}`);
    try {
      await this.tools.ffmpeg(
        [
          '-v',
          'error',
          '-xerror',
          ...localInput(input.file),
          '-map',
          '0:v:0',
          '-frames:v',
          '1',
          '-map_metadata',
          '-1',
          ...encoder,
          clean,
        ],
        options,
      );
    } catch (error) {
      if (!isFaultOfFile(error)) throw error;
      ensure(checks, 'decodes', ['DAMAGED', 'The picture is damaged or incomplete']);
    }
    ensure(checks, 'decodes', null);
    const color = await this.tools.ffmpeg(
      [
        '-v',
        'error',
        ...localInput(clean),
        '-vf',
        'scale=1:1:flags=area,format=rgb24',
        '-frames:v',
        '1',
        '-f',
        'rawvideo',
        '-',
      ],
      options,
    );
    const widths = PICTURE_WIDTHS.filter((item) => item < width);
    if (widths.length < PICTURE_WIDTHS.length) widths.push(width);
    const pictures = await this.smallPictures({ ...input, file: clean }, { width, height }, widths, options);
    return {
      file: clean,
      mimeType,
      durationMs: null,
      width,
      height,
      facts: { dominantColor: `#${color.stdout.subarray(0, 3).toString('hex')}` },
      pictures,
    };
  }

  private async subtitles(input: FileToInspect, checks: ValidationCheck[]): Promise<InspectedFile> {
    try {
      const cues = parseSubtitles(decodeSubtitles(await readFile(input.file)));
      ensure(checks, 'subtitles', null, `${cues.length} cues`);
      return { ...plain(input), durationMs: cues.at(-1)!.endMs, facts: { cueCount: cues.length } };
    } catch (error) {
      if (!(error instanceof SubtitleError)) throw error;
      ensure(checks, 'subtitles', ['SUBTITLES_INVALID', error.message]);
      throw error;
    }
  }

  private async document(input: FileToInspect, checks: ValidationCheck[]): Promise<InspectedFile> {
    const tail = (await readFile(input.file)).subarray(-2048).toString('latin1');
    ensure(
      checks,
      'complete',
      tail.includes('%%EOF') ? null : ['INCOMPLETE', 'The end of the PDF is missing'],
    );
    return plain(input);
  }

  private async probe(file: string, checks: ValidationCheck[], options: ToolOptions): Promise<MediaFacts> {
    try {
      const facts = await probe(this.tools, file, options);
      ensure(checks, 'readable', null, facts.format);
      return facts;
    } catch (error) {
      if (!isFaultOfFile(error)) throw error;
      // The index of an MP4 is at its end unless it was exported for streaming, so a cut file has none.
      const isCut = /moov atom not found/.test(error.log);
      ensure(
        checks,
        'readable',
        isCut
          ? ['INCOMPLETE', 'The end of the file is missing. Export or upload it again']
          : ['UNREADABLE', 'The file cannot be read'],
      );
      throw error;
    }
  }

  private requireDuration({ durationMs }: MediaFacts, checks: ValidationCheck[]): void {
    ensure(
      checks,
      'duration',
      durationMs < 500
        ? ['TOO_SMALL', 'The file is shorter than half a second']
        : durationMs > MAX_DURATION_MS
          ? ['TOO_LONG', 'The file is longer than four hours']
          : null,
      `${durationMs} ms`,
      `500-${MAX_DURATION_MS} ms`,
    );
  }

  /** Decodes everything once. A file that only starts correctly would stop in the middle for every viewer. */
  private async requireDecodable(
    file: string,
    durationMs: number,
    checks: ValidationCheck[],
    options: ToolOptions,
    streams: readonly string[] = ['0:v:0?', '0:a:0?'],
  ): Promise<void> {
    let reachedMs = 0;
    try {
      await this.tools.ffmpeg(
        [
          '-v',
          'error',
          '-xerror',
          ...localInput(file),
          ...streams.flatMap((stream) => ['-map', stream]),
          '-f',
          'null',
          '-',
        ],
        { ...options, onPosition: (ms) => (reachedMs = Math.max(reachedMs, ms)) },
      );
    } catch (error) {
      if (!isFaultOfFile(error)) throw error;
      ensure(
        checks,
        'decodes',
        /corrupt input packet|partial file|Truncat/i.test(error.log)
          ? ['INCOMPLETE', 'A part of the file is missing. Export or upload it again']
          : ['DAMAGED', 'The file is damaged: it cannot be decoded to its end'],
        `${reachedMs} ms`,
        `${durationMs} ms`,
      );
    }
    const isComplete = reachedMs >= durationMs - Math.max(END_TOLERANCE_MS, durationMs * 0.01);
    ensure(
      checks,
      'decodes',
      isComplete ? null : ['INCOMPLETE', 'A part of the file is missing. Export or upload it again'],
      `${reachedMs} ms`,
      `${durationMs} ms`,
    );
  }

  private async smallPictures(
    { file, directory }: FileToInspect,
    size: { width: number; height: number },
    widths: readonly number[],
    options: ToolOptions,
    seek: readonly string[] = [],
  ): Promise<InspectedFile['pictures']> {
    const pictures: InspectedFile['pictures'] = [];
    for (const width of widths) {
      const height = Math.max(1, Math.round((size.height * width) / size.width));
      const target = path.join(directory, `${width}.webp`);
      await this.tools.ffmpeg(
        [
          '-v',
          'error',
          ...seek,
          ...localInput(file),
          '-map',
          '0:v:0',
          '-frames:v',
          '1',
          '-map_metadata',
          '-1',
          '-vf',
          `scale=${width}:${height}:flags=lanczos`,
          '-c:v',
          'libwebp',
          '-quality',
          '80',
          '-f',
          'webp',
          target,
        ],
        options,
      );
      pictures.push({ file: target, width, height });
    }
    return pictures;
  }
}

/** False for a slow or a full computer: another try may find the file in order. */
const isFaultOfFile = (error: unknown): error is MediaToolError =>
  error instanceof MediaToolError && !(error instanceof MediaToolTimeout) && !isOutOfMemory(error);

/** Declared type → extension, type and encoder of the stored copy. AVIF encoding is slow, so it becomes PNG. */
const PICTURE_ENCODERS: Readonly<Record<string, readonly [string, string, readonly string[]]>> = {
  'image/png': ['png', 'image/png', ['-c:v', 'png', '-f', 'image2']],
  'image/jpeg': ['jpg', 'image/jpeg', ['-c:v', 'mjpeg', '-q:v', '2', '-pix_fmt', 'yuvj420p', '-f', 'image2']],
  'image/webp': ['webp', 'image/webp', ['-c:v', 'libwebp', '-quality', '92', '-f', 'webp']],
  'image/avif': ['png', 'image/png', ['-c:v', 'png', '-f', 'image2']],
};

const plain = ({ file, mimeType }: FileToInspect): InspectedFile => ({
  file,
  mimeType,
  durationMs: null,
  width: null,
  height: null,
  facts: {},
  pictures: [],
});

/** Adds the check to the report. A failed one ends the inspection. */
function ensure(
  checks: ValidationCheck[],
  check: string,
  rejection: readonly [RejectionCode, string] | null,
  value: string | null = null,
  expected: string | null = null,
): void {
  checks.push({ check, passed: rejection === null, value, expected, message: rejection?.[1] ?? null });
  if (rejection) throw new FileRejected(...rejection);
}
