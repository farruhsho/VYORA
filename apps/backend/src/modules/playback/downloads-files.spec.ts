import type { AudioTrack, VideoRendition } from '@prisma/client';
import { writeFile } from 'node:fs/promises';
import { Readable } from 'node:stream';
import type { Clock } from '../../kernel/clock/clock';
import type { ObjectRef, StorageService } from '../../kernel/storage/storage.service';
import type { MediaTools } from '../media/ffmpeg/media-tools';
import { DownloadsService, MAX_WATERMARK_ENCODES, WATERMARK_RETRY_AFTER_MS } from './downloads.service';

/** How the file of a download is made, without a database: the storage and FFmpeg are stand-ins. */

const PLAYLIST = '#EXTM3U\n#EXT-X-MAP:URI="init.mp4"\n#EXTINF:2,\nseg0.m4s\n#EXT-X-ENDLIST\n';
const rendition = { playlistPath: 'e/e1/v/c1/720/index.m3u8', width: 720, height: 720 } as VideoRendition;
const audio = { id: 'a1', playlistPath: 'e/e1/a/a1/index.m3u8' } as AudioTrack;
const refs = (name: string) => ({
  marked: { bucket: 'media', key: `${name}-w1.mp4` } as ObjectRef,
  plain: { bucket: 'media', key: `${name}.mp4` } as ObjectRef,
});

type Run = 'ok' | 'no-x264' | 'no-ffmpeg';

function setup() {
  const stored = new Map<string, Buffer>();
  for (const folder of ['e/e1/v/c1/720', 'e/e1/a/a1']) {
    stored.set(`${folder}/index.m3u8`, Buffer.from(PLAYLIST));
    stored.set(`${folder}/init.mp4`, Buffer.from('init'));
    stored.set(`${folder}/seg0.m4s`, Buffer.from('fragment'));
  }
  const storage = {
    get: jest.fn(async ({ key }: ObjectRef) => ({ body: Readable.from([stored.get(key)!]) })),
    head: jest.fn(async ({ key }: ObjectRef) =>
      stored.has(key) ? { sizeBytes: stored.get(key)!.length } : null,
    ),
    put: jest.fn(async ({ key }: ObjectRef, body: Readable) => {
      const chunks: Buffer[] = [];
      for await (const chunk of body) chunks.push(chunk as Buffer);
      stored.set(key, Buffer.concat(chunks));
      return { sizeBytes: stored.get(key)!.length };
    }),
  };
  const state = { run: 'ok' as Run, running: 0, mostRunning: 0, release: null as null | (() => void) };
  let gate: Promise<void> | null = null;
  const ffmpeg = jest.fn(async (args: string[]) => {
    if (state.run === 'no-ffmpeg') throw new Error('spawn ffmpeg ENOENT');
    const burns = args.includes('libx264');
    if (burns && state.run === 'no-x264') throw new Error('Unknown encoder libx264');
    state.running += 1;
    state.mostRunning = Math.max(state.mostRunning, state.running);
    try {
      if (gate) await gate;
      await writeFile(args.at(-1)!, burns ? 'marked' : 'plain');
    } finally {
      state.running -= 1;
    }
    return { stdout: Buffer.alloc(0), log: '' };
  });
  const hold = () => {
    gate = new Promise<void>((resolve) => {
      state.release = () => {
        gate = null;
        resolve();
      };
    });
  };
  let now = new Date('2026-12-20T12:00:00Z');
  const clock = { now: () => now } as Clock;
  const service = new DownloadsService(
    {} as never,
    clock,
    {} as never,
    storage as unknown as StorageService,
    { ffmpeg } as unknown as MediaTools,
    {} as never,
  );
  const make = (name: string) => {
    const { marked, plain } = refs(name);
    return service['once'](marked.key, () => service['make']({ marked, plain }, rendition, audio));
  };
  return {
    stored,
    storage,
    ffmpeg,
    state,
    hold,
    make,
    later: (ms: number) => (now = new Date(now.getTime() + ms)),
  };
}

const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 20));
/** Waits until a burn runs, however slow the machine is, then leaves the others time to start as well. */
const untilBurning = async (state: { running: number }) => {
  for (let i = 0; i < 500 && state.running === 0; i++) await tick();
  await tick();
};
const burns = (ffmpeg: jest.Mock) =>
  ffmpeg.mock.calls.filter(([args]) => (args as string[]).includes('libx264')).length;

describe('the file of a download', () => {
  it('is made once for requests that come while it is being made', async () => {
    const { make, ffmpeg, hold, state, stored } = setup();
    hold();
    const asked = [make('x'), make('x'), make('x')];
    await untilBurning(state);
    state.release!();
    const made = await Promise.all(asked);
    expect(burns(ffmpeg)).toBe(1);
    expect(new Set(made.map(({ ref }) => ref.key))).toEqual(new Set(['x-w1.mp4']));
    expect(stored.get('x-w1.mp4')!.toString()).toBe('marked');
  });

  it(`burns at most ${MAX_WATERMARK_ENCODES} at a time; the others wait their turn`, async () => {
    const { make, ffmpeg, hold, state } = setup();
    hold();
    const asked = [make('a'), make('b'), make('c')];
    await untilBurning(state);
    expect(state.running).toBe(MAX_WATERMARK_ENCODES);
    state.release!();
    await Promise.all(asked);
    expect(burns(ffmpeg)).toBe(3);
    expect(state.mostRunning).toBe(MAX_WATERMARK_ENCODES);
  });

  it('is the plain copy when the mark cannot be burned, and that is not tried again for a while', async () => {
    const { make, ffmpeg, storage, state, later } = setup();
    state.run = 'no-x264';
    expect((await make('x')).ref.key).toBe('x.mp4');
    expect(burns(ffmpeg)).toBe(1);

    // Soon after: the plain file at once, nothing joined, nothing run.
    storage.get.mockClear();
    ffmpeg.mockClear();
    expect((await make('x')).ref.key).toBe('x.mp4');
    expect(storage.get).not.toHaveBeenCalled();
    expect(ffmpeg).not.toHaveBeenCalled();

    // Later the burn is tried again, and now it works.
    later(WATERMARK_RETRY_AFTER_MS);
    state.run = 'ok';
    expect((await make('x')).ref.key).toBe('x-w1.mp4');
    expect(burns(ffmpeg)).toBe(1);
  });

  it('cannot be made without FFmpeg at all: the request fails as unavailable, not as a crash', async () => {
    const { make, state, stored } = setup();
    state.run = 'no-ffmpeg';
    await expect(make('x')).rejects.toMatchObject({ code: 'SERVICE_UNAVAILABLE' });
    expect(stored.has('x.mp4')).toBe(false);
    expect(stored.has('x-w1.mp4')).toBe(false);
  });

  it('serves the plain file made before when FFmpeg is gone', async () => {
    const { make, state, stored } = setup();
    stored.set('x.mp4', Buffer.from('plain from before'));
    state.run = 'no-ffmpeg';
    expect(await make('x')).toEqual({ ref: refs('x').plain, sizeBytes: 'plain from before'.length });
  });
});
