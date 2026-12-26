import { routes, type MediaEpisode } from '@platform/contracts';
import { PARAMS_PROVIDER_TOKEN, Logger as PinoLogger, type Params } from 'nestjs-pino';
import { randomUUID } from 'node:crypto';
import { request } from 'node:http';
import { Writable } from 'node:stream';
import { AppConfig } from '../../config/app-config.service';
import { loggerOptions } from '../../config/logging';
import { MetricsService } from '../../kernel/metrics/metrics.service';
import { StorageService } from '../../kernel/storage/storage.service';
import { Clips, captions, ffmpeg, ffprobe } from './clips.fixture-spec';
import { signPlaybackToken } from './gate/playback-token';
import { MediaAssetsService, SOURCE_REMOVED } from './media-assets.service';
import { MediaTestApp, fetchBytes, fetchText, sha256, type TestEpisode } from './media.fixture-spec';
import { QcService } from './qc.service';
import { filesOf } from './render/hls-package';
import { StreamService } from './stream.service';
import { TracksService } from './tracks.service';

const { media } = routes;
const PART = 8 * 1024 * 1024;

/** Every log line of the application, at the level of production. */
const lines: string[] = [];
const captured = new Writable({
  write(chunk: Buffer, _encoding, done) {
    lines.push(chunk.toString('utf8'));
    done();
  },
});

describe('an episode, from its upload to a protected stream', () => {
  let test: MediaTestApp;
  let clips: Clips;
  let episode: TestEpisode;
  const params = () => ({ episodeId: episode.id });
  const getMedia = (): Promise<MediaEpisode> =>
    episode.owner.client.call(media.getEpisodeMedia, { params: params() });
  const publish = () =>
    test.inTransaction((tx) =>
      test.app.get(TracksService).publishOriginal(tx, episode.id, episode.owner.user.id),
    );

  beforeAll(async () => {
    clips = await Clips.open();
    test = await MediaTestApp.start({
      override: (builder) =>
        builder.overrideProvider(PARAMS_PROVIDER_TOKEN).useFactory({
          inject: [AppConfig],
          factory: (config: AppConfig): Params => {
            const options = loggerOptions(config);
            return { ...options, pinoHttp: [{ ...options.pinoHttp, level: 'debug' }, captured] } as Params;
          },
        }),
    });
    test.app.nest.useLogger(test.app.nest.get(PinoLogger));
    episode = await test.episode();
  });
  afterAll(async () => {
    await test?.close();
    await clips?.close();
  });

  it('becomes a ladder of four qualities from one upload in parts', async () => {
    const { client } = episode.owner;
    const content = await clips.video({ seconds: 20, width: 1080, height: 1920, kbps: 8000 });
    expect(content.length).toBeGreaterThan(2 * PART);
    const master = await test.upload(client, 'VIDEO', content, { projectId: episode.projectId });
    expect(master).toMatchObject({ status: 'READY', width: 1080, height: 1920 });

    const started = await client.call(media.setEpisodeSource, {
      params: params(),
      body: { assetId: master.id },
    });
    expect(started).toMatchObject({ status: 'PENDING', isCurrent: false, renditions: [], encodeVersion: 1 });
    await test.render();

    const { videoAssets, audioTracks, files } = await getMedia();
    expect(videoAssets).toHaveLength(1);
    const [video] = videoAssets;
    expect(video).toMatchObject({
      status: 'READY',
      isCurrent: true,
      width: 1080,
      height: 1920,
      durationMs: 20_000,
    });
    expect(video!.renditions.map(({ height }) => height)).toEqual([1080, 720, 540, 360]);
    expect(video!.renditions.map(({ width }) => width)).toEqual([1080, 720, 540, 360]);
    expect(audioTracks).toMatchObject([
      { kind: 'ORIGINAL', languageCode: 'en-US', state: 'IN_REVIEW', isDefault: true },
    ]);
    expect(
      files
        .filter(({ isCurrent }) => isCurrent)
        .map(({ role }) => role)
        .sort(),
    ).toEqual(['MASTER_VIDEO', 'POSTER', 'PREVIEW_CLIP', 'SPRITE_SHEET', 'THUMBNAIL_VTT']);
  }, 300_000);

  it('passes the measured check, and then only the captions are missing', async () => {
    const qc = test.app.get(QcService);
    const { currentVideoAssetId } = await test.app.prisma.episode.findUniqueOrThrow({
      where: { id: episode.id },
    });
    const report = await qc.latestOfVideo(currentVideoAssetId!);
    expect(report).toMatchObject({ result: 'PASS', blockingFailures: 0 });
    const blockers = () => test.inTransaction((tx) => qc.publicationBlockers(tx, episode.id));
    expect((await blockers()).map(({ code }) => code)).toEqual(['ORIGINAL_CAPTIONS_MISSING']);

    const { client } = episode.owner;
    const file = captions([
      [0.5, 2, 'Who is calling?'],
      [3, 5, 'You know my voice.'],
    ]);
    const asset = await test.upload(client, 'SUBTITLE', file);
    const track = await client.call(media.addEpisodeSubtitleTrack, {
      params: params(),
      body: {
        assetId: asset.id,
        languageCode: 'en-US',
        kind: 'CAPTIONS',
        label: 'English',
        isMachineTranslated: false,
      },
    });
    expect(track).toMatchObject({ state: 'GENERATING', version: 1 });
    await test.render();
    expect((await getMedia()).subtitleTracks).toMatchObject([{ state: 'IN_REVIEW', cueCount: 2 }]);
    expect(await blockers()).toEqual([]);
  });

  it('has no sound for viewers before the approval, and for staff already', async () => {
    const viewer = await fetchText((await test.stream(episode.id)).manifestUrl);
    expect(viewer).not.toContain('TYPE=AUDIO');
    const staff = await fetchText((await test.stream(episode.id, { pv: true })).manifestUrl);
    expect(staff).toContain('TYPE=AUDIO');
    await publish();
    const published = await fetchText((await test.stream(episode.id)).manifestUrl);
    expect(published).toContain('TYPE=AUDIO');
    expect(published).toContain('TYPE=SUBTITLES');
  });

  it('opens through the gate in ffprobe', async () => {
    const { manifestUrl } = await test.stream(episode.id);
    const { streams, programs } = await ffprobe<{
      streams: { codec_type: string; width?: number; height?: number }[];
      programs: unknown[];
    }>('-show_streams', '-show_programs', manifestUrl);
    expect(programs).toHaveLength(4);
    const sizes = streams
      .filter(({ codec_type }) => codec_type === 'video')
      .map(({ width, height }) => [width, height]);
    expect(sizes).toEqual([
      [1080, 1920],
      [720, 1280],
      [540, 960],
      [360, 640],
    ]);
    expect(streams.some(({ codec_type }) => codec_type === 'audio')).toBe(true);
  });

  it('starts every segment of every quality with a key frame at the same time', async () => {
    const { manifestUrl } = await test.stream(episode.id);
    const master = await fetchText(manifestUrl);
    const uris = master.split('\n').filter((line) => line !== '' && !line.startsWith('#'));
    expect(uris).toHaveLength(4);
    for (const uri of uris) {
      const url = new URL(uri, manifestUrl).toString();
      const playlist = await fetchText(url);
      const durations = [...playlist.matchAll(/#EXTINF:([\d.]+)/g)].map((match) => Number(match[1]));
      expect(durations).toEqual([4, 4, 4, 4, 4]);
      const [init, ...segments] = filesOf(playlist);
      const head = await fetchBytes(new URL(init!, url).toString());
      for (const name of segments) {
        // Each segment alone, behind its init: what a player decodes after a seek or a switch.
        const body = await fetchBytes(new URL(name, url).toString());
        const first = await firstPacket(Buffer.concat([head, body]));
        expect({ name, flags: first.flags.slice(0, 1) }).toEqual({ name, flags: 'K' });
      }
    }
  });

  it('plays at −16 LUFS', async () => {
    const { manifestUrl } = await test.stream(episode.id);
    const log = await ffmpeg(
      '-i',
      manifestUrl,
      '-map',
      '0:a:0',
      '-af',
      'ebur128=peak=true',
      '-f',
      'null',
      '-',
    );
    const summary = log.slice(log.lastIndexOf('Summary:'));
    const loudness = Number(/I:\s+(-?[\d.]+) LUFS/.exec(summary)?.[1]);
    expect(Math.abs(loudness + 16)).toBeLessThanOrEqual(1);
    expect(Number(/Peak:\s+(-?[\d.]+) dBFS/.exec(summary)?.[1])).toBeLessThanOrEqual(-1);
    const [track] = (await getMedia()).audioTracks;
    expect(Math.abs(track!.loudnessLufs! - loudness)).toBeLessThan(0.5);
  });

  it('gives subtitles and pictures for the timeline', async () => {
    const source = await test.stream(episode.id);
    expect(source.subtitles).toMatchObject([{ languageCode: 'en-US', kind: 'CAPTIONS', label: 'English' }]);
    expect(await fetchText(source.subtitles[0]!.url)).toContain('You know my voice.');
    const index = await fetchText(source.thumbnailsUrl!);
    expect(index.match(/-->/g)).toHaveLength(10);
    expect(index).toContain('sprite_001.jpg#xywh=144,0,144,256');
    const sheet = await fetchBytes(new URL('sprite_001.jpg', source.thumbnailsUrl!).toString());
    expect(sheet.subarray(0, 2).toString('hex')).toBe('ffd8');
  });

  describe('the gate', () => {
    const open = async (file: string, patch = {}, change = (token: string) => token) => {
      const { currentVideoAssetId } = await test.app.prisma.episode.findUniqueOrThrow({
        where: { id: episode.id },
      });
      const claims = test.claims(episode.id, currentVideoAssetId!, patch);
      const secret = test.app.get(AppConfig).get('PLAYBACK_TOKEN_SECRET');
      const token = change(await signPlaybackToken(claims, secret));
      return rawGet(`${test.app.url}/media/v1/${token}/`, file.replace('VIDEO', currentVideoAssetId!));
    };

    it('answers ranges and tells caches to keep segments, and never a playlist of a viewer', async () => {
      const part = await open('v/VIDEO/360/seg_00000.m4s', {}, (token) => token);
      expect(part).toMatchObject({ status: 200, cacheControl: expect.stringContaining('immutable') });
      expect(await open('master.m3u8')).toMatchObject({ status: 200, cacheControl: 'private, no-store' });
      const { manifestUrl } = await test.stream(episode.id);
      const response = await fetch(new URL(`v/${part.video}/360/init.mp4`, manifestUrl), {
        headers: { Range: 'bytes=4-7' },
      });
      expect(response.status).toBe(206);
      expect(await response.text()).toBe('ftyp');
    });

    it('refuses every token and path that is not exactly right', async () => {
      const now = Math.floor(test.app.clock.now().getTime() / 1000);
      const segment = 'v/VIDEO/720/seg_00000.m4s';
      const refused = {
        expired: await open(segment, { iat: now - 700, exp: now - 100 }),
        otherEpisode: await open(segment, { ep: randomUUID() }),
        otherVideo: await open(segment, { va: randomUUID() }),
        tooHigh: await open(segment, { h: 540 }),
        signature: await open(
          segment,
          {},
          (token) => token.slice(0, -2) + (token.endsWith('AA') ? 'BB' : 'AA'),
        ),
        traversal: await open(`..%2f..%2f${randomUUID()}/${segment}`),
        dots: await open(`../../${episode.id}/${segment}`),
      };
      const statuses = Object.fromEntries(
        Object.entries(refused).map(([name, { status }]) => [name, status]),
      );
      expect(statuses).toEqual({
        expired: 401,
        otherEpisode: 404,
        otherVideo: 403,
        tooHigh: 403,
        signature: 401,
        traversal: 404,
        dots: 404,
      });
      const list = await open('master.m3u8', { h: 540 });
      expect(list.body).toContain('/540/');
      expect(list.body).not.toMatch(/\/(720|1080)\//);
    });

    it('asks no database for files and refusals', async () => {
      const token = (await test.stream(episode.id)).manifestUrl.replace('master.m3u8', '');
      const { currentVideoAssetId: id } = await test.app.prisma.episode.findUniqueOrThrow({
        where: { id: episode.id },
      });
      const engine = (test.app.prisma as unknown as { _engine: Record<string, () => unknown> })._engine;
      const queries = ['request', 'requestBatch', 'transaction'].map((name) => jest.spyOn(engine, name));
      const asked = () => queries.reduce((sum, { mock }) => sum + mock.calls.length, 0);
      try {
        await test.app.prisma.episode.count();
        expect(asked()).toBe(1);
        expect((await fetch(`${token}v/${id}/360/init.mp4`)).status).toBe(200);
        expect((await fetch(`${token}v/${randomUUID()}/360/init.mp4`)).status).toBe(403);
        expect((await fetch(`${test.app.url}/media/v1/no-token/master.m3u8`)).status).toBe(401);
        expect(asked()).toBe(1);
      } finally {
        for (const query of queries) query.mockRestore();
      }
    });
  });

  it('gets another language without a change of the video', async () => {
    const { client } = episode.owner;
    const folder = `${test.app.url}/media/v1`;
    const before = await checksums();
    const asset = await test.upload(client, 'AUDIO', await clips.sound({ seconds: 20 }));
    await client.call(media.addEpisodeAudioTrack, {
      params: params(),
      body: { assetId: asset.id, languageCode: 'ru', kind: 'DUB', label: 'Русский', isAiVoice: true },
    });
    await test.render();
    const dub = (await getMedia()).audioTracks.find(({ languageCode }) => languageCode === 'ru')!;
    expect(dub).toMatchObject({ state: 'IN_REVIEW', isAiVoice: true, isDefault: false });
    const tracks = test.app.get(TracksService);
    const ref = { type: 'AUDIO', id: dub.id } as const;
    const userId = episode.owner.user.id;
    await test.inTransaction((tx) => tracks.transition(tx, ref, 'APPROVED', { userId }));
    await test.inTransaction((tx) => tracks.transition(tx, ref, 'PUBLISHED', { userId }));

    const after = await checksums();
    expect(after.video).toEqual(before.video);
    expect(after.audio).toHaveLength(before.audio.length + 1);
    expect(after.audio).toEqual(expect.arrayContaining(before.audio));
    expect(after.master).toContain(`LANGUAGE="ru"`);
    const published = await tracks.published([episode.id]);
    expect(published.get(episode.id)).toEqual({
      audio: [
        { languageCode: 'en-US', kind: 'ORIGINAL', isAiVoice: false },
        { languageCode: 'ru', kind: 'DUB', isAiVoice: true },
      ],
      subtitles: [
        { languageCode: 'en-US', kind: 'CAPTIONS', isMachineTranslated: false, autoApproved: false },
      ],
    });

    /** What a viewer gets: the hash of every video file, and the audio playlists. */
    async function checksums() {
      const { manifestUrl } = await test.stream(episode.id);
      expect(manifestUrl.startsWith(folder)).toBe(true);
      const master = await fetchText(manifestUrl);
      const video: Record<string, string> = {};
      for (const uri of master.split('\n').filter((line) => line !== '' && !line.startsWith('#'))) {
        const url = new URL(uri, manifestUrl).toString();
        const playlist = await fetchText(url);
        video[uri] = sha256(playlist);
        for (const name of filesOf(playlist)) {
          video[uri.replace('index.m3u8', name)] = sha256(await fetchBytes(new URL(name, url).toString()));
        }
      }
      const audio = [...master.matchAll(/TYPE=AUDIO.*URI="([^"]+)"/g)].map((match) => match[1]!);
      return { master, video, audio };
    }
  }, 180_000);

  it('never writes a playback token into a log line', async () => {
    const { manifestUrl, token } = await test.stream(episode.id);
    await fetch(manifestUrl);
    await fetch(`${manifestUrl}x`);
    await fetch(manifestUrl.replace('master.m3u8', `v/${randomUUID()}/360/index.m3u8`));

    // A database that does not answer in time, and a storage that fails: errors are logged with their path.
    const { currentVideoAssetId } = await test.app.prisma.episode.findUniqueOrThrow({
      where: { id: episode.id },
    });
    const master = jest
      .spyOn(test.app.get(StreamService), 'master')
      .mockRejectedValueOnce(new Error('Timed out fetching a new connection from the connection pool'));
    const head = jest
      .spyOn(test.app.get(StorageService), 'head')
      .mockRejectedValueOnce(new Error('The storage did not answer'));
    const metrics = test.app.get(MetricsService);
    const failures = () => metrics.total('http.errors', { code: 'SERVICE_UNAVAILABLE' });
    const before = failures();
    try {
      expect((await fetch(manifestUrl)).status).toBe(503);
      const segment = manifestUrl.replace('master.m3u8', `v/${currentVideoAssetId}/360/init.mp4`);
      expect((await fetch(segment)).status).toBe(503);
      expect(failures() - before).toBe(2);
    } finally {
      master.mockRestore();
      head.mockRestore();
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
    const all = lines.join('');
    // The requests were logged, without their token.
    expect(all).toContain('/media/v1/[token]/master.m3u8');
    expect(all).toContain('The media gate could not answer');
    expect(all).not.toContain(token);
    expect(all).not.toMatch(/eyJhbGciOi[\w-]+\.[\w-]+/);
  });

  // After the test above: the access log names a token in another case until config/logging.ts ignores the case.
  it('serves the gate only below its exact path', async () => {
    const { manifestUrl } = await test.stream(episode.id);
    expect((await fetch(manifestUrl)).status).toBe(200);
    for (const prefix of ['/MEDIA/v1/', '/Media/V1/', '/media/V1/']) {
      expect((await fetch(manifestUrl.replace('/media/v1/', prefix))).status).toBe(404);
    }
    const { id } = await test.upload(episode.owner.client, 'IMAGE', await clips.picture());
    const { url } = (await test.app.get(MediaAssetsService).images([id])).get(id)!;
    const picture = url.replace('http://localhost:4000', test.app.url);
    expect((await fetch(picture)).status).toBe(200);
    expect((await fetch(picture.replace('/media/public/', '/MEDIA/public/'))).status).toBe(404);
  });

  it('does not encode the same file twice, and brings an earlier cut back at once', async () => {
    const { client } = episode.owner;
    const set = (assetId: string) =>
      client.call(media.setEpisodeSource, { params: params(), body: { assetId } });
    const first = (await getMedia()).videoAssets[0]!;
    expect(await set(first.sourceAssetId)).toMatchObject({ id: first.id, isCurrent: true });
    expect(await test.app.jobs.waiting('media.render')).toEqual([]);

    const other = await test.upload(client, 'VIDEO', await clips.video({ seconds: 3, hasSound: false }));
    const second = await set(other.id);
    expect(second).toMatchObject({ encodeVersion: 2, status: 'PENDING' });
    // Viewers keep the first cut while the second one is encoded.
    expect((await test.app.get(StreamService).video(first.id))?.status).toBe('READY');
    await test.render();
    let now = await getMedia();
    expect(now.videoAssets.map(({ status, isCurrent }) => [status, isCurrent])).toEqual([
      ['READY', true],
      ['SUPERSEDED', false],
    ]);
    expect(now.videoAssets[0]!.renditions.map(({ height }) => height)).toEqual([720, 540, 360]);
    // Tracks of the first cut do not fit the second one.
    expect((await test.app.get(TracksService).published([episode.id])).size).toBe(0);

    expect(await set(first.sourceAssetId)).toMatchObject({ id: first.id, status: 'READY', isCurrent: true });
    expect(await test.app.jobs.waiting('media.render')).toEqual([]);
    now = await getMedia();
    expect(now.videoAssets.map(({ status }) => status)).toEqual(['SUPERSEDED', 'READY']);
    expect((await test.app.get(TracksService).published([episode.id])).get(episode.id)?.audio).toHaveLength(
      2,
    );
    expect((await test.stream(episode.id)).thumbnailsUrl).toContain(first.id);
    expect(test.episodes.cuts.map(({ isSameCut }) => isSameCut)).toEqual([false, false, false]);
  }, 180_000);

  it('keeps the master chosen last while another one is encoded', async () => {
    const own = await test.episode();
    const { client } = own.owner;
    const where = { params: { episodeId: own.id } };
    const set = (assetId: string) => client.call(media.setEpisodeSource, { ...where, body: { assetId } });
    const cuts = async () =>
      (await client.call(media.getEpisodeMedia, where)).videoAssets.map(
        ({ encodeVersion, status, isCurrent }) => [encodeVersion, status, isCurrent],
      );
    const a = await test.upload(client, 'VIDEO', await clips.video({ seconds: 2 }));
    const b = await test.upload(client, 'VIDEO', await clips.video({ seconds: 2, picture: 'smptebars' }));
    const first = await set(a.id);
    await test.render();

    const second = await set(b.id);
    expect(second).toMatchObject({ encodeVersion: 2, status: 'PENDING' });
    // Staff go back to the master viewers have, before the other one is done.
    expect(await set(a.id)).toMatchObject({ id: first.id, status: 'READY', isCurrent: true });
    const job = () =>
      test.app.prisma.renderJob.findFirstOrThrow({
        where: { videoAssetId: second.id, kind: 'HLS_VIDEO_PACKAGE' },
      });
    expect(await job()).toMatchObject({ status: 'CANCELLED' });
    await test.render();
    expect(await cuts()).toEqual([
      [2, 'SUPERSEDED', false],
      [1, 'READY', true],
    ]);
    expect(test.episodes.cuts.filter(({ episodeId }) => episodeId === own.id)).toHaveLength(1);
    const { videoAssetId } = (await test.app.prisma.episodeAsset.findFirst({
      where: { episodeId: own.id, role: 'MASTER_VIDEO', isCurrent: true },
    }))!;
    expect(videoAssetId).toBe(first.id);

    // Nothing was left of its first encode, so the other master chosen again is encoded anew.
    expect(await set(b.id)).toMatchObject({ encodeVersion: 3, status: 'PENDING' });
    await test.render();
    expect(await cuts()).toEqual([
      [3, 'READY', true],
      [2, 'SUPERSEDED', false],
      [1, 'SUPERSEDED', false],
    ]);
  }, 180_000);

  it('is packaged again for the same cut without losing its tracks', async () => {
    const small = await test.episode();
    const { client } = small.owner;
    const asset = await test.upload(client, 'VIDEO', await clips.video());
    const where = { params: { episodeId: small.id } };
    const { id } = await client.call(media.setEpisodeSource, { ...where, body: { assetId: asset.id } });
    expect((await client.fail(media.repackageVideo, { params: { videoAssetId: id } })).code).toBe(
      'INVALID_STATE',
    );
    await test.render();
    await test.inTransaction((tx) => test.app.get(TracksService).publishOriginal(tx, small.id, null));
    const job = await client.call(media.repackageVideo, { params: { videoAssetId: id } });
    expect(job).toMatchObject({
      kind: 'HLS_VIDEO_PACKAGE',
      status: 'QUEUED',
      projectTitle: 'The last call',
      episodeNumber: 1,
    });
    await test.render();
    const { videoAssets, audioTracks } = await client.call(media.getEpisodeMedia, where);
    expect(videoAssets.map(({ encodeVersion, status }) => [encodeVersion, status])).toEqual([
      [2, 'READY'],
      [1, 'SUPERSEDED'],
    ]);
    expect(audioTracks).toHaveLength(1);
    expect(test.episodes.cuts.at(-1)).toMatchObject({ episodeId: small.id, isSameCut: true });
    expect(await fetchText((await test.stream(small.id)).manifestUrl)).toContain('TYPE=AUDIO');
  }, 180_000);

  it('finds a black and frozen picture, late sound and silence', async () => {
    const bad = await test.episode();
    const { client } = bad.owner;
    const asset = await test.upload(
      client,
      'VIDEO',
      await clips.video({ seconds: 4, picture: 'color=black', soundDelayMs: 300 }),
    );
    const where = { params: { episodeId: bad.id } };
    await client.call(media.setEpisodeSource, { ...where, body: { assetId: asset.id } });
    await test.render();
    const { videoAssets } = await client.call(media.getEpisodeMedia, where);
    const report = await test.app.get(QcService).latestOfVideo(videoAssets[0]!.id);
    expect(report?.result).toBe('FAIL');
    const failed = report!.checks.filter(({ result }) => result === 'FAIL').map(({ check }) => check);
    expect(failed).toEqual(['video_black', 'video_frozen', 'audio_video_offset']);
    // BR-1010: more than 80 ms between the start of the picture and of the sound.
    expect(report!.checks.find(({ check }) => check === 'audio_video_offset')?.value).toBeGreaterThan(80);
    const blockers = await test.inTransaction((tx) =>
      test.app.get(QcService).publicationBlockers(tx, bad.id),
    );
    expect(blockers.map(({ code }) => code)).toEqual(['QC_FAILED', 'ORIGINAL_CAPTIONS_MISSING']);

    const silence = await clips.sound({ seconds: 4, hertz: 0 });
    const sound = await test.upload(client, 'AUDIO', silence);
    await client.call(media.addEpisodeAudioTrack, {
      ...where,
      body: { assetId: sound.id, languageCode: 'ru', kind: 'DUB', label: 'Русский', isAiVoice: false },
    });
    await test.render();
    const { audioTracks } = await client.call(media.getEpisodeMedia, where);
    expect(audioTracks.find(({ kind }) => kind === 'DUB')).toMatchObject({
      state: 'QC_FAILED',
      loudnessLufs: null,
    });
  }, 180_000);

  it('is not made from a file that was removed while the request waited for the episode', async () => {
    const { id: episodeId, owner } = await test.episode();
    const asset = await test.upload(owner.client, 'VIDEO', await clips.video({ seconds: 2 }));
    const { prisma } = test.app;
    const waiting = async () => {
      const [{ count }] = await prisma.$queryRaw<[{ count: bigint }]>`
        SELECT count(*) FROM pg_stat_activity
        WHERE datname = current_database() AND wait_event_type = 'Lock'`;
      return Number(count);
    };
    const asked = await test.inTransaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM episodes WHERE id = ${episodeId}::uuid FOR UPDATE`;
      const params = { episodeId };
      const answers = [
        owner.client.fail(media.setEpisodeSource, { params, body: { assetId: asset.id } }),
        owner.client.fail(media.setEpisodeFile, { params, body: { role: 'INTRO', assetId: asset.id } }),
      ];
      for (let tries = 0; (await waiting()) < 2 && tries < 100; tries++)
        await new Promise((resolve) => setTimeout(resolve, 50));
      expect(await waiting()).toBe(2);
      // As a new film does with the one before it, under the lock of the episode.
      await test.app.get(MediaAssetsService).remove(tx, asset.id);
      return { answers };
    });
    for (const answer of await Promise.all(asked.answers))
      expect(answer).toMatchObject({ code: 'NOT_FOUND' });
    const { videoAssets, files } = await owner.client.call(media.getEpisodeMedia, { params: { episodeId } });
    expect([videoAssets, files]).toEqual([[], []]);
  }, 60_000);

  it('deletes a removed file with everything that was made from it', async () => {
    const gone = await test.episode();
    const { client } = gone.owner;
    const where = { params: { episodeId: gone.id } };
    const content = await clips.video();
    const asset = await test.upload(client, 'VIDEO', content);
    await client.call(media.setEpisodeSource, { ...where, body: { assetId: asset.id } });
    await test.render();
    const rendition = await test.app.prisma.videoRendition.findFirstOrThrow({
      where: { videoAsset: { episodeId: gone.id } },
    });
    const storage = test.app.get(StorageService);
    const playlist = { bucket: 'media', key: rendition.playlistPath } as const;
    const segment = {
      bucket: 'media',
      key: rendition.playlistPath.replace('index.m3u8', 'seg_00000.m4s'),
    } as const;
    expect(await storage.head(segment)).not.toBeNull();
    await test.inTransaction((tx) => test.app.get(MediaAssetsService).remove(tx, asset.id));
    await test.app.jobs.drain(['media.purge']);
    expect(await storage.head(playlist)).toBeNull();
    expect(await storage.head(segment)).toBeNull();
    const pictures = {
      bucket: 'media',
      key: `e/${gone.id}/t/${rendition.videoAssetId}/sprite_001.jpg`,
    } as const;
    expect(await storage.head(pictures)).toBeNull();
    await expect(test.app.get(StreamService).video(rendition.videoAssetId)).resolves.toBeNull();
    expect((await client.fail(media.getAsset, { params: { assetId: asset.id } })).code).toBe('NOT_FOUND');

    // No check counts the removed master any more, and its sound went with it.
    const blockers = await test.inTransaction((tx) =>
      test.app.get(QcService).publicationBlockers(tx, gone.id),
    );
    expect(blockers.map(({ code }) => code)).toEqual(['VIDEO_MISSING']);
    const removed = await client.call(media.getEpisodeMedia, where);
    expect(removed.videoAssets).toMatchObject([{ status: 'FAILED', failedReason: SOURCE_REMOVED }]);
    expect(removed.audioTracks.map(({ state }) => state)).toEqual(['SUPERSEDED']);
    expect(
      (await client.fail(media.repackageVideo, { params: { videoAssetId: rendition.videoAssetId } })).code,
    ).toBe('INVALID_STATE');

    // The same bytes uploaded again are a new master, encoded anew with a sound of its own.
    const again = await test.upload(client, 'VIDEO', content);
    const cut = await client.call(media.setEpisodeSource, { ...where, body: { assetId: again.id } });
    expect(cut).toMatchObject({ encodeVersion: 2, status: 'PENDING' });
    await test.render();
    const { videoAssets, audioTracks } = await client.call(media.getEpisodeMedia, where);
    expect(
      videoAssets.map(({ encodeVersion, status, isCurrent }) => [encodeVersion, status, isCurrent]),
    ).toEqual([
      [2, 'READY', true],
      [1, 'FAILED', false],
    ]);
    expect(audioTracks.map(({ version, state }) => [version, state])).toEqual([
      [2, 'IN_REVIEW'],
      [1, 'SUPERSEDED'],
    ]);
    expect(await fetchText((await test.stream(gone.id, { pv: true })).manifestUrl)).toContain('TYPE=AUDIO');
  }, 180_000);

  it('can have a poster and stems, each of the right kind', async () => {
    const { client } = episode.owner;
    const poster = await test.upload(client, 'IMAGE', await clips.picture());
    const body = { role: 'POSTER', assetId: poster.id } as const;
    const { files } = await client.call(media.setEpisodeFile, { params: params(), body });
    expect(files.find(({ role }) => role === 'POSTER')).toMatchObject({
      isCurrent: true,
      asset: { id: poster.id },
    });
    const posterOf = async () =>
      (await test.app.prisma.episode.findUniqueOrThrow({ where: { id: episode.id } })).posterAssetId;
    expect(await posterOf()).toBe(poster.id);

    // A poster for one language: viewers of every other language keep the poster of the episode.
    const russian = await test.upload(client, 'IMAGE', await clips.picture({ width: 720, height: 1280 }));
    const localized = { role: 'POSTER', assetId: russian.id, languageCode: 'ru' } as const;
    const after = await client.call(media.setEpisodeFile, { params: params(), body: localized });
    const posters = after.files
      .filter(({ role, isCurrent }) => role === 'POSTER' && isCurrent)
      .map(({ asset, languageCode }) => [asset.id, languageCode]);
    expect(posters).toEqual(
      expect.arrayContaining([
        [poster.id, null],
        [russian.id, 'ru'],
      ]),
    );
    expect(posters).toHaveLength(2);
    expect(await posterOf()).toBe(poster.id);
    const wrong = { role: 'MUSIC_STEM', assetId: poster.id } as const;
    expect((await client.fail(media.setEpisodeFile, { params: params(), body: wrong })).code).toBe(
      'VALIDATION_FAILED',
    );
  });

  it('writes an audit record for every change', async () => {
    const actions = await test.app.prisma.auditLog.findMany({
      where: { actorUserId: episode.owner.user.id, action: { startsWith: 'media.' } },
      select: { action: true },
      distinct: ['action'],
    });
    expect(actions.map(({ action }) => action)).toEqual(
      expect.arrayContaining([
        'media.upload.create',
        'media.episode.set_source',
        'media.episode.set_file',
        'media.audio_track.add',
        'media.subtitle_track.add',
      ]),
    );
  });

  /** The first video packet of a file. */
  async function firstPacket(content: Buffer): Promise<{ flags: string }> {
    const file = await clips.save(content, 'mp4');
    const { packets } = await ffprobe<{ packets: { flags: string }[] }>(
      ...['-select_streams', 'v:0', '-read_intervals', '%+#1', '-show_entries', 'packet=flags', file],
    );
    return packets[0]!;
  }
});

/** `fetch` cleans a path before it sends it. This one does not. */
function rawGet(
  base: string,
  file: string,
): Promise<{ status: number; body: string; cacheControl: string | undefined; video: string | undefined }> {
  const { hostname, port, pathname } = new URL(base);
  return new Promise((resolve, reject) => {
    const req = request({ hostname, port, path: `${pathname}${file}` }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (chunk: Buffer) => chunks.push(chunk));
      res.on('end', () =>
        resolve({
          status: res.statusCode!,
          body: Buffer.concat(chunks).toString('utf8'),
          cacheControl: res.headers['cache-control'],
          video: /^v\/([^/]+)/.exec(file)?.[1],
        }),
      );
    });
    req.on('error', reject);
    req.end();
  });
}
