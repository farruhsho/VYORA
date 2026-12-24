import { mkdtemp, readdir, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { HOUR } from '../../kernel/util/time';

const PREFIX = 'dastovia-media-';
/** Longer than any job of `QUEUES` may run, so nobody works in a directory of this age any more. */
const ABANDONED_MS = 2 * HOUR;
/** Windows keeps a file busy for a moment after its process was killed. */
const REMOVE = { recursive: true, force: true, retryDelay: 200 } as const;

/**
 * Runs `work` in a directory of its own, which is deleted afterwards whatever happens. Only a killed process leaves it
 * behind: then `removeWorkOf(owner)` or `removeAbandonedWork` deletes it. `owner` is the id of the job.
 */
export async function inWorkDirectory<T>(
  work: (directory: string) => Promise<T>,
  owner = 'work',
): Promise<T> {
  const directory = await mkdtemp(path.join(tmpdir(), `${PREFIX}${owner}-`));
  try {
    return await work(directory);
  } finally {
    await rm(directory, { ...REMOVE, maxRetries: 10 });
  }
}

/** What dead workers left of this job. The next attempt needs the same space on the disk. */
export const removeWorkOf = (owner: string): Promise<void> =>
  removeWork((name) => Promise.resolve(name.startsWith(`${PREFIX}${owner}-`)));

/** What killed processes left behind, whatever they worked on. */
export const removeAbandonedWork = (): Promise<void> =>
  removeWork(async (name) => {
    if (!name.startsWith(PREFIX)) return false;
    const { mtimeMs } = await stat(path.join(tmpdir(), name));
    return mtimeMs < Date.now() - ABANDONED_MS;
  });

/** A directory that cannot be read or deleted now is left for the next time. */
async function removeWork(isLeft: (name: string) => Promise<boolean>): Promise<void> {
  for (const name of await readdir(tmpdir())) {
    if (await isLeft(name).catch(() => false))
      await rm(path.join(tmpdir(), name), { ...REMOVE, maxRetries: 3 }).catch(() => {});
  }
}

/** Paths of the work directory say nothing to the person who reads a message. */
export const withoutWorkPaths = (message: string): string =>
  message.replace(new RegExp(`\\S*[\\\\/]${PREFIX}[\\w-]+[\\\\/]`, 'g'), '');
