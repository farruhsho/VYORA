import type { RoleKey } from '@platform/contracts';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { TestApp } from '../../../test/harness';
import { CONTENT_MODULES } from './content-cli.module';
import { Desk } from './desk';
import { ImportFolder, MANIFEST } from './folder.fixture-spec';
import { ContentImporter } from './importer';
import { readManifest } from './manifest';

jest.setTimeout(180_000);

let app: TestApp;
let folder: ImportFolder;
beforeAll(async () => {
  folder = await ImportFolder.make();
  app = await TestApp.start({ imports: CONTENT_MODULES });
});
afterAll(async () => {
  await app.close();
  await folder.remove();
});

const staff = async (role: RoleKey) => (await app.make.staff(role)).user;
async function run(email: string, options: { renewsFootage?: boolean } = {}) {
  let idle = 0;
  const importer = new ContentImporter(await Desk.of(app.nest, email), {
    pause: async () => {
      const { completed, failed } = await app.jobs.drain();
      if (failed[0]) throw new Error(`${failed[0].queue}: ${failed[0].message.slice(-600)}`);
      idle = Object.keys(completed).length > 0 ? 0 : idle + 1;
      if (idle > 5) throw new Error('The import waits, but no job is left');
    },
    log: () => undefined,
    ...options,
  });
  return importer.run(folder.path, await readManifest(folder.path));
}
/** Everything that an import can leave behind. */
const traces = async () => {
  const { auditLog, mediaAsset, videoAsset, audioTrack, subtitleTrack, series, episode, copyrightRecord } =
    app.prisma;
  const tables = [
    auditLog,
    mediaAsset,
    videoAsset,
    audioTrack,
    subtitleTrack,
    series,
    episode,
    copyrightRecord,
  ];
  return Promise.all(tables.map((table) => (table as { count: () => Promise<number> }).count()));
};

describe('an import', () => {
  it('needs an account that may do it, and creates nothing without one', async () => {
    const before = await app.prisma.series.count();
    const moderator = await staff('moderator');
    const viewer = await app.make.user();
    await expect(run(moderator.email!)).rejects.toThrow('This account may not do');
    await expect(run(viewer.email!)).rejects.toThrow('has no staff role');
    await expect(run('nobody@example.test')).rejects.toThrow('There is no account');
    expect(await app.prisma.series.count()).toBe(before);
    expect(await app.prisma.mediaAsset.count()).toBe(0);
  });

  it('brings a folder to the publishing queue, and a second run changes nothing', async () => {
    const manager = await staff('content_manager');
    const result = await run(manager.email!);
    expect(result.episodes).toMatchObject([
      { number: 1, status: 'READY_FOR_REVIEW', problems: [] },
      { number: 2, status: 'READY_FOR_REVIEW', problems: [] },
    ]);

    const series = await app.prisma.series.findUniqueOrThrow({
      where: { slug: 'the-last-door' },
      include: { translations: true, genres: { include: { genre: true } }, episodes: true },
    });
    expect(series).toMatchObject({
      status: 'DRAFT',
      rating: 'AGE_13',
      aiDisclosure: { aiVideo: true, aiAudio: false, aiTranslation: true },
    });
    expect(series.posterAssetId).not.toBeNull();
    expect(series.coverAssetId).not.toBeNull();
    expect(series.translations.map(({ title }) => title).sort()).toEqual([
      'The Last Door',
      'Последняя дверь',
    ]);
    expect(series.genres.map(({ genre, isPrimary }) => [genre.slug, isPrimary])).toEqual(
      expect.arrayContaining([
        ['drama', true],
        ['thriller', false],
      ]),
    );
    expect(series.episodes.every(({ durationMs }) => (durationMs ?? 0) >= 2900)).toBe(true);

    // Prices and free episodes belong to the owner. This account gets the automatic number of BR-101 instead.
    expect(series.freeEpisodeCount).toBe(1);
    expect(result.remarks).toEqual([expect.stringContaining('the manifest says 2')]);

    const files = await app.prisma.mediaAsset.findMany({ where: { uploadedById: { not: null } } });
    expect(files).toHaveLength(8);
    expect(files.every(({ uploadedById, isTest }) => uploadedById === manager.id && !isTest)).toBe(true);
    // Pictures made from these files inherit the record, so only the uploads are counted.
    const uploaded = { rightsType: 'ORIGINAL_AI', mediaAsset: { uploadedById: manager.id } } as const;
    expect(await app.prisma.copyrightRecord.count({ where: uploaded })).toBe(8);
    // The producer confirms the rights, and the owner approves. A script does neither (G6, G8).
    expect(await app.prisma.rightsChecklist.count()).toBe(0);
    expect(await app.prisma.gateApproval.count({ where: { gate: { not: 'G5_AUTOMATED_QC' } } })).toBe(0);
    const entries = await app.prisma.auditLog.findMany({ where: { userAgent: 'cli:content' } });
    expect(entries.length).toBeGreaterThan(10);
    expect(
      entries.every(({ actorUserId, actorType }) => actorUserId === manager.id && actorType === 'STAFF'),
    ).toBe(true);
    expect(await app.prisma.session.count({ where: { userId: manager.id, userAgent: 'cli:content' } })).toBe(
      0,
    );

    const before = await traces();
    const again = await run(manager.email!);
    expect(again.changes).toEqual([]);
    expect(again.episodes.map(({ status }) => status)).toEqual(['READY_FOR_REVIEW', 'READY_FOR_REVIEW']);
    expect(await traces()).toEqual(before);
  });

  it('leaves new footage of a submitted episode to a person, and says so', async () => {
    const manager = await app.prisma.user.findFirstOrThrow({
      where: { roleAssignments: { some: { role: { key: 'content_manager' } } } },
    });
    const file = path.join(folder.path, 'e01/video.mp4');
    const delivered = await readFile(file);
    const before = await traces();
    await folder.video('e01/video.mp4', 5);
    try {
      const { changes, episodes, remarks } = await run(manager.email!);
      expect(changes).toEqual([]);
      expect(episodes.map(({ status }) => status)).toEqual(['READY_FOR_REVIEW', 'READY_FOR_REVIEW']);
      expect(remarks).toContain(
        'Episode 1 is READY_FOR_REVIEW, and the folder has another video for it. A producer replaces the video in the panel',
      );
      expect(await traces()).toEqual(before);
    } finally {
      await writeFile(file, delivered);
    }
  });

  it('continues a draft: adds what is new and corrects a licence', async () => {
    const manager = await app.prisma.user.findFirstOrThrow({
      where: { roleAssignments: { some: { role: { key: 'content_manager' } } } },
    });
    const second = await app.prisma.episode.findFirstOrThrow({
      where: { episodeNumber: 2, series: { slug: 'the-last-door' } },
    });
    await app.asSystem(() =>
      app.prisma.episode.update({ where: { id: second.id }, data: { status: 'DRAFT' } }),
    );
    const licence = { rightsType: 'LICENSED' as const, licensor: 'Example Films', licenseRef: 'EF-12' };
    await folder.write('e02/ky.vtt', 'WEBVTT\n\n00:00.000 --> 00:02.000\nКим бар?\n');
    await folder.manifest({
      ...MANIFEST,
      episodes: [
        MANIFEST.episodes[0],
        {
          ...MANIFEST.episodes[1],
          subtitles: [...MANIFEST.episodes[1]!.subtitles, { language: 'ky', file: 'e02/ky.vtt' }],
        },
      ],
      rights: {
        ...MANIFEST.rights,
        'e02/ky.vtt': { rightsType: 'ORIGINAL_AI' },
        'e02/video.mp4': licence,
      },
    });
    const { changes, episodes } = await run(manager.email!);
    expect(changes).toEqual([
      'Rights of e02/video.mp4',
      'File e02/ky.vtt',
      'Episode 2: subtitles ky',
      'Episode 2 waits for its review',
    ]);
    expect(episodes[1]).toMatchObject({ status: 'READY_FOR_REVIEW' });
    expect(await app.prisma.copyrightRecord.count({ where: licence })).toBe(1);
  });

  it('takes a new poster of the folder only for a demo, and an unchanged one never twice', async () => {
    const manager = await app.prisma.user.findFirstOrThrow({
      where: { roleAssignments: { some: { role: { key: 'content_manager' } } } },
    });
    const { slug } = MANIFEST.series;
    const pictures = () =>
      app.prisma.series.findUniqueOrThrow({
        where: { slug },
        select: { posterAssetId: true, coverAssetId: true },
      });
    const before = await pictures();
    const file = path.join(folder.path, 'poster.png');
    const delivered = await readFile(file);
    await writeFile(file, await readFile(path.join(folder.path, 'cover.png')));
    try {
      await run(manager.email!);
      expect(await pictures()).toEqual(before);

      const renewed = await run(manager.email!, { renewsFootage: true });
      expect(renewed.changes).toEqual(['Poster and cover']);
      expect(await pictures()).toEqual({
        posterAssetId: before.coverAssetId,
        coverAssetId: before.coverAssetId,
      });
      const again = await run(manager.email!, { renewsFootage: true });
      expect(again.changes).toEqual([]);
    } finally {
      await writeFile(file, delivered);
    }
  });

  it('refuses a broken file with the reason, and the owner sets the free episodes', async () => {
    const owner = await staff('owner');
    await folder.write('e02/video.mp4', 'this is not a video');
    await folder.manifest({ ...MANIFEST, series: { ...MANIFEST.series, slug: 'another-door' } });
    await expect(run(owner.email!)).rejects.toThrow('e02/video.mp4 was refused');
    const { freeEpisodeCount } = await app.prisma.series.findUniqueOrThrow({
      where: { slug: 'another-door' },
    });
    expect(freeEpisodeCount).toBe(2);
  });
});
