import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { AppConfig } from '../../../config/app-config.service';
import { MediaToolError } from '../../media/ffmpeg/media-tools';
import { FilmLimits, diskNeedOf, isDiskFull } from './film-limits';

const MB = 1_000_000;

describe('the limits of this computer', () => {
  let directory: string;
  beforeAll(async () => {
    directory = await mkdtemp(path.join(tmpdir(), 'limits-'));
  });
  afterAll(() => rm(directory, { recursive: true, force: true }));

  const limits = (driver: 'local' | 'r2', free: number) => {
    const config = { get: (key: string) => (key === 'STORAGE_DRIVER' ? driver : directory) };
    const service = new FilmLimits(config as unknown as AppConfig);
    jest.spyOn(service, 'freeDisk').mockResolvedValue(free);
    return service;
  };

  it('know how much a film needs', () => {
    // 80 seconds at 720p: 120 MB in the storage, twice that and the sound in the work directory, and one take.
    expect(diskNeedOf({ width: 720, seconds: 80, largestTakeBytes: 10 * MB })).toEqual({
      storageBytes: 120 * MB,
      workBytes: 298 * MB,
    });
    expect(diskNeedOf({ width: 1080, seconds: 80, largestTakeBytes: 0 })).toEqual({
      storageBytes: 250 * MB,
      workBytes: 548 * MB,
    });
  });

  it('count both folders on one disk together and keep 500 MB free', async () => {
    const need = { workBytes: 300 * MB, storageBytes: 100 * MB };
    await expect(limits('local', 900 * MB).requireDisk(directory, need)).resolves.toBeUndefined();
    await expect(limits('local', 899 * MB).requireDisk(directory, need)).rejects.toMatchObject({
      code: 'DISK_FULL',
      message: 'Not enough disk space. Free 1 GB',
    });
    // The storage is somewhere else.
    await expect(limits('r2', 800 * MB).requireDisk(directory, need)).resolves.toBeUndefined();
    const large = { workBytes: 3000 * MB, storageBytes: 0 };
    await expect(limits('r2', 0).requireDisk(directory, large)).rejects.toMatchObject({
      message: 'Not enough disk space. Free 4 GB',
    });
  });

  it('read the real disk and the real memory', async () => {
    const service = new FilmLimits({} as AppConfig);
    expect(await service.freeDisk(directory)).toBeGreaterThan(0);
    expect(service.freeMemory()).toBeGreaterThan(0);
  });

  it('wait up to five minutes for memory, and stop at once when the film is cancelled', async () => {
    const service = limits('local', 0);
    const free = jest.spyOn(service, 'freeMemory').mockReturnValue(1000 * MB);
    const pauses = jest.spyOn(service, 'pause').mockResolvedValue();
    const { signal } = new AbortController();
    await service.waitForMemory(signal);
    expect(pauses).not.toHaveBeenCalled();

    // The browser was closed after a while.
    free.mockReturnValueOnce(300 * MB).mockReturnValueOnce(600 * MB);
    await service.waitForMemory(signal);
    expect(pauses).toHaveBeenCalledTimes(2);

    pauses.mockClear();
    free.mockReturnValue(899 * MB);
    await expect(service.waitForMemory(signal)).rejects.toMatchObject({
      name: 'MEMORY_LOW',
      message: 'Not enough memory. Close other programs',
    });
    expect(pauses.mock.calls.reduce((sum, [milliseconds]) => sum + milliseconds, 0)).toBe(300_000);

    pauses.mockRestore();
    const stop = new AbortController();
    const stopped = service.waitForMemory(stop.signal);
    stop.abort(new Error('cancelled'));
    await expect(stopped).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('recognise a disk that became full on the way', () => {
    expect(isDiskFull(Object.assign(new Error('write'), { code: 'ENOSPC' }))).toBe(true);
    expect(
      isDiskFull(new MediaToolError('ffmpeg', 'av_interleaved_write_frame(): No space left on device')),
    ).toBe(true);
    expect(isDiskFull(new MediaToolError('ffmpeg', 'Invalid data found'))).toBe(false);
    expect(isDiskFull(null)).toBe(false);
  });
});
