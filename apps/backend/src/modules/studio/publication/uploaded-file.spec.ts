import { routes, type UploadKind } from '@platform/contracts';
import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import type { UserActor } from '../../../kernel/context/actor';
import { ContextService } from '../../../kernel/context/request-context';
import { contentHash } from '../../../kernel/util/canonical-json';
import { CatalogReadService } from '../../catalog/catalog-read.service';
import { Clips, captions } from '../../media/clips.fixture-spec';
import { EpisodeMediaService } from '../../media/episode-media.service';
import { MediaAssetsService } from '../../media/media-assets.service';
import { UploadsService } from '../../media/upload/uploads.service';
import { UploadedEpisodes } from './uploaded-episode.fixture-spec';

const { admin } = routes;

/** Nothing here is prepared in the database: real files, real encodes and the measured quality check. */
describe('a real file', () => {
  let uploads: UploadedEpisodes;
  let clips: Clips;
  beforeAll(async () => {
    clips = await Clips.open();
    uploads = await UploadedEpisodes.start();
  });
  afterAll(async () => {
    await uploads?.app.close();
    await clips?.close();
  });

  /** Like a request of the creator, with a new idempotency key. */
  const asCreator = async <T>(work: (actor: UserActor) => Promise<T>): Promise<T> => {
    const { app, creator } = uploads;
    const actor = await app.asPerson(creator, () => Promise.resolve(app.get(ContextService).user()));
    const idempotency = { key: randomUUID(), requestHash: contentHash(randomUUID()) };
    return app.as(actor, () => work(actor), { idempotency });
  };

  /** Sends a file and waits for its check. Returns its id. */
  const send = async (kind: UploadKind, mimeType: 'video/mp4' | 'text/vtt', content: Buffer) => {
    const { app } = uploads;
    const id = await asCreator(async (actor) => {
      const { uploadId, partSizeBytes, partCount } = await app.get(MediaAssetsService).createUpload(actor, {
        kind,
        filename: 'file',
        mimeType,
        sizeBytes: content.length,
        rights: { rightsType: 'OWNED_UPLOAD', territories: [] },
      });
      const parts: { partNumber: number; etag: string }[] = [];
      for (let partNumber = 1; partNumber <= partCount; partNumber++) {
        const bytes = content.subarray((partNumber - 1) * partSizeBytes, partNumber * partSizeBytes);
        const stream = Readable.from([bytes]);
        const part = app.get(UploadsService).writePart(actor, uploadId, partNumber, stream, bytes.length);
        parts.push({ partNumber, etag: (await part).etag });
      }
      await app.get(MediaAssetsService).completeUpload(actor, uploadId, { parts });
      return uploadId;
    });
    await work('media.scan');
    return id;
  };
  const work = async (queue: 'media.scan' | 'media.render') => {
    const { failed } = await uploads.app.jobs.drain([queue]);
    expect(failed).toEqual([]);
  };
  const setCut = async (episodeId: string, picture: string) => {
    const assetId = await send(
      'VIDEO',
      'video/mp4',
      await clips.video({ seconds: 6, width: 1080, height: 1920, kbps: 8000, picture }),
    );
    await asCreator((actor) => uploads.app.get(EpisodeMediaService).setSource(actor, episodeId, assetId));
    await work('media.render');
    const languageCode = 'en-US';
    const file = captions([[0.5, 2, 'Who is calling?']]);
    const subtitles = await send('SUBTITLE', 'text/vtt', file);
    await asCreator((actor) =>
      uploads.app.get(EpisodeMediaService).addSubtitleTrack(actor, episodeId, {
        assetId: subtitles,
        languageCode,
        kind: 'CAPTIONS',
        label: 'English',
        isMachineTranslated: false,
      }),
    );
    await work('media.render');
    await uploads.settle();
  };

  it('goes from the upload to the viewers, and another master takes it offline', async () => {
    const { app, creator, manager } = uploads;
    const series = await uploads.series({ posterAssetId: await uploads.poster() });
    const { id: episodeId } = await creator.client.call(admin.createEpisode, {
      body: {
        seriesId: series.id,
        kind: 'EPISODE',
        seasonNumber: 1,
        episodeNumber: 1,
        title: 'The first call',
        isAiGenerated: false,
      },
    });
    const params = { episodeId };
    await setCut(episodeId, 'testsrc2');
    // The quality check decided gate G5 by itself.
    expect(await uploads.approvals(episodeId)).toEqual(['G5_AUTOMATED_QC']);
    await creator.client.call(admin.submitEpisode, { params });
    await uploads.verifyRights(episodeId);
    const { episode } = await uploads.publish(episodeId);
    expect(episode).toMatchObject({
      status: 'PUBLISHED',
      qcResult: 'PASS',
      audioLanguages: ['en-US'],
      subtitleLanguages: ['en-US'],
    });
    await manager.client.call(admin.publishSeries, { params: { seriesId: series.id } });
    const visible = async () =>
      (await app.get(CatalogReadService).episodesByIds([episodeId], 'en-US')).get(episodeId);
    expect(await visible()).toMatchObject({ id: episodeId, durationMs: 6000 });

    const before = await uploads.row(episodeId);
    // A still picture: the quality check finds that nothing moves.
    await setCut(episodeId, 'smptebars');
    const after = await uploads.row(episodeId);
    expect(after.currentVideoAssetId).not.toBe(before.currentVideoAssetId);
    expect(after.status).toBe('UNPUBLISHED');
    expect(await visible()).toBeUndefined();
    const decisions = await app.prisma.gateApproval.findMany({ where: { episodeId } });
    const old = decisions.filter(({ artifactId }) => artifactId === before.currentVideoAssetId);
    expect(old.map(({ gate }) => gate).sort()).toEqual(['G5_AUTOMATED_QC', 'G8_PUBLICATION']);
    expect(old.every(({ invalidatedAt }) => invalidatedAt !== null)).toBe(true);
    const frozen = await uploads.review(episodeId);
    expect(frozen.episode.qc?.checks.filter(({ result }) => result === 'FAIL')).toMatchObject([
      { check: 'video_frozen' },
    ]);
    const states = Object.fromEntries(frozen.gates.map(({ gate, state }) => [gate, state]));
    expect(states).toMatchObject({ G5_AUTOMATED_QC: 'REJECTED', G8_PUBLICATION: 'STALE' });
    expect(await creator.client.fail(admin.submitEpisode, { params })).toMatchObject({
      code: 'GATE_NOT_PASSED',
      details: { gate: 'G5_AUTOMATED_QC' },
    });

    // A good cut has its own check, and a person decides about it again.
    await setCut(episodeId, 'testsrc');
    await creator.client.call(admin.submitEpisode, { params });
    const again = await uploads.publish(episodeId);
    expect(again.episode).toMatchObject({ status: 'PUBLISHED', subtitleLanguages: ['en-US'] });
    expect(await visible()).toBeDefined();
  }, 600_000);
});
