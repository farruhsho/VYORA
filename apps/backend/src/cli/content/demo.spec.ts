import { routes } from '@platform/contracts';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { TestApp } from '../../../test/harness';
import { AppConfig } from '../../config/app-config.service';
import { MediaTools } from '../../modules/media/ffmpeg/media-tools';
import { Clips, ffmpeg } from '../../modules/media/clips.fixture-spec';
import { DiscoveryModule } from '../../modules/discovery/discovery.module';
import { TracksService } from '../../modules/media/tracks.service';
import { EngagementModule } from '../../modules/engagement/engagement.module';
import { CONTENT_MODULES } from './content-cli.module';
import { DEMO_PRODUCER, DEMO_REVIEWER } from './demo-accounts';
import { DEMO_TITLES, DemoCatalogBuilder, type DemoTitle } from './demo-catalog';
import { readManifest } from './manifest';
import { importFolder, refuseProduction, type FolderResult } from './runner';

jest.setTimeout(400_000);

const { auth, catalog } = routes;
/** The catalogue of the plan, smaller: the same code makes the twelve episodes of the real run. */
const TITLES: DemoTitle[] = [
  { ...DEMO_TITLES[0]!, episodes: 3, freeEpisodeCount: 2, clipsPerEpisode: 1 },
  { ...DEMO_TITLES[2]!, clipsPerEpisode: 2 },
];

let app: TestApp;
let root: string;
let clips: Clips;
beforeAll(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'demo-'));
  clips = await Clips.open();
  await kit(path.join(root, 'kit'));
  await generatedClips(path.join(root, 'clips'));
  app = await TestApp.start({ imports: [...CONTENT_MODULES, EngagementModule, DiscoveryModule] });
});
afterAll(async () => {
  await app.close();
  await clips.close();
  await rm(root, { recursive: true, force: true });
});

/** The parts of the cinematic kit that the demo reads: five photos and the score. */
async function kit(folder: string): Promise<void> {
  await mkdir(path.join(folder, 'photos'), { recursive: true });
  await mkdir(path.join(folder, 'audio'), { recursive: true });
  for (let number = 1; number <= 5; number++)
    await ffmpeg(
      ...['-v', 'error', '-f', 'lavfi', '-i', `testsrc2=size=1088x1920`, '-frames:v', '1'],
      path.join(folder, 'photos', `photo_${number}.jpg`),
    );
  await writeFile(path.join(folder, 'audio', 'music.wav'), await clips.sound({ seconds: 44 }));
}

/** Like the folders of the lab: clips with and without sound, and two files the demo must leave out. */
async function generatedClips(folder: string): Promise<void> {
  const write = async (name: string, content: Buffer) => {
    await mkdir(path.dirname(path.join(folder, name)), { recursive: true });
    await writeFile(path.join(folder, name), content);
  };
  await write('a_mid/a_mid.mp4', await clips.video({ seconds: 2, width: 704, height: 1280 }));
  await write('b_talk/b_talk.mp4', await clips.video({ seconds: 3, width: 1080, height: 1920 }));
  await write('t480/t480.mp4', await clips.video({ seconds: 2, width: 480, height: 832, hasSound: false }));
  await write('wide/wide.mp4', await clips.video({ seconds: 2, width: 1280, height: 720 }));
  await write('still_move_photo_3.mp4', await clips.video({ seconds: 2, width: 1080, height: 1920 }));
}

async function demo(): Promise<FolderResult[]> {
  const builder = new DemoCatalogBuilder(app.get(MediaTools), () => undefined);
  const found = await builder.findClips([path.join(root, 'clips')]);
  const results: FolderResult[] = [];
  for (const { folder } of await builder.build(
    path.join(root, 'kit'),
    found,
    path.join(root, 'work'),
    TITLES,
  )) {
    const manifest = await readManifest(folder);
    results.push(
      await app.asSystem(() =>
        importFolder(app.nest, folder, manifest, { isDemo: true, log: () => undefined, pause: drain }),
      ),
    );
  }
  return results;
}

let idle = 0;
async function drain(): Promise<void> {
  const { completed, failed } = await app.jobs.drain();
  if (failed[0]) throw new Error(`${failed[0].queue}: ${failed[0].message.slice(-600)}`);
  idle = Object.keys(completed).length > 0 ? 0 : idle + 1;
  if (idle > 5) throw new Error('The import waits, but no job is left');
}

/** Everything a run can leave behind. */
const traces = () =>
  Promise.all([
    app.prisma.auditLog.count(),
    app.prisma.mediaAsset.count(),
    app.prisma.series.count(),
    app.prisma.episode.count(),
    app.prisma.gateApproval.count(),
    app.prisma.rightsChecklist.count(),
    app.prisma.user.count(),
    app.prisma.userRoleAssignment.count(),
  ]);

describe('the demo catalogue', () => {
  it('is refused in production, before anything is written', async () => {
    expect(() => refuseProduction('production', 'The demo catalogue')).toThrow('not made in production');
    const before = await traces();
    const config = app.get(AppConfig);
    const production = jest.spyOn(config, 'isProduction', 'get').mockReturnValue(true);
    try {
      await expect(demo()).rejects.toThrow('not made in production');
    } finally {
      production.mockRestore();
    }
    expect(await traces()).toEqual(before);
  });

  it('uses generated clips only', async () => {
    const found = await new DemoCatalogBuilder(app.get(MediaTools), () => undefined).findClips([
      path.join(root, 'clips'),
    ]);
    expect(found.map(({ file }) => path.basename(file))).toEqual(['a_mid.mp4', 'b_talk.mp4', 't480.mp4']);
    await expect(
      new DemoCatalogBuilder(app.get(MediaTools), () => undefined).build(
        path.join(root, 'kit'),
        [],
        path.join(root, 'empty'),
        TITLES,
      ),
    ).rejects.toThrow('never of stills with a camera move');
  });

  it('fills an empty catalogue with public test titles, and a second run changes nothing', async () => {
    expect(await app.prisma.series.count()).toBe(0);
    const first = await demo();
    expect(first.flatMap(({ remarks }) => remarks)).toEqual([]);
    expect(first.map(({ episodes }) => episodes.map(({ status }) => status))).toEqual([
      ['PUBLISHED', 'PUBLISHED', 'PUBLISHED'],
      ['PUBLISHED'],
    ]);
    const titles = await app.prisma.series.findMany({ orderBy: { slug: 'asc' } });
    expect(titles.map(({ slug, status, freeEpisodeCount }) => [slug, status, freeEpisodeCount])).toEqual([
      ['demo-name-on-the-will', 'PUBLISHED', 2],
      ['demo-rooftop-at-dusk', 'PUBLISHED', 0],
    ]);

    // Every file of the demo, the derived pictures and the packages included, is test material.
    const [{ real, all }] = await app.prisma.$queryRaw<{ real: number; all: number }[]>`
      SELECT count(*) FILTER (WHERE NOT is_test)::int AS real, count(*)::int AS all FROM media_assets`;
    expect(all).toBeGreaterThan(10);
    expect(real).toBe(0);
    // The timeline pictures and preview clips are made before the command ends, so closing it stops no render.
    expect(await app.prisma.renderJob.count({ where: { status: { in: ['QUEUED', 'RUNNING'] } } })).toBe(0);
    expect(await app.prisma.renderJob.count({ where: { kind: 'PREVIEW_CLIP', status: 'SUCCEEDED' } })).toBe(
      4,
    );
    const makers = await app.prisma.user.findMany({
      where: { email: { in: [DEMO_PRODUCER.email, DEMO_REVIEWER.email] } },
    });
    expect(makers.map(({ isTestAccount, passwordHash }) => [isTestAccount, passwordHash])).toEqual([
      [true, null],
      [true, null],
    ]);
    // The permissions are those of one run: no role stays behind that could publish or verify.
    expect(
      await app.prisma.userRoleAssignment.count({ where: { userId: { in: makers.map(({ id }) => id) } } }),
    ).toBe(0);
    // Two people decided: nobody approved their own work.
    const approvals = await app.prisma.gateApproval.findMany({
      where: { gate: { in: ['G6_RIGHTS', 'G8_PUBLICATION'] } },
    });
    const reviewer = makers.find(({ email }) => email === DEMO_REVIEWER.email)!;
    expect(approvals.length).toBe(8);
    expect(approvals.every(({ decidedById }) => decidedById === reviewer.id)).toBe(true);
    // The second language passed G7 by the reviewer, not by the producer, and is public (K-013).
    const others = await app.prisma.subtitleTrack.findMany({ where: { languageCode: 'ru' } });
    expect(others.length).toBe(4);
    expect(others.map(({ state, approvedById }) => [state, approvedById])).toEqual(
      others.map(() => ['PUBLISHED', reviewer.id]),
    );
    expect(
      await app.prisma.auditLog.count({ where: { action: 'localization.version.decide', actorUserId: reviewer.id } }),
    ).toBe(4);

    // A viewer sees it: two free episodes and the third behind its lock.
    const client = app.client({ countryCode: 'KG' });
    client.guestToken = (await client.call(auth.createGuestSession, { body: {} })).token;
    const series = await client.call(catalog.getSeries, {
      params: { slug: 'demo-name-on-the-will' },
      query: { locale: 'ru' },
    });
    expect(series.title).toBe('Демо: Имя в завещании');
    const { items } = await client.call(catalog.listEpisodes, { params: { seriesId: series.id }, query: {} });
    expect(items.map(({ number, access }) => [number, access.canWatch])).toEqual([
      [1, true],
      [2, true],
      [3, false],
    ]);

    const before = await traces();
    const again = await demo();
    expect(again.map(({ changes, published }) => [...changes, ...published])).toEqual([[], []]);
    expect(await traces()).toEqual(before);
  });

  it('takes new footage into its published titles', async () => {
    const cuts = async () =>
      new Map(
        (await app.prisma.episode.findMany()).map(({ id, currentVideoAssetId }) => [id, currentVideoAssetId]),
      );
    const before = await cuts();
    // The shoot delivers: its first shot comes before every older clip.
    await mkdir(path.join(root, 'clips', '0_shoot'), { recursive: true });
    await writeFile(
      path.join(root, 'clips', '0_shoot', 'e01_final.mp4'),
      await clips.video({ seconds: 2, width: 1080, height: 1920 }),
    );
    const renewed = await demo();
    expect(renewed.map(({ episodes }) => episodes.map(({ status, problems }) => [status, problems]))).toEqual(
      [
        [
          ['PUBLISHED', []],
          ['PUBLISHED', []],
          ['PUBLISHED', []],
        ],
        [['PUBLISHED', []]],
      ],
    );
    expect(renewed.map(({ remarks }) => remarks)).toEqual([[], []]);
    expect(renewed.flatMap(({ published }) => published)).toContain('Episode 1 is public');
    const after = await cuts();
    expect([...after].every(([id, cut]) => cut !== null && cut !== before.get(id))).toBe(true);

    // Viewers get the new cuts, with the sound and the subtitles of both languages.
    const tracks = await app.get(TracksService).published([...after.keys()]);
    const counts = [...after.keys()].map((id) => [
      tracks.get(id)?.audio.length,
      tracks.get(id)?.subtitles.length,
    ]);
    expect(counts).toEqual([...after.keys()].map(() => [1, 2]));
    const [{ real }] = await app.prisma.$queryRaw<{ real: number }[]>`
      SELECT count(*) FILTER (WHERE NOT is_test)::int AS real FROM media_assets`;
    expect(real).toBe(0);

    const settled = await traces();
    const again = await demo();
    expect(again.map(({ changes, published }) => [...changes, ...published])).toEqual([[], []]);
    expect(await traces()).toEqual(settled);
  });
});
