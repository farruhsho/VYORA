import os from 'node:os';
import type { AppConfig } from '../../../config/app-config.service';
import { MediaToolError, MediaTools, isOutOfMemory } from './media-tools';

const tools = new MediaTools({
  get: (key: string) => process.env[key] ?? (key === 'FFMPEG_PATH' ? 'ffmpeg' : 'ffprobe'),
} as unknown as AppConfig);
/** Lasts as long as the clip, so it is still there when something happens to it. */
const SLOW = [
  '-v',
  'error',
  '-re',
  '-f',
  'lavfi',
  '-i',
  'testsrc2=size=64x64:rate=5',
  '-t',
  '30',
  '-f',
  'null',
  '-',
];
const options = { timeoutMs: 60_000 };

describe('ffmpeg as a child process', () => {
  afterEach(() => jest.restoreAllMocks());

  it('gives way to the rest of the computer when the work may take longer', async () => {
    const priorities = jest.spyOn(os, 'setPriority');
    const stop = new AbortController();
    const running = tools.ffmpeg(SLOW, { ...options, signal: stop.signal, isBackground: true });
    expect(priorities).toHaveBeenCalledTimes(1);
    const [pid, priority] = priorities.mock.calls[0]! as unknown as [number, number];
    expect(priority).toBe(os.constants.priority.PRIORITY_BELOW_NORMAL);
    expect(os.getPriority(pid)).toBe(os.constants.priority.PRIORITY_BELOW_NORMAL);
    stop.abort(new Error('enough'));
    await expect(running).rejects.toThrow('enough');

    await tools.ffmpeg(['-version'], { ...options, signal: new AbortController().signal });
    expect(priorities).toHaveBeenCalledTimes(1);
  });

  it('does its work also where the priority cannot be changed', async () => {
    jest.spyOn(os, 'setPriority').mockImplementation(() => {
      throw new Error('EACCES');
    });
    const { signal } = new AbortController();
    await expect(
      tools.ffmpeg(['-version'], { ...options, signal, isBackground: true }),
    ).resolves.toBeDefined();
  });

  it('knows a computer without memory from a file that cannot be read', () => {
    const failed = (log: string) => new MediaToolError('ffmpeg ended with code -12', log);
    expect(isOutOfMemory(failed('[vf#0:0] Error reinitializing filters!\nCannot allocate memory'))).toBe(
      true,
    );
    expect(isOutOfMemory(failed('x264 [error]: malloc of size 5806752 failed'))).toBe(true);
    expect(isOutOfMemory(failed('Invalid data found when processing input'))).toBe(false);
    expect(isOutOfMemory(new Error('Cannot allocate memory'))).toBe(false);
  });

  it('ends within a second when it is told to stop', async () => {
    const stop = new AbortController();
    const running = tools.ffmpeg(SLOW, { ...options, signal: stop.signal });
    const stoppedAt = Date.now();
    stop.abort(new Error('cancelled'));
    await expect(running).rejects.toThrow('cancelled');
    expect(Date.now() - stoppedAt).toBeLessThan(1500);
  });
});
