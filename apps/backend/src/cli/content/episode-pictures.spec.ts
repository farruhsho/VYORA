import { routes } from '@platform/contracts';
import { StorageService } from '../../kernel/storage/storage.service';
import { Clips } from '../../modules/media/clips.fixture-spec';
import { MediaTestApp, type TestEpisode } from '../../modules/media/media.fixture-spec';
import { objectOf } from '../../modules/media/upload/intake.service';
import { fillPictures, picturesReport } from './episode-pictures';

const { media } = routes;

jest.setTimeout(180_000);

describe('the command that gives episodes a picture', () => {
  let test: MediaTestApp;
  let clips: Clips;
  beforeAll(async () => {
    clips = await Clips.open();
    test = await MediaTestApp.start();
  });
  afterAll(async () => {
    await test?.close();
    await clips?.close();
  });

  const lines: string[] = [];
  const run = (options: { series?: string; isDryRun?: boolean } = {}) => {
    lines.length = 0;
    return test.app.asSystem(() =>
      fillPictures(test.app.nest, {
        isDryRun: false,
        signal: new AbortController().signal,
        log: (line) => lines.push(line),
        ...options,
      }),
    );
  };
  /** A finished episode as it was before the media worker took pictures. */
  async function old(picture: string): Promise<TestEpisode & { slug: string }> {
    const episode = await test.episode();
    const { client } = episode.owner;
    const { id } = await test.upload(client, 'VIDEO', await clips.video({ picture, hasSound: false }));
    await client.call(media.setEpisodeSource, { params: { episodeId: episode.id }, body: { assetId: id } });
    await test.render();
    const { prisma } = test.app;
    await prisma.episodeAsset.deleteMany({ where: { episodeId: episode.id, role: 'POSTER' } });
    await prisma.episode.update({ where: { id: episode.id }, data: { posterAssetId: null } });
    const { slug } = await prisma.series.findUniqueOrThrow({ where: { id: episode.seriesId } });
    return { ...episode, slug };
  }
  const posterOf = async ({ id }: TestEpisode) =>
    (await test.app.prisma.episode.findUniqueOrThrow({ where: { id } })).posterAssetId;

  it('fills what is missing, names what it could not do, and changes nothing the second time', async () => {
    // Without a video there is nothing to take a picture from.
    await test.episode();
    const [one, two, dark, broken] = [
      await old('testsrc2'),
      await old('smptebars'),
      await old('color=black'),
      await old('testsrc2'),
    ];
    const { source } = await test.app.prisma.videoAsset.findFirstOrThrow({
      where: { episodeId: broken.id },
      include: { source: true },
    });
    await test.app.get(StorageService).delete(objectOf(source));

    expect(await run({ isDryRun: true })).toMatchObject({ missing: 4, made: 0 });
    expect(await posterOf(one)).toBeNull();

    expect(await run({ series: one.slug })).toMatchObject({ missing: 1, made: 1 });
    const first = await posterOf(one);
    expect(first).not.toBeNull();
    expect(await posterOf(two)).toBeNull();

    const result = await run();
    expect(result).toEqual({
      missing: 3,
      made: 1,
      withoutGoodFrame: [`${dark.slug}, episode 1`],
      failed: [`${broken.slug}, episode 1`],
    });
    expect(lines).toHaveLength(3);
    expect(picturesReport(result)).toContain('3 episodes without a picture, 1 made');

    const second = await posterOf(two);
    expect(await run()).toMatchObject({ missing: 2, made: 0 });
    expect([await posterOf(one), await posterOf(two)]).toEqual([first, second]);
    expect(await test.app.prisma.episodeAsset.count({ where: { role: 'POSTER' } })).toBe(2);
  });

  it('refuses a title that does not exist', async () => {
    await expect(run({ series: 'no-such-title' })).rejects.toThrow('There is no title');
  });
});
