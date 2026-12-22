import { routes } from '@platform/contracts';
import { readFile } from 'node:fs/promises';
import { StorageService } from '../../kernel/storage/storage.service';
import { Clips, ffmpeg } from './clips.fixture-spec';
import { MediaToolError } from './ffmpeg/media-tools';
import { MediaAssetsService } from './media-assets.service';
import { MediaTestApp, type TestEpisode } from './media.fixture-spec';
import { EpisodePictures } from './render/episode-pictures.service';
import { pictureObject } from './upload/intake.service';
import { readReport } from './upload/validation';

const { media } = routes;
const signal = new AbortController().signal;

jest.setTimeout(180_000);

describe('the picture of an episode that nobody gave one', () => {
  let test: MediaTestApp;
  let clips: Clips;
  let pictures: EpisodePictures;
  beforeAll(async () => {
    clips = await Clips.open();
    test = await MediaTestApp.start();
    pictures = test.app.get(EpisodePictures);
  });
  afterAll(async () => {
    await test?.close();
    await clips?.close();
  });

  /** Black for a second, red until the end of the first third, blue after it. */
  async function threeParts(seconds: number): Promise<Buffer> {
    const file = await clips.save(Buffer.alloc(0), 'mp4');
    const paint = (color: string, from: number, to: number) =>
      `drawbox=color=${color}:t=fill:enable='between(t,${from},${to})'`;
    await ffmpeg(
      ...['-v', 'error', '-f', 'lavfi', '-i', `testsrc2=size=720x1280:rate=30:duration=${seconds}`, '-vf'],
      [
        paint('black', 0, 1),
        paint('red@0.6', 1, seconds / 3),
        paint('blue@0.6', seconds / 3, seconds),
      ].join(),
      ...['-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', file],
    );
    return readFile(file);
  }
  const setSource = (episode: TestEpisode, assetId: string) =>
    episode.owner.client.call(media.setEpisodeSource, {
      params: { episodeId: episode.id },
      body: { assetId },
    });
  async function withVideo(
    content: Buffer,
  ): Promise<{ episode: TestEpisode; masterId: string; cut: string }> {
    const episode = await test.episode();
    const { id: masterId } = await test.upload(episode.owner.client, 'VIDEO', content);
    const { id: cut } = await setSource(episode, masterId);
    await test.render();
    return { episode, masterId, cut };
  }
  const posterOf = async ({ id }: TestEpisode) =>
    (await test.app.prisma.episode.findUniqueOrThrow({ where: { id } })).posterAssetId;
  const postersOf = ({ id }: TestEpisode) =>
    test.app.prisma.episodeAsset.findMany({
      where: { episodeId: id, role: 'POSTER' },
      orderBy: { createdAt: 'asc' },
      include: { asset: true },
    });
  /** Red, green and blue of the whole picture. */
  async function colorOf(assetId: string): Promise<[number, number, number]> {
    const row = await test.app.prisma.mediaAsset.findUniqueOrThrow({ where: { id: assetId } });
    const color = readReport(row.validationReport).facts.dominantColor!;
    return [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16)) as [number, number, number];
  }

  it('is a frame of its opening, with the rights of the video', async () => {
    const { episode, masterId, cut } = await withVideo(await threeParts(9));
    const posterId = (await posterOf(episode))!;
    const [poster] = await postersOf(episode);
    expect(poster).toMatchObject({ assetId: posterId, videoAssetId: cut, isCurrent: true });
    expect(poster!.asset).toMatchObject({
      kind: 'IMAGE',
      status: 'READY',
      mimeType: 'image/jpeg',
      width: 720,
      height: 1280,
      uploadedById: null,
      rightsType: 'OWNED_UPLOAD',
      isTest: false,
    });
    const rights = (assetId: string) =>
      test.app.prisma.copyrightRecord.findFirstOrThrow({
        where: { mediaAssetId: assetId },
        select: { rightsType: true, licensor: true, territories: true, startsAt: true, endsAt: true },
      });
    expect(await rights(posterId)).toEqual(await rights(masterId));
    // BR-114: not the black start, and nothing of what comes after the first third.
    const [red, , blue] = await colorOf(posterId);
    expect(red).toBeGreaterThan(1.5 * blue);
    expect(red).toBeGreaterThan(90);

    // It becomes public only when somebody is going to see it.
    const storage = test.app.get(StorageService);
    expect(await storage.head(pictureObject('private', posterId, 720))).not.toBeNull();
    expect(await storage.head(pictureObject('public', posterId, 720))).toBeNull();
    const shown = (await test.app.get(MediaAssetsService).images([posterId])).get(posterId);
    expect(shown).toMatchObject({ width: 720, height: 1280 });
    expect(await storage.head(pictureObject('public', posterId, 720))).not.toBeNull();
  });

  it('is taken once, also when two of them start at the same moment', async () => {
    const { episode, cut } = await withVideo(await clips.video({ hasSound: false }));
    const first = await posterOf(episode);
    expect(first).not.toBeNull();
    expect(await pictures.fill(cut, signal)).toBe('KEPT');
    expect(await posterOf(episode)).toBe(first);

    // As an episode of the time before this step existed.
    const { prisma } = test.app;
    await prisma.episodeAsset.deleteMany({ where: { episodeId: episode.id, role: 'POSTER' } });
    await prisma.episode.update({ where: { id: episode.id }, data: { posterAssetId: null } });
    expect((await pictures.gaps()).map(({ videoAssetId }) => videoAssetId)).toContain(cut);
    const deleted = jest.spyOn(test.app.get(StorageService), 'delete');
    const outcomes = await test.app.asSystem(() =>
      Promise.all([pictures.fill(cut, signal), pictures.fill(cut, signal)]),
    );
    expect(outcomes.sort()).toEqual(['KEPT', 'SET']);
    expect(await postersOf(episode)).toHaveLength(1);
    // What the slower one stored is gone again: the picture and its two small copies.
    expect(deleted).toHaveBeenCalledTimes(3);
    deleted.mockRestore();
    expect((await pictures.gaps()).map(({ videoAssetId }) => videoAssetId)).not.toContain(cut);
  });

  it('never replaces one that a person chose', async () => {
    const episode = await test.episode();
    const { client } = episode.owner;
    const params = { episodeId: episode.id };
    const chosen = await test.upload(client, 'IMAGE', await clips.picture());
    await client.call(media.setEpisodeFile, { params, body: { role: 'POSTER', assetId: chosen.id } });
    const { id: masterId } = await test.upload(client, 'VIDEO', await clips.video({ hasSound: false }));
    const { id: cut } = await setSource(episode, masterId);
    await test.render();
    expect(await posterOf(episode)).toBe(chosen.id);
    expect(await pictures.fill(cut, signal)).toBe('KEPT');
    expect(await postersOf(episode)).toHaveLength(1);

    // New footage does not change that either.
    const { id: other } = await test.upload(client, 'VIDEO', await clips.video({ picture: 'smptebars' }));
    await setSource(episode, other);
    await test.render();
    expect(await posterOf(episode)).toBe(chosen.id);
  });

  it('makes room for a picture that a person chooses later', async () => {
    const { episode, cut } = await withVideo(await clips.video({ hasSound: false }));
    const { client } = episode.owner;
    const chosen = await test.upload(client, 'IMAGE', await clips.picture());
    // In the language of the series, so it is the one of everybody.
    const body = { role: 'POSTER', assetId: chosen.id, languageCode: 'en-US' } as const;
    await client.call(media.setEpisodeFile, { params: { episodeId: episode.id }, body });
    expect(await posterOf(episode)).toBe(chosen.id);
    expect(
      (await postersOf(episode)).map(({ assetId, isCurrent }) => [assetId === chosen.id, isCurrent]),
    ).toEqual([
      [false, false],
      [true, true],
    ]);
    expect(await pictures.fill(cut, signal)).toBe('KEPT');
  });

  it('stays away when the opening is black', async () => {
    const { episode, cut } = await withVideo(await clips.video({ picture: 'color=black', hasSound: false }));
    expect(await posterOf(episode)).toBeNull();
    expect(await test.app.asSystem(() => pictures.fill(cut, signal))).toBe('NO_GOOD_FRAME');
    // The pictures of the timeline are there all the same.
    const sheets = { episodeId: episode.id, role: 'SPRITE_SHEET', isCurrent: true } as const;
    expect(await test.app.prisma.episodeAsset.count({ where: sheets })).toBe(1);
  });

  it('shows the footage that viewers get', async () => {
    const { episode, masterId } = await withVideo(await threeParts(6));
    const first = await posterOf(episode);
    const { client } = episode.owner;
    const { id: other } = await test.upload(client, 'VIDEO', await clips.video({ hasSound: false }));
    await setSource(episode, other);
    await test.render();
    const second = await posterOf(episode);
    expect(second).not.toBeNull();
    expect(second).not.toBe(first);

    // The earlier cut is back at once, and its picture with it.
    await setSource(episode, masterId);
    expect(await posterOf(episode)).toBe(first);
    expect((await postersOf(episode)).map(({ assetId, isCurrent }) => [assetId, isCurrent])).toEqual([
      [first, true],
      [second, false],
    ]);
  });

  it('goes with the footage also when the new one gives no picture', async () => {
    const { episode, masterId } = await withVideo(await clips.video({ hasSound: false }));
    const first = (await posterOf(episode))!;
    const { client } = episode.owner;
    const { prisma } = test.app;
    const black = await clips.video({ picture: 'color=black', hasSound: false });
    const { id: other } = await test.upload(client, 'VIDEO', black);
    const { id: cut } = await setSource(episode, other);
    // Viewers still get the first video until the second one is ready.
    expect(await posterOf(episode)).toBe(first);
    await test.render();
    const { currentVideoAssetId } = await prisma.episode.findUniqueOrThrow({ where: { id: episode.id } });
    expect(currentVideoAssetId).toBe(cut);
    expect(await posterOf(episode)).toBeNull();
    expect((await postersOf(episode)).map(({ isCurrent }) => isCurrent)).toEqual([false]);

    // An episode that was left like this before: the command puts it right.
    await prisma.episodeAsset.updateMany({
      where: { episodeId: episode.id, role: 'POSTER' },
      data: { isCurrent: true },
    });
    await prisma.episode.update({ where: { id: episode.id }, data: { posterAssetId: first } });
    expect(await test.app.asSystem(() => pictures.fill(cut, signal))).toBe('NO_GOOD_FRAME');
    expect(await posterOf(episode)).toBeNull();

    // The first video is back, and its picture with it.
    await setSource(episode, masterId);
    expect(await posterOf(episode)).toBe(first);
  });

  it('is gone before the next one is taken, so a failure there leaves no old picture', async () => {
    const { episode } = await withVideo(await clips.video({ hasSound: false }));
    const { id: other } = await test.upload(
      episode.owner.client,
      'VIDEO',
      await clips.video({ picture: 'smptebars', hasSound: false }),
    );
    await setSource(episode, other);
    const take = jest
      .spyOn(pictures, 'take')
      .mockRejectedValue(new MediaToolError('It broke for this test', ''));
    await test.render();
    expect(take).toHaveBeenCalled();
    take.mockRestore();
    expect(await posterOf(episode)).toBeNull();
  });

  it('is no file with a licence of its own, and goes when the video is taken down', async () => {
    const { episode, masterId } = await withVideo(await clips.video({ hasSound: false }));
    const posterId = (await posterOf(episode))!;
    const assets = test.app.get(MediaAssetsService);
    expect(await assets.ofEpisode(episode.id)).toEqual([masterId]);
    await assets.images([posterId]);

    await test.inTransaction((tx) => assets.remove(tx, masterId));
    await test.app.jobs.drain(['media.purge']);
    expect((await assets.images([posterId])).size).toBe(0);
    const storage = test.app.get(StorageService);
    for (const bucket of ['private', 'public'] as const)
      expect(await storage.head(pictureObject(bucket, posterId, 720))).toBeNull();
  });
});
