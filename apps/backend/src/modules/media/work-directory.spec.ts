import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { inWorkDirectory, removeAbandonedWork, removeWorkOf, withoutWorkPaths } from './work-directory';

describe('the work directory of a job', () => {
  const made: string[] = [];
  /** As a killed process leaves it. */
  const leave = async (name: string, hoursAgo = 0): Promise<string> => {
    const directory = path.join(tmpdir(), name);
    await mkdir(directory);
    made.push(directory);
    await writeFile(path.join(directory, 'v001.mp4'), 'x');
    const at = new Date(Date.now() - hoursAgo * 3_600_000);
    await utimes(directory, at, at);
    return directory;
  };
  afterAll(() => Promise.all(made.map((directory) => rm(directory, { recursive: true, force: true }))));

  it('is deleted whatever happens in it, and carries the id of its job', async () => {
    const owner = randomUUID();
    const seen: string[] = [];
    const work = async (directory: string) => {
      seen.push(directory);
      await writeFile(path.join(directory, 'half.mp4'), 'x');
      if (seen.length === 2) throw new Error('broken');
    };
    await inWorkDirectory(work, owner);
    await expect(inWorkDirectory(work, owner)).rejects.toThrow('broken');
    expect(seen.every((directory) => path.basename(directory).includes(owner))).toBe(true);
    expect(seen.filter(existsSync)).toEqual([]);
  });

  it('is deleted for one job when its worker died', async () => {
    const [mine, other] = [randomUUID(), randomUUID()];
    const left = await leave(`dastovia-media-${mine}-abc123`);
    const running = await leave(`dastovia-media-${other}-abc123`);
    await removeWorkOf(mine);
    expect([existsSync(left), existsSync(running)]).toEqual([false, true]);
  });

  it('is deleted when nobody has worked in it for longer than a job may last', async () => {
    const old = await leave(`dastovia-media-work-${randomUUID().slice(0, 6)}`, 3);
    const fresh = await leave(`dastovia-media-work-${randomUUID().slice(0, 6)}`, 1);
    // Belongs to somebody else, however old it is.
    const foreign = await mkdtemp(path.join(tmpdir(), 'media-'));
    made.push(foreign);
    const longAgo = new Date(Date.now() - 48 * 3_600_000);
    await utimes(foreign, longAgo, longAgo);
    await removeAbandonedWork();
    expect([old, fresh, foreign].map(existsSync)).toEqual([false, true, true]);
  });

  it('does not appear in messages', async () => {
    let file = '';
    await inWorkDirectory((directory) => {
      file = path.join(directory, 'source');
      return Promise.resolve();
    }, randomUUID());
    expect(withoutWorkPaths(`Cannot open ${file}: gone`)).toBe('Cannot open source: gone');
    expect(await readdir(tmpdir())).not.toContain(path.basename(path.dirname(file)));
  });
});
