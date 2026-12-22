import { routes } from '@platform/contracts';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { TestApp } from '../../../test/harness';
import { StorageService } from '../../kernel/storage/storage.service';
import {
  actorOf,
  givePlan,
  makeTitle,
  makeTracks,
  type TestEpisode,
  type TestTitle,
} from '../access/titles.fixture-spec';
import { ffmpeg, ffprobe } from '../media/clips.fixture-spec';
import { hlsOutput } from '../media/render/hls-package';
import { UsersService } from '../users/users.service';
import {
  DOWNLOAD_ACTION,
  DOWNLOADS_PER_DAY,
  DownloadsService,
  fileNameOf,
  pictureFor,
} from './downloads.service';
import { PlaybackModule } from './playback.module';
import { DOWNLOAD_WATERMARK } from './watermark';

jest.setTimeout(180_000);

const { playback } = routes;
const HEIGHTS = [1080, 720, 540, 360];
let app: TestApp;
let title: TestTitle;
let free: TestEpisode;
let locked: TestEpisode;
let work: string;

/** A real fMP4 package in the storage at the paths the fixture rows name, so the remux has something to join. */
async function packageOf(episode: TestEpisode): Promise<void> {
  const storage = app.get(StorageService);
  const put = async (folder: string, prefix: string) => {
    for (const name of await readdir(folder))
      await storage.put(
        { bucket: 'media', key: `${prefix}/${name}` },
        await readFile(path.join(folder, name)),
        {
          contentType: name.endsWith('.m3u8') ? 'application/vnd.apple.mpegurl' : 'video/mp4',
        },
      );
  };
  for (const height of HEIGHTS)
    await put(path.join(work, 'v'), `e/${episode.id}/v/${episode.videoId}/${height}`);
  const tracks = await app.prisma.audioTrack.findMany({ where: { episodeId: episode.id } });
  for (const track of tracks) await put(path.join(work, 'a'), track.playlistPath!.replace('/index.m3u8', ''));
}

beforeAll(async () => {
  app = await TestApp.start({ imports: [PlaybackModule] });
  title = await makeTitle(app, { episodes: 12 });
  [free, locked] = [title.episodes[0]!, title.episodes[10]!];
  work = await mkdtemp(path.join(tmpdir(), 'downloads-'));
  const [video, audio] = [path.join(work, 'v'), path.join(work, 'a')];
  await mkdir(video, { recursive: true });
  await mkdir(audio, { recursive: true });
  await ffmpeg(
    ...['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=180x320:rate=24', '-t', '5'],
    ...['-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-g', '24', '-an'],
    ...hlsOutput(video.replaceAll('\\', '/')),
  );
  await ffmpeg(
    ...['-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=330:sample_rate=48000', '-t', '5'],
    ...['-c:a', 'aac', '-ac', '2'],
    ...hlsOutput(audio.replaceAll('\\', '/')),
  );
  for (const episode of [free, locked]) {
    await makeTracks(app, episode, { audio: ['en-US', 'ru'] });
    await packageOf(episode);
  }
});
afterAll(async () => {
  await app.close();
  await rm(work, { recursive: true, force: true });
});

const route = ({ id }: TestEpisode, body = {}) => ({ params: { episodeId: id }, body });

describe('VIP downloads', () => {
  it('are refused to guests, to plans without downloads, and to real viewers holding a test plan', async () => {
    const guest = app.client();
    expect((await guest.fail(playback.createEpisodeDownload, route(free))).status).toBe(401);

    const { user, client } = await app.make.signedIn();
    expect((await client.fail(playback.createEpisodeDownload, route(free))).code).toBe(
      'DOWNLOADS_NOT_IN_PLAN',
    );
    await givePlan(app, user, 'STANDARD');
    expect((await client.fail(playback.createEpisodeDownload, route(free))).code).toBe(
      'DOWNLOADS_NOT_IN_PLAN',
    );

    const other = await app.make.signedIn();
    await givePlan(app, other.user, 'PREMIUM', { over: { downloadsAllowed: true } });
    await app.prisma.entitlement.updateMany({ where: { userId: other.user.id }, data: { isTest: true } });
    expect((await other.client.fail(playback.createEpisodeDownload, route(free))).code).toBe(
      'DOWNLOADS_NOT_IN_PLAN',
    );
    expect(await app.prisma.auditLog.count({ where: { action: DOWNLOAD_ACTION } })).toBe(0);
  });

  it('need access to the episode as well: a plan with downloads but without the content is locked out', async () => {
    const { user, client } = await app.make.signedIn();
    await givePlan(app, user, 'BASIC', { over: { downloadsAllowed: true } });
    expect((await client.fail(playback.createEpisodeDownload, route(locked))).code).toBe(
      'ENTITLEMENT_REQUIRED',
    );
  });

  it('give a VIP a short signed link to an MP4 with the best picture of the plan and the chosen sound', async () => {
    const { user, client } = await app.make.signedIn();
    await givePlan(app, user, 'PREMIUM', { over: { downloadsAllowed: true } });
    const first = await client.call(playback.createEpisodeDownload, route(free));
    expect(first).toMatchObject({
      episodeId: free.id,
      height: 1080,
      audioLanguageCode: 'en-US',
      remainingToday: DOWNLOADS_PER_DAY - 1,
    });
    expect(first.fileName).toMatch(/-e\d{2}-1080p-en-US\.mp4$/);
    expect(first.sizeBytes).toBeGreaterThan(1000);
    expect(new Date(first.expiresAt).getTime() - app.clock.now().getTime()).toBeLessThanOrEqual(10 * 60_000);

    // The link works without the session, and the file has picture and sound.
    const file = await client.request('GET', first.url.replace(/^https?:\/\/[^/]+/, ''));
    expect(file.status).toBe(200);
    const stored = path.join(work, 'got.mp4');
    const key = keyOf(first.url);
    expect(key.startsWith(`e/${free.id}/d/${free.videoId}/1080-`)).toBe(true);
    // The watermarked file: burned in once, then served from the store.
    expect(key.endsWith(`-${DOWNLOAD_WATERMARK.version}.mp4`)).toBe(true);
    const { body } = await app.get(StorageService).get({ bucket: 'media', key });
    const chunks: Buffer[] = [];
    for await (const chunk of body) chunks.push(chunk as Buffer);
    await writeFile(stored, Buffer.concat(chunks));
    const probe = await ffprobe<{ streams: { codec_type: string }[]; format: { duration: string } }>(
      '-show_streams',
      '-show_format',
      stored,
    );
    expect(probe.streams.map(({ codec_type }) => codec_type).sort()).toEqual(['audio', 'video']);
    expect(Number(probe.format.duration)).toBeGreaterThan(4);

    const ru = await app.prisma.audioTrack.findFirstOrThrow({
      where: { episodeId: free.id, languageCode: 'ru' },
    });
    const dub = await client.call(playback.createEpisodeDownload, route(free, { audioTrackId: ru.id }));
    expect(dub).toMatchObject({ audioLanguageCode: 'ru', remainingToday: DOWNLOADS_PER_DAY - 2 });
    expect(dub.url).not.toBe(first.url);
    const other = await app.prisma.audioTrack.findFirstOrThrow({ where: { episodeId: locked.id } });
    expect(
      (await client.fail(playback.createEpisodeDownload, route(free, { audioTrackId: other.id }))).code,
    ).toBe('NOT_FOUND');

    const audit = await app.prisma.auditLog.findMany({
      where: { action: DOWNLOAD_ACTION, actorUserId: user.id },
      orderBy: { occurredAt: 'asc' },
    });
    expect(audit.map(({ entityId }) => entityId)).toEqual([free.id, free.id]);
  });

  it(`stop after ${DOWNLOADS_PER_DAY} a day`, async () => {
    const { user } = await app.make.signedIn();
    await givePlan(app, user, 'PREMIUM', { over: { downloadsAllowed: true } });
    const actor = actorOf(user);
    const viewer = await app.as(actor, () => app.get(UsersService).viewerContext(actor, null));
    const downloads = app.get(DownloadsService);
    for (let index = 0; index < DOWNLOADS_PER_DAY; index++)
      await app.as(actor, () => downloads.create(viewer, free.id, {}));
    await expect(app.as(actor, () => downloads.create(viewer, free.id, {}))).rejects.toMatchObject({
      code: 'DOWNLOAD_LIMIT_REACHED',
    });
  });
});

describe('download rules', () => {
  it('pick the best picture under the plan, or the smallest one', () => {
    const ladder = HEIGHTS.map((height) => ({ height }));
    expect(pictureFor(ladder, 1080).height).toBe(1080);
    expect(pictureFor(ladder, 720).height).toBe(720);
    expect(pictureFor([{ height: 720 }, { height: 360 }], 1080).height).toBe(720);
    expect(pictureFor([{ height: 1080 }], 720).height).toBe(1080);
  });

  it('name the file after title, episode, picture and sound', () => {
    expect(fileNameOf('rang-pepel', 1, 1080, { languageCode: 'ru' })).toBe('rang-pepel-e01-1080p-ru.mp4');
    expect(fileNameOf('rang-pepel', null, 720, null)).toBe('rang-pepel-trailer-720p.mp4');
  });
});

/** The storage key inside a local download grant. */
function keyOf(url: string): string {
  const grant = new URL(url).searchParams.get('grant')!;
  return (JSON.parse(Buffer.from(grant.split('.')[0]!, 'base64url').toString('utf8')) as { key: string }).key;
}
