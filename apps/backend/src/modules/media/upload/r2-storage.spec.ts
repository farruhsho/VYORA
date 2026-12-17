import { S3Client } from '@aws-sdk/client-s3';
import { routes, type CreateUploadRequest, type UploadKind } from '@platform/contracts';
import type { TestClient } from '../../../../test/harness';
import { AppConfig } from '../../../config/app-config.service';
import type { Env } from '../../../config/env';
import { R2Storage } from '../../../kernel/storage/r2.storage';
import { StorageService } from '../../../kernel/storage/storage.service';
import { Clips, ffprobe } from '../clips.fixture-spec';
import { MediaAssetsService } from '../media-assets.service';
import { MediaTestApp, fetchText, sha256, type TestEpisode } from '../media.fixture-spec';
import { FakeS3 } from './s3.fixture-spec';

const { media } = routes;
const PART = 8 * 1024 * 1024;
const KEYS = { accessKeyId: 'test-access-key', secretAccessKey: 'secret-of-this-test-only' };
const R2: Partial<Env> = {
  STORAGE_DRIVER: 'r2',
  R2_ACCOUNT_ID: 'test-account',
  R2_ACCESS_KEY_ID: KEYS.accessKeyId,
  R2_SECRET_ACCESS_KEY: KEYS.secretAccessKey,
  R2_BUCKET_QUARANTINE: 'app-quarantine',
  R2_BUCKET_MASTERS: 'app-masters',
  R2_BUCKET_MEDIA: 'app-media',
  R2_BUCKET_PUBLIC: 'app-public',
  R2_BUCKET_PRIVATE: 'app-private',
};

/**
 * The R2 driver of the application with every setting of production but the address: the client goes to an S3 server
 * on this machine instead of `<account>.r2.cloudflarestorage.com`.
 */
function r2On(s3: FakeS3, config: AppConfig): R2Storage {
  const settings = { get: (name: keyof Env) => R2[name] ?? config.get(name) } as AppConfig;
  const storage = new R2Storage(settings);
  const client = new S3Client({
    region: 'auto',
    endpoint: s3.url,
    forcePathStyle: true,
    credentials: KEYS,
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
  });
  Object.defineProperty(storage, 'client', { value: client });
  return storage;
}

describe('media on R2', () => {
  let s3: FakeS3;
  let test: MediaTestApp;
  let clips: Clips;
  let episode: TestEpisode;
  let masterId: string;

  beforeAll(async () => {
    s3 = await FakeS3.start(KEYS);
    clips = await Clips.open();
    test = await MediaTestApp.start({
      override: (builder) =>
        builder
          .overrideProvider(StorageService)
          .useFactory({ inject: [AppConfig], factory: (config: AppConfig) => r2On(s3, config) }),
    });
    const config = test.app.get(AppConfig);
    const original = config.get.bind(config);
    jest.spyOn(config, 'get').mockImplementation((key) => (R2[key] ?? original(key)) as never);
    episode = await test.episode();
  });
  afterAll(async () => {
    await test?.close();
    await clips?.close();
    await s3?.close();
  });

  /** What a browser does on R2: it asks for signed addresses and sends every part straight to storage. */
  async function sendSigned(
    client: TestClient,
    kind: UploadKind,
    content: Buffer,
    mimeType: CreateUploadRequest['mimeType'],
  ) {
    const session = await client.call(media.createUpload, {
      body: {
        kind,
        filename: 'file',
        mimeType,
        sizeBytes: content.length,
        sha256: sha256(content),
        projectId: episode.projectId,
        rights: { rightsType: 'OWNED_UPLOAD', territories: [] },
      },
    });
    const { uploadId, partCount, partSizeBytes } = session;
    const partNumbers = Array.from({ length: partCount }, (_, index) => index + 1);
    const { parts } = await client.call(media.createUploadPartUrls, {
      params: { uploadId },
      body: { partNumbers },
    });
    const sent: { partNumber: number; etag: string }[] = [];
    for (const { partNumber, url, headers } of parts) {
      const body = content.subarray((partNumber - 1) * partSizeBytes, partNumber * partSizeBytes);
      const response = await fetch(url, { method: 'PUT', headers, body });
      expect(response.status).toBe(200);
      sent.push({ partNumber, etag: response.headers.get('etag')! });
    }
    return { session, parts, sent };
  }

  it('takes a file in parts that go straight to storage over signed addresses', async () => {
    const { client } = episode.owner;
    const content = await clips.video({ seconds: 4, width: 1080, height: 1920, kbps: 24_000 });
    expect(content.length).toBeGreaterThan(PART);
    const { session, parts, sent } = await sendSigned(client, 'VIDEO', content, 'video/mp4');
    const { uploadId } = session;
    expect(session).toMatchObject({ transport: 'SIGNED_URL', partSizeBytes: PART, partCount: 2 });

    // Every address is signed for its storage, its part and its exact length.
    for (const { partNumber, url, headers } of parts) {
      const address = new URL(url);
      expect(address.origin).toBe(s3.url);
      expect(address.pathname).toBe(`/app-quarantine/u/${uploadId}`);
      expect(address.searchParams.get('partNumber')).toBe(String(partNumber));
      expect(address.searchParams.get('X-Amz-SignedHeaders')).toContain('content-length');
      const size = Math.min(PART, content.length - (partNumber - 1) * PART);
      expect(headers).toEqual({ 'Content-Length': String(size) });
    }
    // The server takes no bytes itself, and storage takes nothing that was not signed.
    const direct = await client.fail(media.uploadPart, {
      params: { uploadId, partNumber: 1 },
      rawBody: content.subarray(0, PART),
    });
    expect(direct).toMatchObject({
      code: 'INVALID_STATE',
      details: { currentState: 'TRANSPORT_SIGNED_URL' },
    });
    const longer = await fetch(parts[1]!.url, {
      method: 'PUT',
      body: Buffer.concat([content.subarray(PART), Buffer.from('more')]),
    });
    expect(longer.status).toBe(403);
    expect(await longer.text()).toContain('SignatureDoesNotMatch');

    // After a reload the page learns from storage which parts arrived.
    const resumed = await client.call(media.getUpload, { params: { uploadId } });
    expect(resumed.uploadedParts.map(({ partNumber }) => partNumber)).toEqual([1, 2]);

    await client.call(media.completeUpload, { params: { uploadId }, body: { parts: sent } });
    await test.app.jobs.drain(['media.scan']);
    const asset = await client.call(media.getAsset, { params: { assetId: uploadId } });
    expect(asset).toMatchObject({ status: 'READY', storageDriver: 'R2', width: 1080, height: 1920 });
    masterId = asset.id;

    const row = await test.app.prisma.mediaAsset.findUniqueOrThrow({ where: { id: uploadId } });
    expect(row).toMatchObject({ bucket: 'masters', contentSha256: sha256(content) });
    expect(sha256(s3.object('app-masters', row.objectKey)!)).toBe(sha256(content));
    expect(s3.keys('app-quarantine')).toEqual([]);
    expect(s3.openUploads()).toBe(0);
    const uploadedParts = s3.requests.filter(({ operation }) => operation === 'UploadPart');
    expect(
      uploadedParts.filter(({ bucket }) => bucket === 'app-quarantine').every((item) => item.isPresigned),
    ).toBe(true);

    // A private link goes to storage itself and names the file.
    const { url } = await client.call(media.createAssetAccessUrl, {
      params: { assetId: uploadId },
      body: { disposition: 'ATTACHMENT' },
    });
    expect(new URL(url).origin).toBe(s3.url);
    const download = await fetch(url);
    expect(download.headers.get('content-disposition')).toContain('attachment');
    expect(sha256(Buffer.from(await download.arrayBuffer()))).toBe(sha256(content));
  }, 120_000);

  it('packages the file into the same stream as on local disk', async () => {
    const { client } = episode.owner;
    await client.call(media.setEpisodeSource, {
      params: { episodeId: episode.id },
      body: { assetId: masterId },
    });
    await test.render();

    const { videoAssets } = await client.call(media.getEpisodeMedia, { params: { episodeId: episode.id } });
    expect(videoAssets).toMatchObject([{ status: 'READY', isCurrent: true }]);
    expect(videoAssets[0]!.renditions.map(({ height }) => height)).toEqual([1080, 720, 540, 360]);
    expect(s3.keys('app-media').filter((key) => key.endsWith('.m4s')).length).toBeGreaterThan(4);

    const { manifestUrl } = await test.stream(episode.id, { pv: true });
    expect(await fetchText(manifestUrl)).toContain('#EXT-X-STREAM-INF');
    const { programs } = await ffprobe<{ programs: unknown[] }>('-show_programs', manifestUrl);
    expect(programs).toHaveLength(4);
  }, 300_000);

  it('publishes pictures for viewers from the public bucket', async () => {
    const { client } = episode.owner;
    const { session, sent } = await sendSigned(client, 'IMAGE', await clips.picture(), 'image/png');
    await client.call(media.completeUpload, {
      params: { uploadId: session.uploadId },
      body: { parts: sent },
    });
    await test.app.jobs.drain(['media.scan']);

    const image = (await test.app.get(MediaAssetsService).images([session.uploadId])).get(session.uploadId)!;
    expect(image).toMatchObject({ width: 720, height: 1280 });
    const key = new URL(image.url).pathname.replace('/media/public/', '');
    expect(s3.object('app-public', key)).not.toBeNull();
    const response = await fetch(image.url.replace('http://localhost:4000', test.app.url));
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('image/webp');
  });
});
