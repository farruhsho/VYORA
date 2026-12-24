import childProcess from 'node:child_process';
import os from 'node:os';
import type { AppConfig } from '../../../config/app-config.service';
import {
  MediaToolError,
  MediaToolStopped,
  MediaToolTimeout,
  MediaTools,
  isDiskFull,
  isFaultOfFile,
  isOutOfMemory,
} from './media-tools';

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

  it('knows a full or busy computer from a file that cannot be read', () => {
    const failed = (log: string) => new MediaToolError('ffmpeg ended with 1', log);
    const ofSystem = (code: string) => Object.assign(new Error('write'), { code });
    const cases: [unknown, { memory?: true; disk?: true; file?: true }][] = [
      [failed('[vf#0:0] Error reinitializing filters!\nCannot allocate memory'), { memory: true }],
      [failed('x264 [error]: malloc of size 5806752 failed'), { memory: true }],
      [ofSystem('ENOMEM'), { memory: true }],
      [failed('av_interleaved_write_frame(): No space left on device'), { disk: true }],
      [ofSystem('ENOSPC'), { disk: true }],
      [failed('Invalid data found when processing input'), { file: true }],
      [new MediaToolTimeout('ffmpeg ran longer than 100 ms', ''), {}],
      [new MediaToolStopped('ffmpeg could not start', ''), {}],
      [ofSystem('EPERM'), {}],
      [new Error('Cannot allocate memory'), {}],
      [null, {}],
    ];
    for (const [error, { memory = false, disk = false, file = false }] of cases) {
      expect([error, isOutOfMemory(error), isDiskFull(error), isFaultOfFile(error)]).toEqual([
        error,
        memory,
        disk,
        file,
      ]);
    }
  });

  it('blames no file for a program that did not start or that the system ended', async () => {
    const { signal } = new AbortController();
    const missing = new MediaTools({ get: () => 'no-such-program' } as unknown as AppConfig);
    await expect(missing.ffmpeg([], { ...options, signal })).rejects.toBeInstanceOf(MediaToolStopped);

    // Node stands for ffmpeg here: it can end the way the system ends a program without memory.
    const start = childProcess.spawn;
    const endWith = (script: string) =>
      jest
        .spyOn(childProcess, 'spawn')
        .mockImplementationOnce(() => start(process.execPath, ['--eval', script]) as never);
    endWith(process.platform === 'win32' ? 'process.exit(0xc0000017)' : 'process.kill(process.pid, 9)');
    await expect(tools.ffmpeg([], { ...options, signal })).rejects.toBeInstanceOf(MediaToolStopped);
    endWith('process.exit(69)');
    await expect(tools.ffmpeg([], { ...options, signal })).rejects.not.toBeInstanceOf(MediaToolStopped);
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
