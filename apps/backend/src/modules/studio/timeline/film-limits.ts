import { Injectable } from '@nestjs/common';
import { mkdir, stat, statfs } from 'node:fs/promises';
import { freemem } from 'node:os';
import path from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { AppConfig } from '../../../config/app-config.service';
import { PermanentJobError } from '../../../kernel/jobs/job-handler';
import { MINUTE, SECOND } from '../../../kernel/util/time';
import { MediaToolError } from '../../media/ffmpeg/media-tools';
import { maxRateOf } from './film-graphs';

const MB = 1_000_000;
/** What a person sees as one GB in the file manager. */
const GB = 1024 ** 3;
/** The database lives on the same disk and must never run out of space. */
const KEPT_FREE_BYTES = 500 * MB;
/** 24-bit stereo, once in pieces and once joined. */
const SOUND_BYTES_PER_SECOND = 0.6 * MB;
/** Enough for one encode at 1080p with everything around it. */
export const MEMORY_BYTES = 900 * MB;
const MEMORY_PATIENCE_MS = 5 * MINUTE;
const MEMORY_PAUSE_MS = 5 * SECOND;

export interface DiskNeed {
  /** Highest use of the work directory: the pieces and the film, next to the take that is being read. */
  workBytes: number;
  storageBytes: number;
}
export function diskNeedOf(film: { width: number; seconds: number; largestTakeBytes: number }): DiskNeed {
  const storageBytes = (film.seconds * maxRateOf(film) * MB) / 8;
  return {
    workBytes: 2 * storageBytes + film.seconds * SOUND_BYTES_PER_SECOND + film.largestTakeBytes,
    storageBytes,
  };
}

/** Too little memory passes by itself, so the job is tried once more. Its name is the code that the person's screen knows. */
export class MemoryLow extends Error {
  constructor() {
    super('Not enough memory. Close other programs');
    this.name = 'MEMORY_LOW';
  }
}
/** `missingBytes` is what the person has to free. Trying again by itself would not help. */
export const diskFull = (missingBytes: number): PermanentJobError =>
  new PermanentJobError(
    'DISK_FULL',
    `Not enough disk space. Free ${Math.max(1, Math.ceil(missingBytes / GB))} GB`,
  );
export const isDiskFull = (error: unknown): boolean =>
  (error as NodeJS.ErrnoException | null)?.code === 'ENOSPC' ||
  (error instanceof MediaToolError && /No space left on device/i.test(error.log));

/** What this computer can give to a film. Checked before anything starts, so it never stops halfway for this reason. */
@Injectable()
export class FilmLimits {
  constructor(private readonly config: AppConfig) {}

  /** DISK_FULL when the film, its pieces and a reserve do not fit. */
  async requireDisk(directory: string, need: DiskNeed): Promise<void> {
    const disks = [{ directory, bytes: need.workBytes }];
    if (this.config.get('STORAGE_DRIVER') === 'local') {
      const storage = path.resolve(this.config.get('STORAGE_LOCAL_DIR'));
      await mkdir(storage, { recursive: true });
      const isSameDisk = (await stat(storage)).dev === (await stat(directory)).dev;
      if (isSameDisk) disks[0]!.bytes += need.storageBytes;
      else disks.push({ directory: storage, bytes: need.storageBytes });
    }
    for (const disk of disks) {
      const missing = disk.bytes + KEPT_FREE_BYTES - (await this.freeDisk(disk.directory));
      if (missing > 0) throw diskFull(missing);
    }
  }

  /** Waits while other programs hold the memory. MEMORY_LOW when they do not give it back. */
  async waitForMemory(signal: AbortSignal): Promise<void> {
    for (let waited = 0; this.freeMemory() < MEMORY_BYTES; waited += MEMORY_PAUSE_MS) {
      if (waited >= MEMORY_PATIENCE_MS) throw new MemoryLow();
      await this.pause(MEMORY_PAUSE_MS, signal);
    }
  }

  async freeDisk(directory: string): Promise<number> {
    const { bavail, bsize } = await statfs(directory);
    return bavail * bsize;
  }

  freeMemory(): number {
    return freemem();
  }

  async pause(milliseconds: number, signal: AbortSignal): Promise<void> {
    await wait(milliseconds, undefined, { signal });
  }
}
