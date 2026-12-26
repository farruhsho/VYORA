import { routes } from '@platform/contracts';
import { Module, type OnModuleInit } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { hostname } from 'node:os';
import path from 'node:path';
import { PermanentJobError } from '../../kernel/jobs/job-handler';
import { StorageService } from '../../kernel/storage/storage.service';
import { MINUTE } from '../../kernel/util/time';
import { Clips } from './clips.fixture-spec';
import { MediaTools } from './ffmpeg/media-tools';
import { MediaTestApp } from './media.fixture-spec';
import { MediaModule } from './media.module';
import { RenderHandlers, type RenderCommand, type RenderHandler, type RenderWork } from './media.types';
import { RenderService } from './render.service';

const { media } = routes;

/** Stands for a kind that another module brings. Nobody renders this one yet. */
class TestHandler implements RenderHandler {
  readonly kind = 'AUDIO_MIX' as const;
  readonly started: RenderWork[] = [];
  readonly committed: string[] = [];
  readonly discarded: string[] = [];
  readonly lost: { code: string }[] = [];
  work: (work: RenderWork) => Promise<void> = () => Promise.resolve();

  async run(work: RenderWork) {
    this.started.push(work);
    await this.work(work);
    return {
      outputs: [],
      commit: () => {
        this.committed.push(work.job.id);
        return Promise.resolve();
      },
      discard: () => {
        this.discarded.push(work.job.id);
        return Promise.resolve();
      },
    };
  }

  failed(_tx: unknown, _job: unknown, error: { code: string }): Promise<void> {
    this.lost.push(error);
    return Promise.resolve();
  }
}

const handler = new TestHandler();

@Module({ imports: [MediaModule] })
class AssemblyModule implements OnModuleInit {
  constructor(private readonly handlers: RenderHandlers) {}

  onModuleInit(): void {
    this.handlers.add(handler);
  }
}

describe('render jobs', () => {
  let test: MediaTestApp;
  let clips: Clips;
  let renders: RenderService;

  beforeAll(async () => {
    clips = await Clips.open();
    test = await MediaTestApp.start({ imports: [AssemblyModule] });
    renders = test.app.get(RenderService);
  });
  afterAll(async () => {
    await test?.close();
    await clips?.close();
  });
  beforeEach(() => {
    handler.started.length = 0;
    handler.committed.length = 0;
    handler.discarded.length = 0;
    handler.lost.length = 0;
    handler.work = () => Promise.resolve();
  });

  const command = (patch: Partial<RenderCommand> = {}): RenderCommand => ({
    kind: 'AUDIO_MIX',
    targetId: randomUUID(),
    inputHash: 'a'.repeat(64),
    params: {},
    priority: 1,
    ...patch,
  });
  const enqueue = (cmd: RenderCommand) => test.inTransaction((tx) => renders.enqueue(tx, cmd));
  const row = (id: string) => test.app.prisma.renderJob.findUniqueOrThrow({ where: { id } });
  const drain = () => test.app.jobs.drain(['media.render']);

  it('runs the same request once, also when it is asked for twice at the same moment', async () => {
    const cmd = command();
    const answers = await Promise.all([enqueue(cmd), enqueue(cmd), enqueue(cmd)]);
    expect(new Set(answers.map(({ renderJobId }) => renderJobId)).size).toBe(1);
    expect(answers.filter(({ duplicate }) => !duplicate)).toHaveLength(1);
    await drain();
    await expect(enqueue(cmd)).resolves.toMatchObject({ duplicate: true });
    await drain();
    expect(handler.started).toHaveLength(1);
    expect(handler.committed).toHaveLength(1);
    await expect(row(answers[0]!.renderJobId)).resolves.toMatchObject({
      status: 'SUCCEEDED',
      attempts: 1,
      progressPct: 100,
    });
    // Other input is other work.
    await expect(enqueue({ ...cmd, inputHash: 'b'.repeat(64) })).resolves.toMatchObject({ duplicate: false });
    await drain();
    expect(handler.started).toHaveLength(2);
  });

  it('tries again after a failure, then gives up once and says so', async () => {
    handler.work = () => Promise.reject(new Error('The disk is full'));
    const { renderJobId } = await enqueue(command());
    await drain();
    const job = await row(renderJobId);
    expect(job).toMatchObject({ status: 'FAILED', errorMessage: 'The disk is full' });
    expect(job.attempts).toBe(job.maxAttempts);
    expect(handler.started).toHaveLength(job.maxAttempts);
    expect(handler.lost).toHaveLength(1);
    const { rendered } = await test.heard();
    expect(rendered.filter((event) => event.renderJobId === renderJobId)).toMatchObject([
      { status: 'FAILED' },
    ]);
  });

  it('does not repeat work that can never succeed, and starts it again in the same row when somebody asks', async () => {
    handler.work = () => Promise.reject(new PermanentJobError('NO_PICTURE', 'There is no picture'));
    const cmd = command();
    const { renderJobId } = await enqueue(cmd);
    await drain();
    await expect(row(renderJobId)).resolves.toMatchObject({
      status: 'FAILED',
      attempts: 1,
      errorCode: 'NO_PICTURE',
    });
    handler.work = () => Promise.resolve();
    await expect(enqueue(cmd)).resolves.toEqual({ renderJobId, duplicate: false });
    await drain();
    await expect(row(renderJobId)).resolves.toMatchObject({ status: 'SUCCEEDED', errorCode: null });
  });

  it('starts again by its id with the same work, but only after it failed or was cancelled', async () => {
    const restart = (id: string) => test.inTransaction((tx) => renders.restart(tx, id));
    handler.work = () => Promise.reject(new PermanentJobError('NO_PICTURE', 'There is no picture'));
    const { renderJobId } = await enqueue(command({ params: { takes: 3 } }));
    await expect(restart(renderJobId)).rejects.toMatchObject({
      code: 'INVALID_STATE',
      details: { currentState: 'QUEUED' },
    });
    await drain();
    const before = await row(renderJobId);
    handler.work = () => Promise.resolve();
    await restart(renderJobId);
    await expect(row(renderJobId)).resolves.toMatchObject({
      status: 'QUEUED',
      attempts: 0,
      errorCode: null,
      finishedAt: null,
      idempotencyKey: before.idempotencyKey,
      params: { takes: 3 },
    });
    await drain();
    await expect(row(renderJobId)).resolves.toMatchObject({ status: 'SUCCEEDED', attempts: 1 });
    await expect(restart(renderJobId)).rejects.toMatchObject({ details: { currentState: 'SUCCEEDED' } });
    await expect(restart(randomUUID())).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('is continued by another worker in the same row when its worker dies, and the dead one changes nothing later', async () => {
    let wakeUp = () => {};
    const asleep = new Promise<void>((resolve) => (wakeUp = resolve));
    handler.work = async ({ directory }) => {
      await writeFile(path.join(directory, 'v001.mp4'), 'x');
      if (handler.started.length === 1) await asleep;
    };
    const { renderJobId } = await enqueue(command());
    const dead = renders.run(renderJobId, new AbortController().signal);
    while (handler.started.length === 0) await new Promise((resolve) => setTimeout(resolve, 10));
    await drain();
    expect(handler.started).toHaveLength(1);

    // A worker that still says that it is alive is left alone.
    await test.app.jobs.runCron('media.sweep');
    await drain();
    expect(handler.started).toHaveLength(1);
    const { directory } = handler.started[0]!;
    expect(existsSync(directory)).toBe(true);
    test.app.clock.advance(4 * MINUTE);
    await test.app.jobs.runCron('media.sweep');
    await expect(row(renderJobId)).resolves.toMatchObject({ status: 'QUEUED', errorCode: 'WORKER_LOST' });
    // The next attempt needs the same space on the disk.
    expect(existsSync(directory)).toBe(false);
    await drain();
    const finished = await row(renderJobId);
    expect(finished).toMatchObject({ status: 'SUCCEEDED', attempts: 2 });
    expect(handler.committed).toEqual([renderJobId]);

    wakeUp();
    await dead;
    expect(handler.committed).toEqual([renderJobId]);
    await expect(row(renderJobId)).resolves.toEqual(finished);
    expect(await test.app.prisma.renderJob.count({ where: { id: renderJobId } })).toBe(1);
  });

  it('starts again soon after its process was killed, but only when that was a process of this computer', async () => {
    const gone = spawnSync(process.execPath, ['--eval', '0']).pid;
    const isWorkedOnBy = async (workerId: string) => {
      const { renderJobId } = await enqueue(command());
      await test.app.prisma.renderJob.update({
        where: { id: renderJobId },
        data: { status: 'RUNNING', attempts: 1, workerId, updatedAt: test.app.clock.now() },
      });
      return renderJobId;
    };
    const computer = hostname().slice(0, 64);
    const [killed, alive, elsewhere] = [
      await isWorkedOnBy(`${computer}:${gone}:${randomUUID()}`),
      await isWorkedOnBy(`${computer}:${process.pid}:${randomUUID()}`),
      await isWorkedOnBy(`another-computer:${gone}:${randomUUID()}`),
    ];
    const statuses = async () =>
      Promise.all([killed, alive, elsewhere].map(async (id) => (await row(id)).status));
    await expect(renders.recover()).resolves.toBe(0);
    test.app.clock.advance(MINUTE);
    await expect(renders.recover()).resolves.toBe(1);
    await expect(statuses()).resolves.toEqual(['QUEUED', 'RUNNING', 'RUNNING']);
    // Silent for minutes: then nobody waits for them any more.
    test.app.clock.advance(3 * MINUTE);
    await expect(renders.recover()).resolves.toBe(2);
    await drain();
    await expect(statuses()).resolves.toEqual(['SUCCEEDED', 'SUCCEEDED', 'SUCCEEDED']);
  });

  it('goes on when the database does not answer one heartbeat', async () => {
    const { renderJob } = test.app.prisma;
    handler.work = async ({ progress }) => {
      const spy = jest
        .spyOn(renderJob, 'updateMany')
        .mockRejectedValueOnce(new Error('The connection is gone'));
      await progress(40);
      expect(spy).toHaveBeenCalledTimes(1);
      spy.mockRestore();
      await progress(50);
    };
    const { renderJobId } = await enqueue(command());
    await drain();
    await expect(row(renderJobId)).resolves.toMatchObject({ status: 'SUCCEEDED', attempts: 1 });
  });

  it('removes its files, also after a failure', async () => {
    const seen: string[] = [];
    handler.work = async ({ directory }) => {
      seen.push(directory);
      await writeFile(path.join(directory, 'half.mp4'), 'x');
      if (seen.length === 1) throw new Error('broken');
    };
    await enqueue(command());
    await drain();
    expect(seen).toHaveLength(2);
    expect(seen.filter(existsSync)).toEqual([]);
  });

  it('can be cancelled before and while it runs', async () => {
    const cancel = (id: string) => test.inTransaction((tx) => renders.cancel(tx, id));
    const waiting = await enqueue(command());
    await cancel(waiting.renderJobId);
    await drain();
    expect(handler.started).toHaveLength(0);
    await expect(row(waiting.renderJobId)).resolves.toMatchObject({ status: 'CANCELLED' });

    handler.work = async ({ job, progress }) => {
      await cancel(job.id);
      await progress(50);
    };
    const running = await enqueue(command());
    await drain();
    await expect(row(running.renderJobId)).resolves.toMatchObject({ status: 'CANCELLED' });
    expect(handler.started).toHaveLength(1);
    expect(handler.committed).toEqual([]);
    await expect(cancel(running.renderJobId)).resolves.toBeUndefined();
    // It never had a result, so there is nothing to take away.
    expect(handler.discarded).toEqual([]);
  });

  it('goes on when somebody asks for it again before it has stopped', async () => {
    const cancel = (id: string) => test.inTransaction((tx) => renders.cancel(tx, id));
    // The worker has not noticed yet.
    const quick = command();
    handler.work = async ({ job, progress }) => {
      await cancel(job.id);
      await expect(enqueue(quick)).resolves.toEqual({ renderJobId: job.id, duplicate: true });
      await progress(50);
    };
    const first = await enqueue(quick);
    await drain();
    await expect(row(first.renderJobId)).resolves.toMatchObject({ status: 'SUCCEEDED' });
    expect(handler.started).toHaveLength(1);

    // It has noticed, and is about to say so. Also when it was the last attempt.
    const late = command();
    handler.work = async ({ job, progress }) => {
      if (handler.started.length > 2) return;
      await test.app.prisma.renderJob.update({ where: { id: job.id }, data: { attempts: 2 } });
      await cancel(job.id);
      const stopped = await progress(50).catch((error: unknown) => error);
      await enqueue(late);
      throw stopped;
    };
    const second = await enqueue(late);
    await drain();
    await expect(row(second.renderJobId)).resolves.toMatchObject({
      status: 'SUCCEEDED',
      errorCode: null,
      cancelRequestedAt: null,
    });
    expect(handler.started).toHaveLength(3);
    expect(handler.lost).toEqual([]);
  });

  it('takes a finished result away when the job was cancelled in its last moment', async () => {
    handler.work = ({ job }) => test.inTransaction((tx) => renders.cancel(tx, job.id));
    const { renderJobId } = await enqueue(command());
    await drain();
    await expect(row(renderJobId)).resolves.toMatchObject({ status: 'CANCELLED' });
    expect(handler.committed).toEqual([]);
    expect(handler.discarded).toEqual([renderJobId]);

    handler.work = () => Promise.resolve();
    const good = await enqueue(command());
    await drain();
    await expect(row(good.renderJobId)).resolves.toMatchObject({ status: 'SUCCEEDED' });
    expect(handler.discarded).toEqual([renderJobId]);
  });

  it('never shows half of a package when the worker is killed in the middle of the upload', async () => {
    const { id: episodeId, owner } = await test.episode();
    const asset = await test.upload(owner.client, 'VIDEO', await clips.video());
    await owner.client.call(media.setEpisodeSource, { params: { episodeId }, body: { assetId: asset.id } });
    const job = await test.app.prisma.renderJob.findFirstOrThrow({
      where: { episodeId, kind: 'HLS_VIDEO_PACKAGE' },
    });

    // The storage takes some files, then the process is gone: nothing it would do after that happens.
    const storage = test.app.get(StorageService);
    const put = storage.put.bind(storage);
    let written = 0;
    let wakeUp = (_: Error) => {};
    const gone = new Promise<never>((_, reject) => (wakeUp = reject));
    const spy = jest.spyOn(storage, 'put').mockImplementation((ref, body, options) => {
      if (ref.bucket === 'media' && ++written > 5) return gone;
      return put(ref, body, options);
    });
    const dead = renders.run(job.id, new AbortController().signal);
    while (written <= 5) await new Promise((resolve) => setTimeout(resolve, 50));
    spy.mockRestore();

    const nothingToSee = async () => {
      const episode = await test.app.prisma.episode.findUniqueOrThrow({ where: { id: episodeId } });
      expect(episode.currentVideoAssetId).toBeNull();
      expect(await test.app.prisma.videoRendition.count({ where: { videoAsset: { episodeId } } })).toBe(0);
      const { videoAssets } = await owner.client.call(media.getEpisodeMedia, { params: { episodeId } });
      expect(videoAssets).toMatchObject([{ status: 'PROCESSING', isCurrent: false, renditions: [] }]);
    };
    await nothingToSee();
    test.app.clock.advance(4 * MINUTE);
    await test.app.jobs.runCron('media.sweep');
    await nothingToSee();
    await test.render();

    await expect(row(job.id)).resolves.toMatchObject({ status: 'SUCCEEDED', attempts: 2 });
    const { videoAssets } = await owner.client.call(media.getEpisodeMedia, { params: { episodeId } });
    expect(videoAssets).toMatchObject([{ status: 'READY', isCurrent: true, encodeVersion: 1 }]);
    for (const { playlistPath } of await test.app.prisma.videoRendition.findMany({
      where: { videoAsset: { episodeId } },
    })) {
      expect(await storage.head({ bucket: 'media', key: playlistPath })).not.toBeNull();
    }

    // The first worker was only frozen. It wakes up, fails, and changes nothing.
    const finished = await row(job.id);
    wakeUp(new Error('The connection is gone'));
    await dead;
    await expect(row(job.id)).resolves.toEqual(finished);
  }, 180_000);

  it('tells the person why a video could not be packaged, and the same file can be tried again', async () => {
    const { id: episodeId, owner } = await test.episode();
    const asset = await test.upload(owner.client, 'VIDEO', await clips.video({ seconds: 2 }));
    const set = () =>
      owner.client.call(media.setEpisodeSource, { params: { episodeId }, body: { assetId: asset.id } });
    const { id } = await set();
    const storage = test.app.get(StorageService);
    const spy = jest.spyOn(storage, 'put').mockRejectedValue(new Error('The storage is not reachable'));
    await drain();
    spy.mockRestore();
    const failed = await owner.client.call(media.getEpisodeMedia, { params: { episodeId } });
    expect(failed.videoAssets).toMatchObject([
      { id, status: 'FAILED', failedReason: 'The storage is not reachable' },
    ]);
    expect(failed.audioTracks).toMatchObject([{ state: 'QC_FAILED' }]);
    await expect(set()).resolves.toMatchObject({ id, status: 'PENDING', failedReason: null });
    await test.render();
    const repaired = await owner.client.call(media.getEpisodeMedia, { params: { episodeId } });
    expect(repaired.videoAssets).toMatchObject([{ id, status: 'READY', isCurrent: true }]);
    expect(repaired.audioTracks.map(({ state }) => state)).toEqual(['IN_REVIEW', 'QC_FAILED']);
  }, 180_000);

  // The last one: this process renders nothing afterwards.
  it('stops its program when the process ends, and the next process starts it as if nothing had happened', async () => {
    const tools = test.app.get(MediaTools);
    const args = ['-re', '-f', 'lavfi', '-i', 'testsrc=d=60', '-f', 'null', '-'];
    let encoding: Promise<unknown> | undefined;
    handler.work = async ({ signal, progress }) => {
      await progress(30);
      encoding = tools.ffmpeg(args, { signal, timeoutMs: MINUTE });
      await encoding;
    };
    const { renderJobId } = await enqueue(command());
    const running = test.app.jobs.drain(['media.render']);
    while (!encoding) await new Promise((resolve) => setTimeout(resolve, 10));

    await renders.beforeApplicationShutdown();
    await expect(encoding).rejects.toThrow('The process ends');
    expect(existsSync(handler.started[0]!.directory)).toBe(false);
    await expect(row(renderJobId)).resolves.toMatchObject({
      status: 'QUEUED',
      attempts: 0,
      progressPct: 0,
      errorCode: null,
    });
    // This process does not take it again on its way out.
    await expect(running).resolves.toEqual({ completed: { 'media.render': 1 }, failed: [] });
    expect(handler.started).toHaveLength(1);
    expect(handler.lost).toEqual([]);

    handler.work = () => Promise.resolve();
    const next = await test.app.nest.select(MediaModule).get(ModuleRef).create(RenderService);
    await expect(test.app.jobs.waiting('media.render')).resolves.toEqual([{ renderJobId }]);
    await next.run(renderJobId, new AbortController().signal);
    await expect(row(renderJobId)).resolves.toMatchObject({ status: 'SUCCEEDED', attempts: 1 });
  });
});
