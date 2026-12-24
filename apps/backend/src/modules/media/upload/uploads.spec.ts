import { UPLOAD_MAX_BYTES, routes, type UploadKind } from '@platform/contracts';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:net';
import type { AddressInfo } from 'node:net';
import type { SignedIn } from '../../../../test/harness';
import { AppConfig } from '../../../config/app-config.service';
import type { Env } from '../../../config/env';
import { StorageService } from '../../../kernel/storage/storage.service';
import { HOUR, MINUTE } from '../../../kernel/util/time';
import { Clips, captions, ffmpeg } from '../clips.fixture-spec';
import { MediaAssetsService } from '../media-assets.service';
import { MediaTestApp, fetchBytes, sha256, type UploadOptions } from '../media.fixture-spec';
import { pictureObject } from './intake.service';
import { MalwareScanner } from './malware-scanner';

const { media } = routes;
const PART = 8 * 1024 * 1024;
/** Any file with these bytes is a threat for the scanner of this test. */
const THREAT = Buffer.from('threat-of-this-test');

/** Speaks the protocol of clamd, so the real client is tested. Refuses streams over 100 MiB, the default of the daemon. */
function startScanner(): Promise<Server> {
  const server = createServer((socket) => {
    let waiting = Buffer.alloc(0);
    let command: string | null = null;
    let end = Buffer.alloc(0);
    let received = 0;
    let isThreat = false;
    socket.on('error', () => undefined);
    socket.on('data', (data: Buffer) => {
      waiting = Buffer.concat([waiting, data]);
      if (command === null) {
        command = waiting.subarray(0, waiting.indexOf(0)).toString();
        waiting = waiting.subarray(command.length + 1);
      }
      if (command === 'zVERSION') return socket.end('ClamAV 1.4.2/27850/Wed Dec 16 08:00:00 2026\0');
      while (waiting.length >= 4) {
        const length = waiting.readUInt32BE(0);
        if (length === 0) return socket.end(`stream: ${isThreat ? 'Test.Threat-1 FOUND' : 'OK'}\0`);
        if (waiting.length < 4 + length) return;
        const chunk = Buffer.concat([end, waiting.subarray(4, 4 + length)]);
        waiting = waiting.subarray(4 + length);
        received += length;
        if (received > 100 * 1024 * 1024) return socket.end('INSTREAM size limit exceeded. ERROR\0');
        isThreat ||= chunk.includes(THREAT);
        end = chunk.subarray(-THREAT.length);
      }
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

describe('uploads', () => {
  let test: MediaTestApp;
  let clips: Clips;
  let scanner: Server;
  let creator: SignedIn;
  const settings: Partial<Env> = { MALWARE_SCANNER: 'clamd' };

  beforeAll(async () => {
    clips = await Clips.open();
    scanner = await startScanner();
    settings.CLAMD_PORT = (scanner.address() as AddressInfo).port;
    test = await MediaTestApp.start();
    const config = test.app.get(AppConfig);
    const original = config.get.bind(config);
    jest.spyOn(config, 'get').mockImplementation((key) => (settings[key] ?? original(key)) as never);
    creator = await test.app.make.staff('creator');
  });
  afterAll(async () => {
    await test?.close();
    scanner?.close();
    await clips?.close();
  });

  const reject = async (kind: UploadKind, content: Buffer, options: UploadOptions = {}) => {
    const asset = await test.upload(creator.client, kind, content, options);
    expect(asset.status).toBe('REJECTED');
    const failed = asset.validation.filter(({ passed }) => !passed);
    // Opening and using it is refused as well, whatever the status in the list says.
    const { code } = await creator.client.fail(media.createAssetAccessUrl, {
      params: { assetId: asset.id },
      body: { disposition: 'INLINE' },
    });
    expect(code).toBe('FILE_QUARANTINED');
    return { asset, check: failed[0]?.check, message: failed[0]?.message, reasonOf: asset.id };
  };
  /** The cause that other modules were told. */
  const eventOf = async (assetId: string) =>
    (await test.heard()).rejected.find((event) => event.assetId === assetId)?.reason;

  describe('in parts', () => {
    it('stores a file that came in any order and after a pause', async () => {
      const { client } = creator;
      const content = await clips.video({ seconds: 4, width: 1080, height: 1920, kbps: 24_000 });
      expect(content.length).toBeGreaterThan(PART);
      const session = await test.create(client, 'VIDEO', content.length, { sha256: sha256(content) });
      const { uploadId } = session;
      expect(session).toMatchObject({ transport: 'API', partSizeBytes: PART, status: 'PENDING_UPLOAD' });
      const part = (partNumber: number) => content.subarray((partNumber - 1) * PART, partNumber * PART);
      for (let partNumber = session.partCount; partNumber > 1; partNumber--) {
        await client.call(media.uploadPart, { params: { uploadId, partNumber }, rawBody: part(partNumber) });
      }

      // The page was closed and opened again: the server says what is still missing.
      const { items } = await client.call(media.listUploads);
      const resumed = items.find((item) => item.uploadId === uploadId)!;
      expect(resumed.uploadedParts.map(({ partNumber }) => partNumber)).not.toContain(1);
      const parts = resumed.uploadedParts.map(({ partNumber, etag }) => ({ partNumber, etag }));
      const early = await client.fail(media.completeUpload, { params: { uploadId }, body: { parts } });
      expect(early).toMatchObject({
        code: 'UPLOAD_REJECTED',
        details: { reason: expect.stringContaining('Part 1') },
      });

      const first = await client.call(media.uploadPart, {
        params: { uploadId, partNumber: 1 },
        rawBody: part(1),
      });
      const all = [{ partNumber: 1, etag: first.etag }, ...parts];
      await client.call(media.completeUpload, { params: { uploadId }, body: { parts: all } });
      // A repeat after a lost answer changes nothing.
      await client.call(media.completeUpload, { params: { uploadId }, body: { parts: all } });
      expect(await test.app.jobs.waiting('media.scan')).toHaveLength(1);
      await test.app.jobs.drain(['media.scan']);

      const asset = await client.call(media.getAsset, { params: { assetId: uploadId } });
      expect(asset).toMatchObject({ status: 'READY', width: 1080, height: 1920, scanStatus: 'CLEAN' });
      const row = await test.app.prisma.mediaAsset.findUniqueOrThrow({ where: { id: uploadId } });
      expect(row).toMatchObject({ bucket: 'masters', contentSha256: sha256(content) });
      const { url } = await client.call(media.createAssetAccessUrl, {
        params: { assetId: uploadId },
        body: { disposition: 'ATTACHMENT' },
      });
      const here = url.replace(new URL(url).origin, test.app.url);
      expect(sha256(await fetchBytes(here))).toBe(sha256(content));
      // Nothing is left in quarantine.
      const storage = test.app.get(StorageService);
      expect(await storage.head({ bucket: 'quarantine', key: `u/${uploadId}` })).toBeNull();
      // The rights that were declared are on record before anybody can use the file.
      expect(asset.rights).toMatchObject({ rightsType: 'OWNED_UPLOAD', verifiedAt: null });
    });

    it('refuses parts of a wrong size and parts that do not exist', async () => {
      const { client } = creator;
      const { uploadId } = await test.create(client, 'VIDEO', 1000);
      const part = (partNumber: number, size: number) =>
        client.fail(media.uploadPart, { params: { uploadId, partNumber }, rawBody: Buffer.alloc(size) });
      expect((await part(1, 1001)).code).toBe('PAYLOAD_TOO_LARGE');
      expect((await part(1, 999)).code).toBe('VALIDATION_FAILED');
      expect((await part(2, 1000)).code).toBe('VALIDATION_FAILED');
      const session = await client.call(media.getUpload, { params: { uploadId } });
      expect(session.uploadedParts).toEqual([]);
    });

    it('refuses a file that is too large or of a type that its kind does not have', async () => {
      const { client } = creator;
      const body = { kind: 'IMAGE', filename: 'x', rights: { rightsType: 'OWNED_UPLOAD' } } as const;
      const tooLarge = { ...body, mimeType: 'image/png' as const, sizeBytes: UPLOAD_MAX_BYTES.IMAGE + 1 };
      expect((await client.fail(media.createUpload, { body: tooLarge })).code).toBe('VALIDATION_FAILED');
      const wrong = { ...body, mimeType: 'video/mp4' as const, sizeBytes: 10 };
      expect((await client.fail(media.createUpload, { body: wrong })).code).toBe('VALIDATION_FAILED');
    });

    it('removes an upload that was given up, and one that nobody finished', async () => {
      const { client } = creator;
      const storage = test.app.get(StorageService);
      const open = async () => {
        const { uploadId } = await test.create(client, 'SUBTITLE', 10);
        await client.call(media.uploadPart, {
          params: { uploadId, partNumber: 1 },
          rawBody: Buffer.alloc(10),
        });
        const { multipartUploadId } = await test.app.prisma.mediaAsset.findUniqueOrThrow({
          where: { id: uploadId },
        });
        return {
          uploadId,
          ref: { bucket: 'quarantine', key: `u/${uploadId}` } as const,
          multipartId: multipartUploadId!,
        };
      };
      const given = await open();
      const forgotten = await open();
      await client.call(media.abortUpload, { params: { uploadId: given.uploadId } });
      await client.call(media.abortUpload, { params: { uploadId: given.uploadId } });
      expect((await client.fail(media.getUpload, { params: { uploadId: given.uploadId } })).code).toBe(
        'GONE',
      );
      await test.app.jobs.drain(['media.purge']);
      await expect(storage.listParts(given.ref, given.multipartId)).rejects.toMatchObject({
        code: 'NOT_FOUND',
      });

      test.app.clock.advance(48 * HOUR);
      await test.app.jobs.runCron('media.sweep');
      await test.app.jobs.drain(['media.purge']);
      await expect(storage.listParts(forgotten.ref, forgotten.multipartId)).rejects.toMatchObject({
        code: 'NOT_FOUND',
      });
      const { status } = await test.app.prisma.mediaAsset.findUniqueOrThrow({
        where: { id: forgotten.uploadId },
      });
      expect(status).toBe('DELETED');
      creator = await test.app.make.signIn(creator.user, {}, true);
    });
  });

  describe('each bad file gets its own reason', () => {
    it('an archive with the name of a video', async () => {
      const zip = Buffer.concat([Buffer.from('PK\u0003\u0004\u0014\0', 'latin1'), randomBytes(2000)]);
      const { check, message, reasonOf } = await reject('VIDEO', zip, { filename: 'episode.mp4' });
      expect({ check, message }).toEqual({ check: 'type', message: expect.stringContaining('archive') });
      await expect(eventOf(reasonOf)).resolves.toBe('ARCHIVE');
    });

    it('an SVG picture', async () => {
      const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
      const { check, message, reasonOf } = await reject('IMAGE', svg, { filename: 'poster.png' });
      expect({ check, message }).toEqual({ check: 'type', message: expect.stringContaining('SVG') });
      await expect(eventOf(reasonOf)).resolves.toBe('SVG');
    });

    it('a video that was cut off, with its index at the end or at the front', async () => {
      for (const isStreamable of [false, true]) {
        const whole = await clips.video({ seconds: 4, isStreamable });
        const { message, reasonOf } = await reject(
          'VIDEO',
          whole.subarray(0, Math.floor(whole.length * 0.6)),
        );
        expect(message).toMatch(/(end|part) of the file is missing/);
        await expect(eventOf(reasonOf)).resolves.toBe('INCOMPLETE');
      }
    });

    it('a video whose sound ends long before its picture', async () => {
      const whole = await clips.save(await clips.video({ seconds: 4 }), 'mp4');
      const file = await clips.save(Buffer.alloc(0), 'mp4');
      await ffmpeg(
        ...['-v', 'error', '-i', whole, '-t', '1', '-i', whole],
        ...['-map', '0:v', '-map', '1:a', '-c', 'copy', file],
      );
      const { reasonOf } = await reject('VIDEO', await readFile(file));
      await expect(eventOf(reasonOf)).resolves.toBe('INCOMPLETE');
    });

    it('a wide video', async () => {
      const wide = await clips.video({ seconds: 1, width: 1280, height: 720 });
      const { check, message, reasonOf } = await reject('VIDEO', wide);
      expect({ check, message }).toEqual({
        check: 'aspect_ratio',
        message: expect.stringContaining('1280×720'),
      });
      await expect(eventOf(reasonOf)).resolves.toBe('NOT_VERTICAL');
    });

    it('a file that is not the one that was announced', async () => {
      const { reasonOf } = await reject('SUBTITLE', captions([[0, 1, 'Hello']]), {
        sha256: sha256('another file'),
      });
      await expect(eventOf(reasonOf)).resolves.toBe('HASH_MISMATCH');
    });

    it('subtitles with a time that nobody can read', async () => {
      const { message } = await reject('SUBTITLE', Buffer.from('WEBVTT\n\n0:1 --> 0:2\nHello\n'));
      expect(message).toContain('Line 3');
    });
  });

  describe('malware', () => {
    it('never becomes usable, and stays where the security center finds it', async () => {
      const { client } = creator;
      const infected = Buffer.concat([await clips.video({ seconds: 1 }), THREAT]);
      const { asset, reasonOf } = await reject('VIDEO', infected);
      expect(asset.scanStatus).toBe('INFECTED');
      await expect(eventOf(reasonOf)).resolves.toBe('INFECTED');
      await expect(
        test.app.prisma.uploadScan.findMany({ where: { assetId: asset.id } }),
      ).resolves.toMatchObject([
        { engine: 'clamd', engineVersion: 'ClamAV 1.4.2', verdict: 'INFECTED', threatName: 'Test.Threat-1' },
      ]);
      // A second delivery of the job, a later attempt and the assets of other modules change nothing.
      const { jobs } = test.app;
      await jobs.drain(['media.scan']);
      const assets = test.app.get(MediaAssetsService);
      await expect(assets.requireReady(asset.id)).rejects.toMatchObject({ code: 'FILE_QUARANTINED' });
      await expect(assets.signedReadUrl(asset.id, 60)).rejects.toMatchObject({ code: 'FILE_QUARANTINED' });
      const again = await client.call(media.getAsset, { params: { assetId: asset.id } });
      expect(again.status).toBe('REJECTED');
      const ref = { bucket: 'quarantine', key: `u/${asset.id}` } as const;
      expect(await test.app.get(StorageService).head(ref)).not.toBeNull();
    });

    it('is found in a file that is larger than the scanner takes at once, also on the seam', async () => {
      const scan = async (content: Buffer) => {
        const file = await clips.save(content, 'bin');
        const { signal } = new AbortController();
        return test.app.get(MalwareScanner).scan(file, content.length, signal);
      };
      const content = Buffer.alloc(110 * 1024 * 1024);
      await expect(scan(content)).resolves.toMatchObject({ verdict: 'CLEAN' });
      THREAT.copy(content, 96 * 1024 * 1024 - 7);
      await expect(scan(content)).resolves.toMatchObject({
        verdict: 'INFECTED',
        threatName: 'Test.Threat-1',
      });
    });

    it('is looked for again when the scanner does not answer, and the file stays closed without an answer', async () => {
      const port = settings.CLAMD_PORT;
      settings.CLAMD_PORT = 1;
      try {
        const asset = await test.upload(creator.client, 'SUBTITLE', captions([[0, 1, 'Hello']]));
        expect(asset).toMatchObject({ status: 'REJECTED', scanStatus: 'ERROR' });
        await expect(eventOf(asset.id)).resolves.toBe('SCANNER_UNAVAILABLE');
        expect(await test.app.prisma.uploadScan.count({ where: { assetId: asset.id } })).toBeGreaterThan(1);
      } finally {
        settings.CLAMD_PORT = port!;
      }
    });
  });

  describe('pictures', () => {
    it('are stored without metadata and shown to viewers in small sizes', async () => {
      const original = await clips.picture();
      expect(original.includes('home address')).toBe(true);
      const asset = await test.upload(creator.client, 'IMAGE', original);
      expect(asset).toMatchObject({ status: 'READY', width: 1080, height: 1920 });
      const url = await test.app.get(MediaAssetsService).signedReadUrl(asset.id, 60);
      const stored = await fetchBytes(url.replace(new URL(url).origin, test.app.url));
      expect(stored.includes('home address')).toBe(false);

      const images = await test.app.get(MediaAssetsService).images([asset.id, randomUUID()]);
      const image = images.get(asset.id)!;
      expect(images.size).toBe(1);
      expect(image).toMatchObject({
        width: 720,
        height: 1280,
        dominantColor: expect.stringMatching(/^#[0-9a-f]{6}$/),
      });
      const response = await fetch(image.url.replace('http://localhost:4000', test.app.url));
      expect(response.status).toBe(200);
      expect(response.headers.get('content-type')).toBe('image/webp');
      expect(response.headers.get('cache-control')).toContain('immutable');
    });

    it('leave out the one whose file is gone, and still show the others', async () => {
      const lost = await test.upload(creator.client, 'IMAGE', await clips.picture());
      const kept = await test.upload(creator.client, 'IMAGE', await clips.picture());
      await test.app.get(StorageService).delete(pictureObject('private', lost.id, 720));
      const images = await test.app.get(MediaAssetsService).images([lost.id, kept.id]);
      expect([...images.keys()]).toEqual([kept.id]);
    });

    it('carry the place of the face once somebody marked it', async () => {
      const asset = await test.upload(creator.client, 'IMAGE', await clips.picture());
      const assets = test.app.get(MediaAssetsService);
      expect(asset.focus).toBeNull();
      expect((await assets.images([asset.id])).get(asset.id)?.focus).toBeNull();

      const focus = { head: 0.12, brows: 0.2, lips: 0.31, chin: 0.36 };
      await test.app.prisma.mediaAsset.update({ where: { id: asset.id }, data: { focus } });
      await expect(
        creator.client.call(media.getAsset, { params: { assetId: asset.id } }),
      ).resolves.toMatchObject({
        focus,
      });
      expect((await assets.images([asset.id])).get(asset.id)?.focus).toEqual(focus);

      // The views read the mark as it is stored, because the database keeps only marks from the head down.
      const upsideDown = test.app.prisma.mediaAsset.update({
        where: { id: asset.id },
        data: { focus: { head: 0.4, chin: 0.2 } },
      });
      await expect(upsideDown).rejects.toThrow('ck_media_assets_focus');
    });

    it('are the only files with a place of the face', async () => {
      const asset = await test.upload(creator.client, 'SUBTITLE', captions([[0, 1, 'Hello']]));
      expect(asset).not.toHaveProperty('focus');
      const marked = test.app.prisma.mediaAsset.update({
        where: { id: asset.id },
        data: { focus: { head: 0.1 } },
      });
      await expect(marked).rejects.toThrow('ck_media_assets_focus');
    });
  });

  describe('files of other people', () => {
    it('look as if they did not exist', async () => {
      const mine = await test.episode();
      const other = await test.episode();
      const subtitles = captions([[0, 1, 'Hello']]);
      const inProject = await test.upload(mine.owner.client, 'SUBTITLE', subtitles, {
        projectId: mine.projectId,
      });
      const own = await test.upload(mine.owner.client, 'SUBTITLE', subtitles);
      const { client } = other.owner;
      for (const { id: assetId } of [inProject, own]) {
        const body = { disposition: 'INLINE' } as const;
        const rights = { rightsType: 'OWNED_UPLOAD' } as const;
        const answers = [
          await client.fail(media.getAsset, { params: { assetId } }),
          await client.fail(media.createAssetAccessUrl, { params: { assetId }, body }),
          await client.fail(media.setAssetRights, { params: { assetId }, body: rights }),
          await client.fail(media.getUpload, { params: { uploadId: assetId } }),
          await client.fail(media.addEpisodeSubtitleTrack, {
            params: { episodeId: other.id },
            body: {
              assetId,
              languageCode: 'en-US',
              kind: 'CAPTIONS',
              label: 'English',
              isMachineTranslated: false,
            },
          }),
        ];
        expect(answers.map(({ code }) => code)).toEqual(Array(answers.length).fill('NOT_FOUND'));
      }
      expect((await client.call(media.listAssets)).items).toEqual([]);
      expect((await client.fail(media.getEpisodeMedia, { params: { episodeId: mine.id } })).code).toBe(
        'NOT_FOUND',
      );
      const foreign = await client.fail(media.createUpload, {
        body: {
          kind: 'SUBTITLE',
          filename: 'x',
          mimeType: 'text/vtt',
          sizeBytes: 10,
          projectId: mine.projectId,
          rights: { rightsType: 'OWNED_UPLOAD' },
        },
      });
      expect(foreign.code).toBe('NOT_FOUND');
      // The same file is there for its owner and for staff who reach everything.
      const manager = await test.app.make.staff('content_manager');
      for (const person of [mine.owner, manager]) {
        await person.client.call(media.getAsset, { params: { assetId: own.id } });
      }
    });

    it('are not open to viewers at all', async () => {
      const viewer = await test.app.make.signedIn();
      expect((await viewer.client.fail(media.listAssets)).code).toBe('FORBIDDEN');
    });
  });

  it('checks a file again when its worker died', async () => {
    const assetId = await test.send(creator.client, 'SUBTITLE', captions([[0, 1, 'Hello']]));
    // The worker took the job and was killed in its last attempt.
    await test.app.prisma
      .$executeRaw`UPDATE pgboss.job SET state = 'failed' WHERE name = 'media.scan' AND state = 'created'`;
    const updatedAt = test.app.clock.now();
    await test.app.prisma.mediaAsset.update({
      where: { id: assetId },
      data: { status: 'VALIDATING', updatedAt },
    });
    await test.app.jobs.runCron('media.sweep');
    expect(await test.app.jobs.waiting('media.scan')).toEqual([]);
    test.app.clock.advance(HOUR + MINUTE);
    await test.app.jobs.runCron('media.sweep');
    await test.app.jobs.drain(['media.scan']);
    const { status } = await test.app.prisma.mediaAsset.findUniqueOrThrow({ where: { id: assetId } });
    expect(status).toBe('READY');
  });
});
