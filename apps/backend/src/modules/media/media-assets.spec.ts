import { routes } from '@platform/contracts';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { AppConfig } from '../../config/app-config.service';
import type { Env } from '../../config/env';
import { StorageService } from '../../kernel/storage/storage.service';
import { Clips, captions, ffmpeg } from './clips.fixture-spec';
import { HOUR } from '../../kernel/util/time';
import { MediaToolError, MediaToolTimeout, MediaTools } from './ffmpeg/media-tools';
import { MediaAssetsService, type GeneratedFile } from './media-assets.service';
import { MediaTestApp } from './media.fixture-spec';
import { QcService } from './qc.service';
import { FileInspector } from './upload/inspector';

const { media } = routes;

describe('stored files', () => {
  let test: MediaTestApp;
  let clips: Clips;
  let assets: MediaAssetsService;
  const settings: Partial<Env> = {};

  beforeAll(async () => {
    clips = await Clips.open();
    test = await MediaTestApp.start();
    assets = test.app.get(MediaAssetsService);
    const config = test.app.get(AppConfig);
    const original = config.get.bind(config);
    jest.spyOn(config, 'get').mockImplementation((key) => (settings[key] ?? original(key)) as never);
  });
  afterEach(() => {
    for (const key of Object.keys(settings) as (keyof Env)[]) delete settings[key];
  });
  afterAll(async () => {
    await test?.close();
    await clips?.close();
  });

  describe('that a model made', () => {
    const { signal } = new AbortController();
    const bringIn = (
      file: Pick<GeneratedFile, 'id' | 'bytes'> & { kind?: 'VIDEO' | 'IMAGE' },
      isLastAttempt: boolean,
    ) =>
      test.app.asSystem(() =>
        assets.importGenerated(
          { allowedHosts: [], kind: 'VIDEO', projectId: null, isTest: true, ...file },
          { isLastAttempt, signal },
        ),
      );
    const importBytes = (bytes: Buffer, kind: 'VIDEO' | 'IMAGE' = 'VIDEO') =>
      bringIn({ id: randomUUID(), bytes: () => Promise.resolve(bytes), kind }, true);

    it('pass the same checks and are recorded as own work', async () => {
      // A model may answer in another shape: the assembly crops it.
      const view = await importBytes(await clips.video({ seconds: 2, width: 640, height: 480 }));
      expect(view).toMatchObject({ status: 'READY', kind: 'VIDEO', width: 640, isTest: true });
      const record = await test.app.prisma.copyrightRecord.findFirst({ where: { mediaAssetId: view.id } });
      expect(record).toMatchObject({ rightsType: 'ORIGINAL_AI', createdById: null });
      await expect(assets.requireReady(view.id)).resolves.toMatchObject({ id: view.id });
    });

    it('are refused when they are damaged or something else', async () => {
      const video = await clips.video({ seconds: 2 });
      await expect(importBytes(video.subarray(0, video.length / 2))).rejects.toMatchObject({
        code: 'UPLOAD_REJECTED',
        details: { reason: expect.stringContaining('missing') },
      });
      await expect(importBytes(Buffer.from('<html>'))).rejects.toMatchObject({ code: 'UPLOAD_REJECTED' });
      await expect(importBytes(video, 'IMAGE')).rejects.toMatchObject({ code: 'UPLOAD_REJECTED' });
    });

    it('may have a sound track that ends long before the picture, or after it', async () => {
      const whole = await clips.save(await clips.video({ seconds: 2, width: 360, height: 640 }), 'mp4');
      const cut = async (picture: string, sound: string) => {
        const file = await clips.save(Buffer.alloc(0), 'mp4');
        await ffmpeg(
          ...['-v', 'error', '-t', picture, '-i', whole, '-t', sound, '-i', whole],
          ...['-map', '0:v', '-map', '1:a', '-c', 'copy', file],
        );
        return readFile(file);
      };
      const short = await cut('2', '0.8');
      await expect(importBytes(short)).resolves.toMatchObject({ status: 'READY', durationMs: 2000 });
      await expect(importBytes(await cut('0.8', '2'))).resolves.toMatchObject({ status: 'READY' });
      // A file that was cut off is still found.
      await expect(importBytes(short.subarray(0, short.length / 2))).rejects.toMatchObject({
        code: 'UPLOAD_REJECTED',
      });
    });

    it('are downloaded under a name that a phone can open', async () => {
      const { client } = await test.app.make.staff('owner');
      const nameOf = async (assetId: string) => {
        const { url } = await client.call(media.createAssetAccessUrl, {
          params: { assetId },
          body: { disposition: 'ATTACHMENT' },
        });
        const response = await fetch(url.replace(/^https?:\/\/[^/]+/, test.app.url));
        await response.arrayBuffer();
        return response.headers.get('content-disposition');
      };
      const video = await importBytes(await clips.video({ seconds: 1, width: 360, height: 640 }));
      expect(await nameOf(video.id)).toContain(`dastovia-${video.id.slice(-8)}.mp4`);
      const picture = await importBytes(await clips.picture({ width: 90, height: 160 }), 'IMAGE');
      expect(await nameOf(picture.id)).toContain(`dastovia-${picture.id.slice(-8)}.png`);
    });

    it('are fetched once, however often this computer fails to check them', async () => {
      const { prisma, clock, jobs } = test.app;
      const video = await clips.video({ seconds: 1, width: 360, height: 640 });
      const file = { id: randomUUID(), bytes: jest.fn(() => Promise.resolve(video)) };
      const noMemory = jest
        .spyOn(test.app.get(MediaTools), 'ffmpeg')
        .mockRejectedValue(new MediaToolError('ffmpeg failed', 'Cannot allocate memory'));
      await expect(bringIn(file, false)).rejects.toThrow('ffmpeg failed');
      // Only the import may give a take up, so the sweep of forgotten uploads leaves it alone.
      clock.advance(2 * HOUR);
      await jobs.runCron('media.sweep');
      await jobs.drain(['media.scan']);
      await expect(bringIn(file, false)).rejects.toThrow('ffmpeg failed');
      await expect(prisma.mediaAsset.findUniqueOrThrow({ where: { id: file.id } })).resolves.toMatchObject({
        status: 'VALIDATING',
      });
      noMemory.mockRestore();

      await expect(bringIn(file, false)).resolves.toMatchObject({ id: file.id, status: 'READY' });
      // An answer that got lost is given again.
      await expect(bringIn(file, false)).resolves.toMatchObject({ id: file.id, status: 'READY' });
      expect(file.bytes).toHaveBeenCalledTimes(1);
      expect(await prisma.copyrightRecord.count({ where: { mediaAssetId: file.id } })).toBe(1);
    });

    it('are fetched again when the first copy got lost, and refused when nobody will try again', async () => {
      const [first, second] = [
        await clips.video({ seconds: 1, width: 360, height: 640 }),
        await clips.video({ seconds: 2, width: 360, height: 640 }),
      ];
      const file = {
        id: randomUUID(),
        bytes: jest.fn().mockResolvedValueOnce(first).mockResolvedValue(second),
      };
      const noDisk = jest
        .spyOn(test.app.get(MediaTools), 'ffmpeg')
        .mockRejectedValue(new MediaToolError('ffmpeg failed', 'No space left on device'));
      await expect(bringIn(file, false)).rejects.toThrow('ffmpeg failed');
      await test.app.get(StorageService).delete({ bucket: 'quarantine', key: `g/${file.id}` });
      await expect(bringIn(file, true)).rejects.toMatchObject({ code: 'UPLOAD_REJECTED' });
      expect(file.bytes).toHaveBeenCalledTimes(2);
      noDisk.mockRestore();
      // The answer stays the same, and nothing is left in quarantine.
      await expect(bringIn(file, false)).rejects.toMatchObject({ code: 'UPLOAD_REJECTED' });
      const left = await test.app.get(StorageService).head({ bucket: 'quarantine', key: `g/${file.id}` });
      expect(left).toBeNull();
    });

    it('are not called damaged when this computer is full or too slow', async () => {
      const file = await clips.save(await clips.video({ seconds: 1, width: 360, height: 640 }), 'mp4');
      const input = { file, directory: path.dirname(file), mimeType: 'video/mp4', kind: 'VIDEO' } as const;
      const inspect = (isUpload: boolean) =>
        test.app.get(FileInspector).inspect({ ...input, isUpload }, [], signal);
      const tools = test.app.get(MediaTools);
      const tooSlow = new MediaToolTimeout('ffmpeg ran longer than 8 minutes', '');
      for (const [error, name, isUpload] of [
        [new MediaToolError('ffmpeg failed', 'Cannot allocate memory'), 'MediaToolError', false],
        [new MediaToolError('ffmpeg failed', 'No space left on device'), 'MediaToolError', false],
        [new MediaToolError('ffmpeg failed', 'Invalid data found'), 'FileRejected', false],
        [tooSlow, 'MediaToolError', false],
        // A person can send a file that is too heavy for us.
        [tooSlow, 'FileRejected', true],
      ] as const) {
        const spy = jest.spyOn(tools, 'ffmpeg').mockRejectedValue(error);
        await expect(inspect(isUpload)).rejects.toMatchObject({ name });
        spy.mockRestore();
      }
    });
  });

  it('can be found by kind, project and use, page by page', async () => {
    const { id: episodeId, projectId, owner } = await test.episode();
    const { client } = owner;
    const ids: string[] = [];
    for (const name of ['one', 'two', 'three']) {
      test.app.clock.advance(1000);
      const file = captions([[0, 1, name.repeat(ids.length + 1)]]);
      const asset = await test.upload(client, 'SUBTITLE', file, { projectId, filename: `${name}.vtt` });
      ids.push(asset.id);
    }
    const poster = await test.upload(client, 'IMAGE', await clips.picture({ width: 360, height: 640 }));
    const list = async (query: object) =>
      (await client.call(media.listAssets, { query: { limit: 50, ...query } })).items.map(({ id }) => id);

    expect(await list({ projectId })).toEqual([...ids].reverse());
    expect(await list({ projectId, sort: 'sizeBytes' })).toEqual(ids);
    expect(await list({ kind: 'IMAGE' })).toEqual([poster.id]);
    expect(await list({ q: 'TWO' })).toEqual([ids[1]]);
    const first = await client.call(media.listAssets, { query: { projectId, limit: 2 } });
    expect(first.items).toHaveLength(2);
    const next = { projectId, limit: 2, cursor: first.nextCursor! };
    const second = await client.call(media.listAssets, { query: next });
    expect(second).toMatchObject({ items: [{ id: ids[0] }], nextCursor: null });

    await client.call(media.setEpisodeFile, {
      params: { episodeId },
      body: { role: 'POSTER', assetId: poster.id },
    });
    expect(await list({ episodeId })).toEqual([poster.id]);
    expect(await list({ orphaned: 'true' })).not.toContain(poster.id);
    const { uses, thumbnailUrl } = await client.call(media.getAsset, { params: { assetId: poster.id } });
    expect(uses.map(({ entityType, role }) => [entityType, role])).toEqual([['EPISODE', 'POSTER']]);
    expect(thumbnailUrl).not.toBeNull();
  });

  it('do not ask for part addresses when the server takes the bytes itself', async () => {
    const { client } = await test.app.make.staff('creator');
    const { uploadId } = await test.create(client, 'SUBTITLE', 10);
    const answer = await client.fail(media.createUploadPartUrls, {
      params: { uploadId },
      body: { partNumbers: [1] },
    });
    expect(answer).toMatchObject({ code: 'INVALID_STATE', details: { currentState: 'TRANSPORT_API' } });
  });

  it('accept a video that a phone filmed upright', async () => {
    const { client } = await test.app.make.staff('creator');
    // Phones store the picture lying on its side, with a note that turns it.
    const asset = await test.upload(client, 'VIDEO', await clips.turned());
    expect(asset).toMatchObject({ status: 'READY', width: 720, height: 1280 });
  });

  it('wait for their configuration when Cloudflare Stream is chosen', async () => {
    const { id: episodeId, owner } = await test.episode();
    const video = await test.upload(owner.client, 'VIDEO', await clips.video({ seconds: 1 }));
    settings.STREAM_DRIVER = 'cloudflare-stream';
    const answer = await owner.client.fail(media.setEpisodeSource, {
      params: { episodeId },
      body: { assetId: video.id },
    });
    expect(answer).toMatchObject({
      code: 'INTEGRATION_AWAITING_CONFIGURATION',
      details: { integration: 'cloudflare-stream' },
    });
  });

  it('of a test account never go live in production', async () => {
    const { id: episodeId, owner } = await test.episode();
    const { client } = owner;
    const video = await test.upload(client, 'VIDEO', await clips.video({ seconds: 2 }));
    const small = await test.upload(
      client,
      'VIDEO',
      await clips.video({ seconds: 1, width: 360, height: 640 }),
    );
    const params = { episodeId };
    const refused = await client.fail(media.setEpisodeSource, { params, body: { assetId: small.id } });
    expect(refused).toMatchObject({
      code: 'UPLOAD_REJECTED',
      details: { reason: expect.stringContaining('720') },
    });
    await client.call(media.setEpisodeSource, { params, body: { assetId: video.id } });
    await test.render();
    await test.app.prisma.mediaAsset.update({ where: { id: video.id }, data: { isTest: true } });
    const codes = async () => {
      const blockers = await test.inTransaction((tx) =>
        test.app.get(QcService).publicationBlockers(tx, episodeId),
      );
      return blockers.map(({ code }) => code);
    };
    expect(await codes()).not.toContain('TEST_MEDIA');
    settings.NODE_ENV = 'production';
    expect(await codes()).toContain('TEST_MEDIA');

    // Every other file that viewers could get counts as well: a poster, and a dub that an approval could publish.
    const mark = (id: string, isTest: boolean) =>
      test.app.prisma.mediaAsset.update({ where: { id }, data: { isTest } });
    await mark(video.id, false);
    expect(await codes()).not.toContain('TEST_MEDIA');
    delete settings.NODE_ENV;
    const poster = await test.upload(client, 'IMAGE', await clips.picture());
    const sound = await test.upload(client, 'AUDIO', await clips.sound({ seconds: 2 }));
    await mark(poster.id, true);
    await client.call(media.setEpisodeFile, { params, body: { role: 'POSTER', assetId: poster.id } });
    settings.NODE_ENV = 'production';
    expect(await codes()).toContain('TEST_MEDIA');
    await mark(poster.id, false);
    expect(await codes()).not.toContain('TEST_MEDIA');
    // A poster that the catalog set by itself.
    await mark(poster.id, true);
    await test.app.prisma.episodeAsset.updateMany({
      where: { episodeId, role: 'POSTER' },
      data: { isCurrent: false },
    });
    expect(await codes()).toContain('TEST_MEDIA');
    await mark(poster.id, false);

    delete settings.NODE_ENV;
    await mark(sound.id, true);
    const body = {
      assetId: sound.id,
      languageCode: 'ru',
      kind: 'DUB',
      label: 'Русский',
      isAiVoice: false,
    } as const;
    await client.call(media.addEpisodeAudioTrack, { params, body });
    await test.render();
    const { audioTracks } = await client.call(media.getEpisodeMedia, { params });
    expect(audioTracks.find(({ kind }) => kind === 'DUB')?.state).toBe('IN_REVIEW');
    settings.NODE_ENV = 'production';
    expect(await codes()).toContain('TEST_MEDIA');
  }, 180_000);
});
