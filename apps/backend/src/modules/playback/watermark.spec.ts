import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { availableParallelism, tmpdir } from 'node:os';
import path from 'node:path';
import {
  DOWNLOAD_WATERMARK,
  WATERMARK_THREADS,
  burnWatermark,
  copyArgs,
  markWidth,
  watermarkArgs,
} from './watermark';

const job = { picture: 'p.mp4', sound: 's.mp4', mark: 'm.png', output: 'o.mp4', width: 1080 };
const after = (args: string[], flag: string) => args[args.indexOf(flag) + 1];

describe('download watermark', () => {
  let directory: string;
  beforeEach(async () => {
    directory = await mkdtemp(path.join(tmpdir(), 'watermark-'));
  });
  afterEach(() => rm(directory, { recursive: true, force: true }));

  it('is 22 % of the frame wide, and an even number of pixels', () => {
    expect(markWidth(1080)).toBe(238);
    expect(markWidth(720)).toBe(158);
    expect(markWidth(181) % 2).toBe(0);
  });

  it('burns the faint mark into the bottom centre with a fast encode and copies the sound', () => {
    const args = watermarkArgs(job);
    expect(after(args, '-filter_complex')).toBe(
      `[1:v]format=rgba,scale=238:-1,colorchannelmixer=aa=${DOWNLOAD_WATERMARK.opacity}[mark];` +
        '[0:v][mark]overlay=x=(main_w-overlay_w)/2:y=main_h-overlay_h-main_h*0.04:format=auto,format=yuv420p[v]',
    );
    expect(DOWNLOAD_WATERMARK.opacity).toBeGreaterThanOrEqual(0.22);
    expect(DOWNLOAD_WATERMARK.opacity).toBeLessThanOrEqual(0.26);
    // Picture, mark, sound: every input only from a local file.
    expect(args.filter((arg) => arg === '-i')).toHaveLength(3);
    expect(args.filter((arg) => arg === 'file,pipe')).toHaveLength(3);
    expect(args.slice(args.indexOf('-map'))).toEqual([
      ...['-map', '[v]', '-map', '2:a:0'],
      ...['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-threads', String(WATERMARK_THREADS)],
      ...['-c:a', 'copy'],
      ...['-movflags', '+faststart', 'o.mp4'],
    ]);
  });

  it('has no sound to map when the episode has none', () => {
    const args = watermarkArgs({ ...job, sound: null });
    expect(args).not.toContain('-c:a');
    expect(args.filter((arg) => arg === '-map')).toHaveLength(1);
  });

  it('writes the mark as a PNG and runs FFmpeg once', async () => {
    const ffmpeg = jest.fn().mockResolvedValue({ stdout: Buffer.alloc(0), log: '' });
    const warn = jest.fn();
    const { mark: _mark, ...rest } = job;
    expect(await burnWatermark({ ffmpeg }, { ...rest, directory }, warn)).toBe(true);
    expect(ffmpeg).toHaveBeenCalledTimes(1);
    const [args] = ffmpeg.mock.calls[0] as [string[]];
    const mark = path.join(directory, 'mark.png');
    expect(args[args.indexOf(mark) - 1]).toBe('-i');
    expect((await readFile(mark)).subarray(1, 4).toString('ascii')).toBe('PNG');
    expect(warn).not.toHaveBeenCalled();
  });

  it('leaves half of the cores to the API', () => {
    expect(WATERMARK_THREADS).toBeGreaterThanOrEqual(1);
    expect(WATERMARK_THREADS).toBeLessThanOrEqual(Math.max(1, availableParallelism() / 2));
  });

  it('says so and returns false when FFmpeg cannot burn it', async () => {
    const ffmpeg = jest.fn().mockRejectedValue(new Error('spawn ffmpeg ENOENT'));
    const warn = jest.fn();
    const { mark: _mark, ...rest } = job;
    expect(await burnWatermark({ ffmpeg }, { ...rest, directory }, warn)).toBe(false);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('without the watermark: spawn ffmpeg ENOENT'));
  });

  it('keeps the plain remux a stream copy', () => {
    expect(copyArgs(job).slice(-9)).toEqual([
      ...['-map', '0:v:0', '-map', '1:a:0'],
      ...['-c', 'copy', '-movflags', '+faststart', 'o.mp4'],
    ]);
  });
});
