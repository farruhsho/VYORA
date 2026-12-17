import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { crc32 } from 'node:zlib';

const run = promisify(execFile);
const MAX_OUTPUT = 64 * 1024 * 1024;
const FFMPEG = process.env.FFMPEG_PATH ?? 'ffmpeg';
const FFPROBE = process.env.FFPROBE_PATH ?? 'ffprobe';

/** FFmpeg outside the application, so a test does not measure with the code it tests. */
export const ffmpeg = async (...args: string[]): Promise<string> => {
  const { stderr } = await run(FFMPEG, ['-hide_banner', '-nostdin', '-y', ...args], {
    maxBuffer: MAX_OUTPUT,
  });
  return stderr;
};
export const ffprobe = async <T>(...args: string[]): Promise<T> => {
  const { stdout } = await run(FFPROBE, ['-v', 'error', '-of', 'json', ...args], { maxBuffer: MAX_OUTPUT });
  return JSON.parse(stdout) as T;
};

/** A voice-like sound: a tone that becomes louder and quieter. Far below the loudness of the platform. */
const SOUND = (hertz: number) => `aevalsrc=0.06*sin(2*PI*${hertz}*t)*(0.7+0.3*sin(PI*t)):s=48000:c=stereo`;

export interface ClipOptions {
  seconds?: number;
  width?: number;
  height?: number;
  rate?: number;
  /** Source filter of the picture. */
  picture?: string;
  hasSound?: boolean;
  /** The sound starts this much later than the picture. */
  soundDelayMs?: number;
  kbps?: number;
  /** Puts the index to the front, as exports for streaming do. */
  isStreamable?: boolean;
}

/** Generated files for tests. Nothing of them leaves the temporary directory. */
export class Clips {
  private count = 0;

  private constructor(private readonly directory: string) {}

  static async open(): Promise<Clips> {
    return new Clips(await mkdtemp(path.join(tmpdir(), 'clips-')));
  }

  close(): Promise<void> {
    return rm(this.directory, { recursive: true, force: true });
  }

  async video({
    seconds = 3,
    width = 720,
    height = 1280,
    rate = 30,
    picture = 'testsrc2',
    hasSound = true,
    soundDelayMs = 0,
    kbps = 2000,
    isStreamable = false,
  }: ClipOptions = {}): Promise<Buffer> {
    const separator = picture.includes('=') ? ':' : '=';
    const file = this.name('mp4');
    await ffmpeg(
      ...['-v', 'error', '-f', 'lavfi', '-i', `${picture}${separator}size=${width}x${height}:rate=${rate}`],
      ...(hasSound && soundDelayMs > 0 ? ['-itsoffset', String(soundDelayMs / 1000)] : []),
      ...(hasSound ? ['-f', 'lavfi', '-i', SOUND(220)] : []),
      ...['-t', String(seconds), '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p'],
      ...['-b:v', `${kbps}k`, '-minrate', `${kbps}k`, '-maxrate', `${kbps}k`, '-bufsize', `${kbps}k`],
      ...['-x264-params', 'nal-hrd=cbr', '-c:a', 'aac'],
      ...(isStreamable ? ['-movflags', '+faststart'] : []),
      file,
    );
    return readFile(file);
  }

  /** 720x1280 for a viewer, stored as 1280x720. */
  async turned(): Promise<Buffer> {
    const lying = await this.save(await this.video({ seconds: 1, width: 1280, height: 720 }), 'mp4');
    const file = this.name('mp4');
    await ffmpeg('-v', 'error', '-display_rotation:v:0', '90', '-i', lying, '-c', 'copy', file);
    return readFile(file);
  }

  /** Another language: another tone. */
  async sound({ seconds = 3, hertz = 330 } = {}): Promise<Buffer> {
    const file = this.name('wav');
    await ffmpeg('-v', 'error', '-f', 'lavfi', '-i', SOUND(hertz), '-t', String(seconds), file);
    return readFile(file);
  }

  /** A picture with a comment in its metadata. */
  async picture({ width = 1080, height = 1920 } = {}): Promise<Buffer> {
    const file = this.name('png');
    await ffmpeg(
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      `testsrc2=size=${width}x${height}`,
      '-frames:v',
      '1',
      file,
    );
    const content = await readFile(file);
    // Behind the signature and the header chunk, as cameras and editors write it.
    const comment = chunk('tEXt', 'Comment\0home address');
    return Buffer.concat([content.subarray(0, 33), comment, content.subarray(33)]);
  }

  /** Writes bytes to a file for FFmpeg. Returns its path. */
  async save(content: Buffer, extension: string): Promise<string> {
    const file = this.name(extension);
    await writeFile(file, content);
    return file;
  }

  private name(extension: string): string {
    return path.join(this.directory, `${(this.count += 1)}.${extension}`);
  }
}

function chunk(type: string, text: string): Buffer {
  const body = Buffer.from(type + text, 'latin1');
  const [length, checksum] = [Buffer.alloc(4), Buffer.alloc(4)];
  length.writeUInt32BE(text.length);
  checksum.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, checksum]);
}

export const captions = (
  lines: readonly [startSecond: number, endSecond: number, text: string][],
): Buffer => {
  const time = (seconds: number) => new Date(seconds * 1000).toISOString().slice(11, 23);
  return Buffer.from(
    `WEBVTT\n\n${lines.map(([start, end, text]) => `${time(start)} --> ${time(end)}\n${text}`).join('\n\n')}\n`,
  );
};
