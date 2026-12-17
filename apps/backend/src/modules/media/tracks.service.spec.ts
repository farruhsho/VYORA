import type { TrackState } from '@platform/contracts';
import { randomUUID } from 'node:crypto';
import { AppConfig } from '../../config/app-config.service';
import { MediaTestApp, sha256, type TestEpisode } from './media.fixture-spec';
import type { TrackRef } from './media.types';
import { TracksService } from './tracks.service';

/** The rules of BR-1100 to BR-1104 on rows. Real packages are tested with the episode. */
describe('tracks', () => {
  let test: MediaTestApp;
  let tracks: TracksService;
  let episode: TestEpisode;
  let sourceAssetId: string;
  const cut = sha256('the cut');

  beforeAll(async () => {
    test = await MediaTestApp.start();
    tracks = test.app.get(TracksService);
  });
  afterAll(() => test?.close());
  beforeEach(async () => {
    episode = await test.episode();
    sourceAssetId = await addCut(cut, 1);
  });

  const addCut = async (contentHash: string, encodeVersion: number) => {
    const { prisma } = test.app;
    const file = await prisma.mediaAsset.create({
      data: {
        kind: 'VIDEO',
        status: 'READY',
        storageDriver: 'LOCAL',
        bucket: 'masters',
        objectKey: `test/${randomUUID()}`,
        contentSha256: contentHash,
        sizeBytes: 1n,
        mimeType: 'video/mp4',
      },
    });
    const { id } = await prisma.videoAsset.create({
      data: {
        episodeId: episode.id,
        encodeVersion,
        status: 'READY',
        streamDriver: 'LOCAL_HLS',
        sourceAssetId: file.id,
        storagePrefix: 'test',
        durationMs: 1000,
        contentHash,
        readyAt: test.app.clock.now(),
      },
    });
    await prisma.episode.update({ where: { id: episode.id }, data: { currentVideoAssetId: id } });
    return file.id;
  };
  const audio = async (
    languageCode: string,
    kind: 'ORIGINAL' | 'DUB',
    isDefault = false,
  ): Promise<TrackRef> => {
    const { trackId } = await test.inTransaction((tx) =>
      tracks.createVersion(tx, {
        type: 'AUDIO',
        episodeId: episode.id,
        videoAssetId: null,
        languageCode,
        kind,
        label: languageCode,
        sourceAssetId,
        contentHash: sha256(randomUUID()),
        isAiVoice: false,
        isDefault,
        localizationJobId: null,
      }),
    );
    return { type: 'AUDIO', id: trackId };
  };
  const person = () => ({ userId: episode.owner.user.id });
  const move = (track: TrackRef, to: TrackState) =>
    test.inTransaction((tx) => tracks.transition(tx, track, to, person()));
  /** A package as the encoder leaves it. */
  const packaged = async (track: TrackRef) => {
    await test.app.prisma.audioTrack.update({
      where: { id: track.id },
      data: { playlistPath: `e/x/a/${track.id}/index.m3u8` },
    });
    await move(track, 'IN_REVIEW');
  };
  const row = ({ id }: TrackRef) => test.app.prisma.audioTrack.findUniqueOrThrow({ where: { id } });

  it('number their versions without a gap when two people add one at the same time', async () => {
    const refs = await Promise.all([1, 2, 3].map(() => audio('ru', 'DUB')));
    const versions = await Promise.all(refs.map(async (ref) => (await row(ref)).version));
    expect(versions.sort()).toEqual([1, 2, 3]);
  });

  it('refuse a language that the platform does not have', async () => {
    await expect(audio('xx-XX', 'DUB')).rejects.toMatchObject({ code: 'LANGUAGE_NOT_SUPPORTED' });
  });

  it('move only along the allowed ways', async () => {
    const track = await audio('en-US', 'ORIGINAL');
    for (const to of ['APPROVED', 'PUBLISHED', 'UNPUBLISHED', 'CHANGES_REQUESTED'] as const) {
      await expect(move(track, to)).rejects.toMatchObject({ code: 'INVALID_STATE' });
    }
    await packaged(track);
    await move(track, 'CHANGES_REQUESTED');
    await expect(move(track, 'APPROVED')).rejects.toMatchObject({
      details: { currentState: 'CHANGES_REQUESTED' },
    });
    await move(track, 'IN_REVIEW');
    await move(track, 'APPROVED');
    expect(await row(track)).toMatchObject({ approvedById: episode.owner.user.id, autoApproved: false });
    await move(track, 'PUBLISHED');
    await move(track, 'UNPUBLISHED');
    expect((await tracks.published([episode.id])).size).toBe(0);
    await move(track, 'PUBLISHED');
    expect((await tracks.published([episode.id])).get(episode.id)?.audio).toHaveLength(1);
  });

  it('wait for the original language', async () => {
    const dub = await audio('ru', 'DUB');
    await packaged(dub);
    await move(dub, 'APPROVED');
    await expect(move(dub, 'PUBLISHED')).rejects.toMatchObject({
      details: { currentState: 'ORIGINAL_NOT_PUBLISHED' },
    });
    await packaged(await audio('en-US', 'ORIGINAL', true));
    await test.inTransaction((tx) => tracks.publishOriginal(tx, episode.id, null));
    await move(dub, 'PUBLISHED');
    expect((await row(dub)).state).toBe('PUBLISHED');
  });

  it('replace the version before them, and there is one default', async () => {
    const first = await audio('en-US', 'ORIGINAL', true);
    await packaged(first);
    await test.inTransaction((tx) => tracks.publishOriginal(tx, episode.id, null));
    const dub = await audio('ru', 'DUB', true);
    await packaged(dub);
    await move(dub, 'APPROVED');
    await move(dub, 'PUBLISHED');
    expect(await row(first)).toMatchObject({ state: 'PUBLISHED', isDefault: false });
    const second = await audio('en-US', 'ORIGINAL');
    await packaged(second);
    // Until it is published, viewers hear the first one.
    expect((await row(first)).state).toBe('PUBLISHED');
    await test.inTransaction((tx) => tracks.publishOriginal(tx, episode.id, episode.owner.user.id));
    expect((await row(first)).state).toBe('SUPERSEDED');
    expect((await row(second)).state).toBe('PUBLISHED');
    await expect(move(first, 'PUBLISHED')).rejects.toMatchObject({ code: 'INVALID_STATE' });
  });

  it('from a file of a test account never go live in production', async () => {
    const track = await audio('en-US', 'ORIGINAL');
    await packaged(track);
    await move(track, 'APPROVED');
    await test.app.prisma.mediaAsset.update({ where: { id: sourceAssetId }, data: { isTest: true } });
    const config = test.app.get(AppConfig);
    const read = config.get.bind(config);
    const production = jest
      .spyOn(config, 'get')
      .mockImplementation((key) => (key === 'NODE_ENV' ? 'production' : read(key)) as never);
    try {
      await expect(move(track, 'PUBLISHED')).rejects.toMatchObject({
        code: 'INVALID_STATE',
        details: { currentState: 'TEST_MEDIA' },
      });
      expect((await row(track)).state).toBe('APPROVED');
    } finally {
      production.mockRestore();
    }
    // Outside production, test files are what test accounts work with.
    await move(track, 'PUBLISHED');
    expect((await row(track)).state).toBe('PUBLISHED');
  });

  it('do not survive another cut', async () => {
    const original = await audio('en-US', 'ORIGINAL');
    await packaged(original);
    await move(original, 'APPROVED');
    await addCut(sha256('another cut'), 2);
    await expect(move(original, 'PUBLISHED')).rejects.toMatchObject({
      details: { currentState: 'MADE_FOR_ANOTHER_CUT' },
    });
  });
});
