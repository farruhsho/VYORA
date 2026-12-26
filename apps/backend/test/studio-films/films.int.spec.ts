import { routes, type RenderJob } from '@platform/contracts';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { StorageService } from '../../src/kernel/storage/storage.service';
import { MINUTE } from '../../src/kernel/util/time';
import { MediaToolError, MediaTools } from '../../src/modules/media/ffmpeg/media-tools';
import { MediaAssetsService, type StoredFile } from '../../src/modules/media/media-assets.service';
import { RenderService } from '../../src/modules/media/render.service';
import { Clips, ffmpeg, ffprobe, type ClipOptions } from '../../src/modules/media/clips.fixture-spec';
import { FilmLimits } from '../../src/modules/studio/timeline/film-limits';
import { TestApp, type SignedIn } from '../harness';
import { FilmEpisode } from './film-episode.fixture-spec';

const { studio: api, media } = routes;

/** A quarter of a second of black without a sound, then the picture and the tone. */
const BLACK_START = {
  picture: "drawbox=color=black:t=fill:enable='lt(n,6)'",
  sound: "volume=0:enable='lt(t,0.25)'",
};

/** Two scenes with one shot each, made by rule and then written into the script. */
const scriptWith = (action: string) => `СЦЕНА 1. ИНТ. МАШИНА — НОЧЬ

Дождь стучит по крыше.

СЦЕНА 2. ИНТ. ДОМ — НОЧЬ

${action}`;

/**
 * The film of an episode with real files and a real ffmpeg: small synthetic clips stand for the takes
 * (docs/design/one-prompt/join.md, section 11). Nothing here starts a job of a model.
 */
describe('the film of an episode', () => {
  let app: TestApp;
  let clips: Clips;
  let author: SignedIn;
  let director: SignedIn;
  let storage: StorageService;
  /** The clips that most tests share. */
  let one: Buffer;
  let two: Buffer;

  const small = (options: ClipOptions = {}) =>
    clips.video({ seconds: 2, width: 480, height: 854, rate: 24, kbps: 600, ...options });
  const open = (options?: { title?: string; script?: string }) =>
    FilmEpisode.open(app, author, director, options);
  const refOf = async (assetId: string) => {
    const { bucket, objectKey } = await app.prisma.mediaAsset.findUniqueOrThrow({ where: { id: assetId } });
    return { bucket: bucket as 'masters', key: objectKey };
  };
  const auditOf = (action: string, entityId: string) =>
    app.prisma.auditLog.findMany({ where: { action, entityId }, orderBy: { seq: 'asc' } });
  const fileOf = async (assetId: string): Promise<string> => {
    const { body } = await storage.get(await refOf(assetId));
    const chunks: Buffer[] = [];
    for await (const chunk of body) chunks.push(chunk as Buffer);
    return clips.save(Buffer.concat(chunks), 'mp4');
  };
  const streamsOf = async (file: string) => {
    const { streams } = await ffprobe<{
      streams: { codec_type: string; start_time: string; nb_read_packets: string; width: number }[];
    }>('-count_packets', '-show_streams', file);
    const of = (type: string) => streams.find((stream) => stream.codec_type === type)!;
    return { picture: of('video'), sound: of('audio') };
  };
  const loudnessOf = async (file: string): Promise<number> => {
    const log = await ffmpeg('-i', file, '-map', '0:a', '-af', 'ebur128=framelog=quiet', '-f', 'null', '-');
    return Number(/I:\s+(-?[\d.]+) LUFS/.exec(log.slice(log.lastIndexOf('Summary:')))![1]);
  };
  const download = async (assetId: string): Promise<string> => {
    const { url } = await author.client.call(media.createAssetAccessUrl, {
      params: { assetId },
      body: { disposition: 'ATTACHMENT' },
    });
    const response = await fetch(url.replace(/^https?:\/\/[^/]+/, app.url));
    expect(response.status).toBe(200);
    await response.arrayBuffer();
    return decodeURIComponent(response.headers.get('content-disposition')!);
  };

  beforeAll(async () => {
    clips = await Clips.open();
    app = await TestApp.start();
    storage = app.get(StorageService);
    author = await app.make.staff('creator');
    director = await app.make.staff('owner');
    one = await small();
    two = await small({ picture: 'testsrc' });
  }, 180_000);
  afterAll(async () => {
    await app?.close();
    await clips?.close();
  });
  beforeEach(() => {
    // Other programs on this computer decide nothing about these tests.
    jest.spyOn(app.get(FilmLimits), 'freeMemory').mockReturnValue(8_000_000_000);
  });
  afterEach(() => jest.restoreAllMocks());

  it('joins takes of every kind, exact to the frame, with one loudness', async () => {
    const episode = await open();
    const first = await episode.scene(4);
    const second = await episode.scene(3);
    const blackStart = await clips.save(one, 'mp4');
    const opened = await clips.save(Buffer.alloc(0), 'mp4');
    await ffmpeg(
      ...['-v', 'error', '-i', blackStart, '-vf', BLACK_START.picture, '-af', BLACK_START.sound],
      ...['-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', opened],
    );
    const takes: [string, Buffer][] = [
      [first[0]!, one],
      [first[1]!, await small({ rate: 25 })],
      [first[2]!, await small({ rate: 30, width: 352, height: 640 })],
      [first[3]!, await small({ hasSound: false })],
      // The sound ends in the middle of the picture.
      [second[0]!, await shortSound(clips)],
      [second[1]!, await readFile(opened)],
      [second[2]!, await small({ width: 640, height: 360 })],
    ];
    for (const [shotId, clip] of takes) await episode.take(shotId, clip);

    const asked = await episode.ask();
    expect(asked).toMatchObject({
      kind: 'EPISODE_ASSEMBLY',
      status: 'QUEUED',
      quality: 'PREVIEW',
      episodeNumber: 1,
      requestedBy: { id: author.user.id },
      outputs: [],
      film: { width: 480, height: 854, durationMs: null, skippedShotIds: [], canBeEpisodeVideo: false },
    });
    const programs = [jest.spyOn(app.get(MediaTools), 'ffmpeg'), jest.spyOn(app.get(MediaTools), 'ffprobe')];
    const film = await episode.join();
    expect(film).toMatchObject({ id: asked.id, status: 'SUCCEEDED', progressPct: 100, errorCode: null });
    // The person goes on working meanwhile. That holds for the last check of the finished film too.
    const priorities = programs.flatMap(({ mock }) => mock.calls.map(([, options]) => options.isBackground));
    expect(priorities.length).toBeGreaterThan(3 * takes.length);
    expect(new Set(priorities)).toEqual(new Set([true]));
    for (const program of programs) program.mockRestore();

    // Seven takes of two seconds, and six black frames less.
    const frames = 7 * 48 - 6;
    expect(film.film).toEqual({
      takes: takes.map(([shotId]) => ({ shotId, resultId: expect.any(String) })),
      skippedShotIds: [],
      missing: [],
      width: 480,
      height: 854,
      durationMs: Math.round((frames * 1000) / 24),
      // Viewers get at least 720 lines.
      canBeEpisodeVideo: false,
      isOutdated: false,
      notes: [
        { code: 'NO_SOUND', shotId: first[3] },
        { code: 'TRIMMED', shotId: second[1] },
        { code: 'PADDED', shotId: second[2] },
      ],
    });
    const { assetId } = film.outputs[0]!;
    const file = await fileOf(assetId);
    const { picture, sound } = await streamsOf(file);
    expect(Number(picture.nb_read_packets)).toBe(frames);
    expect([picture.width, Number(picture.start_time), Number(sound.start_time)]).toEqual([480, 0, 0]);
    expect(Math.abs((await loudnessOf(file)) + 16)).toBeLessThanOrEqual(1);

    await expect(app.prisma.mediaAsset.findUniqueOrThrow({ where: { id: assetId } })).resolves.toMatchObject({
      status: 'READY',
      kind: 'VIDEO',
      projectId: episode.projectId,
      originalFilename: 'Завтра тебя хоронят, серия 1.mp4',
      rightsType: 'ORIGINAL_AI',
      // One test take makes it a test film.
      isTest: true,
      width: 480,
      height: 854,
    });
    await expect(
      app.prisma.copyrightRecord.findFirst({ where: { mediaAssetId: assetId } }),
    ).resolves.toMatchObject({ rightsType: 'ORIGINAL_AI' });
    expect(await download(assetId)).toContain('Завтра тебя хоронят, серия 1.mp4');
  }, 180_000);

  it('cuts takes of the local model by its recipe, and a downloaded take has a name with an ending', async () => {
    const episode = await open();
    const [shotId] = await episode.scene(1);
    const { assetId } = await episode.take(shotId!, await small({ hasSound: false }), { isLocal: true });
    await episode.ask();
    const film = await episode.join();
    // One shot is a film too. Eight frames less at each end.
    expect(film.film).toMatchObject({ durationMs: Math.round((32 * 1000) / 24), canBeEpisodeVideo: false });
    expect(film.film!.notes.map(({ code }) => code)).toEqual(['NO_SOUND', 'TRIMMED']);
    // Nothing was heard, so there was no loudness to correct, and the sound track is there all the same.
    const { sound } = await streamsOf(await fileOf(film.outputs[0]!.assetId));
    expect(Number(sound.start_time)).toBe(0);
    expect(await download(assetId)).toContain(`dastovia-${assetId.slice(-8)}.mp4`);
  }, 60_000);

  it('makes one film from two presses, and from two different requests for the same takes', async () => {
    const episode = await open();
    const [shotA, shotB] = await episode.scene(2);
    await episode.take(shotA!, one, { isChosen: true });
    await episode.take(shotB!, two, { isChosen: true });

    const key = randomUUID();
    const answers = await Promise.all([
      episode.ask({}, key),
      episode.ask({}, key),
      episode.ask(),
      episode.ask(),
    ]);
    expect(new Set(answers.map(({ id }) => id)).size).toBe(1);
    const film = await episode.join();
    expect(film.status).toBe('SUCCEEDED');
    await expect(episode.ask()).resolves.toMatchObject({ id: film.id, status: 'SUCCEEDED' });
    await app.jobs.drain(['media.render']);
    expect(await app.prisma.renderJob.count({ where: { episodeId: episode.id } })).toBe(1);
    expect((await episode.films()).map(({ id }) => id)).toEqual([film.outputs[0]!.assetId]);
    expect(film.attempts).toBe(1);

    const records = await app.prisma.auditLog.findMany({
      where: { entityId: film.id, action: 'studio.render.create' },
    });
    // A repeated key repeats the answer, not the action.
    expect(records).toHaveLength(4);
    expect(records.map(({ after }) => (after as { duplicate: boolean }).duplicate).sort()).toEqual([
      false,
      true,
      true,
      true,
    ]);
    expect(records[0]).toMatchObject({
      actorUserId: author.user.id,
      after: {
        episodeId: episode.id,
        takes: film.film!.takes.map(({ resultId }) => resultId),
        skippedShots: [],
        missing: [],
      },
    });
  }, 60_000);

  it('knows that other takes were chosen, removes the old film, and makes it again when he goes back', async () => {
    const episode = await open();
    const [shotA, shotB] = await episode.scene(2);
    const old = await episode.take(shotA!, one, { isChosen: true });
    await episode.take(shotB!, one, { isChosen: true });
    await episode.ask();
    const first = await episode.join();
    expect(first.film).toMatchObject({ isOutdated: false });

    // A take that nobody chose changes nothing.
    const other = await episode.take(shotA!, two);
    expect((await episode.get(first.id)).film).toMatchObject({ isOutdated: false });
    await episode.choose(shotA!, other.resultId);
    expect((await episode.get(first.id)).film).toMatchObject({ isOutdated: true });

    await episode.ask();
    const second = await episode.join();
    expect(second.id).not.toBe(first.id);
    expect(second.film).toMatchObject({ isOutdated: false });
    expect((await episode.films()).map(({ id }) => id)).toEqual([second.outputs[0]!.assetId]);
    // The row of the removed film stays, with nothing to play, and the log says what became of the file.
    await expect(episode.get(first.id)).resolves.toMatchObject({ status: 'SUCCEEDED', outputs: [] });
    expect(await auditOf('studio.render.remove_file', first.outputs[0]!.assetId)).toMatchObject([
      { actorUserId: null, after: { episodeId: episode.id, replacedBy: second.id } },
    ]);

    await episode.choose(shotA!, old.resultId);
    await episode.ask();
    const again = await episode.join();
    expect(again).toMatchObject({ status: 'SUCCEEDED', outputs: [{ role: 'FILM' }] });
    expect(again.id).not.toBe(first.id);
    expect(again.film!.takes).toEqual(first.film!.takes);
    expect((await episode.films()).map(({ id }) => id)).toEqual([again.outputs[0]!.assetId]);

    // New shots without a take: joined again it would be the same film, but it is no longer whole.
    const [, empty] = await episode.scene(2);
    expect((await episode.get(again.id)).film).toMatchObject({
      isOutdated: false,
      skippedShotIds: [expect.any(String), empty],
      canBeEpisodeVideo: false,
    });
  }, 60_000);

  it('goes on without missing shots, and FINAL names them', async () => {
    const episode = await open();
    expect(await episode.refused()).toBe('NO_TAKES');
    const [shotA, shotB, shotC] = await episode.scene(3);
    expect(await episode.refused()).toBe('NO_TAKES');
    await episode.take(shotA!, one, { isChosen: true });
    const { assetId } = await episode.take(shotC!, two, { isChosen: true });
    await app.prisma.mediaAsset.update({ where: { id: assetId }, data: { status: 'REJECTED' } });

    // 1.1 is chosen, but 480 lines are too few for viewers.
    expect(await episode.refused({ quality: 'FINAL' })).toBe('SHOTS_NOT_READY:1.1,1.2,1.3');
    await episode.ask();
    const film = await episode.join();
    expect(film).toMatchObject({
      status: 'SUCCEEDED',
      film: { skippedShotIds: [shotB, shotC], canBeEpisodeVideo: false, durationMs: 2000 },
    });
    await app.prisma.mediaAsset.update({
      where: { id: assetId },
      data: { rightsType: 'LICENSED', status: 'READY' },
    });
    expect(await episode.refused()).toBe('RIGHTS_DIFFER:1.3');
  }, 60_000);

  it('is not whole with an empty scene in the middle, whatever the takes are', async () => {
    const episode = await open();
    const wide = await small({ width: 720, height: 1280, kbps: 1000 });
    const [first] = await episode.scene(1);
    await episode.scene(0);
    const [third] = await episode.scene(1);
    for (const shotId of [first!, third!]) await episode.take(shotId, wide, { isChosen: true });
    expect(await episode.refused({ quality: 'FINAL' })).toBe('SCENES_NOT_READY:2');
    await episode.ask();
    const film = await episode.join();
    expect(film).toMatchObject({
      status: 'SUCCEEDED',
      film: {
        width: 720,
        skippedShotIds: [],
        missing: [{ sceneNumber: 2, shotNumber: null }],
        canBeEpisodeVideo: false,
        isOutdated: false,
      },
    });
    expect(await auditOf('studio.render.create', film.id)).toMatchObject([
      { after: { skippedShots: [], missing: ['2'] } },
    ]);
  }, 60_000);

  it('leaves out what a corrected script replaced, and keeps the takes of what stayed the same', async () => {
    const episode = await open({ script: scriptWith('Она открывает дверь.') });
    const shots = await episode.fill();
    expect([...shots.keys()]).toEqual(['1.1', '2.1']);
    await episode.take(shots.get('1.1')!, one, { isChosen: true });
    await episode.take(shots.get('2.1')!, two, { isChosen: true });
    const { film: whole } = await episode.ask();
    expect(whole).toMatchObject({ takes: [...shots.values()].map((shotId) => ({ shotId })), missing: [] });

    // The second scene has other words now. Its paid take stays with the old version.
    await episode.approveScript(director, scriptWith('Она закрывает дверь.'));
    expect(await episode.refused({ quality: 'FINAL' })).toBe('SCENES_NOT_READY:2');
    const { film: part } = await episode.ask();
    expect(part).toMatchObject({
      takes: [{ shotId: shots.get('1.1') }],
      skippedShotIds: [],
      missing: [{ sceneNumber: 2, shotNumber: null }],
    });
    const next = await episode.fill();
    expect(next.get('1.1')).toBe(shots.get('1.1'));
    const { film: waiting } = await episode.ask();
    expect(waiting).toMatchObject({ skippedShotIds: [next.get('2.1')], missing: [] });

    // Nothing stays as it was.
    await episode.approveScript(director, 'СЦЕНА 1. НАТ. КЛАДБИЩЕ — УТРО\n\nЗа её спиной стоят люди.');
    expect(await episode.refused()).toBe('NO_TAKES');
  }, 60_000);

  it('refuses what is not built yet', async () => {
    const episode = await open();
    const [shotId] = await episode.scene(1);
    await episode.take(shotId!, one);
    expect(await episode.refused({ timelineVersion: 1 })).toBe('TIMELINE_NOT_AVAILABLE');
    expect(await episode.refused({ languageCode: 'en-US' })).toBe('LANGUAGE_NOT_AVAILABLE');
    expect(await episode.refused({ kind: 'SOCIAL_EXPORT', quality: undefined })).toBe(
      'SOCIAL_EXPORT_NOT_AVAILABLE',
    );
    await expect(episode.ask({ languageCode: 'ru' })).resolves.toMatchObject({ status: 'QUEUED' });
  }, 60_000);

  describe('and the computer', () => {
    let episode: FilmEpisode;
    let shotId: string;
    beforeEach(async () => {
      episode = await open();
      shotId = (await episode.scene(1))[0]!;
      await episode.take(shotId, one, { isChosen: true });
    });

    it('starts nothing when the disk is too full, says how much to free, and goes on afterwards', async () => {
      const disk = jest.spyOn(app.get(FilmLimits), 'freeDisk').mockResolvedValue(100_000_000);
      const program = jest.spyOn(app.get(MediaTools), 'ffmpeg');
      await episode.ask();
      const refused = await episode.join();
      expect(refused).toMatchObject({
        status: 'FAILED',
        // Waiting would not help, so it is not tried again by itself.
        attempts: 1,
        errorCode: 'DISK_FULL',
        errorMessage: 'Not enough disk space. Free 1 GB',
      });
      expect(program).not.toHaveBeenCalled();
      disk.mockRestore();
      program.mockRestore();

      const retried = await author.client.call(api.retryRender, { params: { renderId: refused.id } });
      expect(retried).toMatchObject({ id: refused.id, status: 'QUEUED', errorCode: null });
      await expect(episode.join()).resolves.toMatchObject({ id: refused.id, status: 'SUCCEEDED' });
      expect(await author.client.fail(api.retryRender, { params: { renderId: refused.id } })).toMatchObject({
        code: 'INVALID_STATE',
        details: { currentState: 'SUCCEEDED' },
      });
    }, 60_000);

    it('waits for memory and says so when there is none', async () => {
      const limits = app.get(FilmLimits);
      const memory = jest.spyOn(limits, 'freeMemory').mockReturnValue(1);
      const pause = jest.spyOn(limits, 'pause').mockResolvedValue();
      await episode.ask();
      await expect(episode.join()).resolves.toMatchObject({
        status: 'FAILED',
        attempts: 2,
        errorCode: 'MEMORY_LOW',
        errorMessage: 'Not enough memory. Close other programs',
      });
      pause.mockRestore();
      memory.mockReturnValue(8_000_000_000);
      expect(await episode.films()).toEqual([]);
    }, 60_000);

    it('never blames the take for what this computer could not do', async () => {
      const tools = app.get(MediaTools);
      const full = jest
        .spyOn(tools, 'ffmpeg')
        .mockRejectedValue(new MediaToolError('ffmpeg ended with code -12', 'Cannot allocate memory'));
      const { id } = await episode.ask();
      await expect(episode.join()).resolves.toMatchObject({
        status: 'FAILED',
        attempts: 2,
        errorCode: 'MEMORY_LOW',
        errorMessage: 'Not enough memory. Close other programs',
      });
      full.mockRestore();
      // Another program ends ffmpeg once. The second attempt of the job is enough.
      const killed = jest
        .spyOn(tools, 'ffmpeg')
        .mockRejectedValueOnce(new MediaToolError('ffmpeg ended with code 1', 'Conversion failed!'));
      await author.client.call(api.retryRender, { params: { renderId: id } });
      await expect(episode.join()).resolves.toMatchObject({ id, status: 'SUCCEEDED', attempts: 2 });
      killed.mockRestore();
    }, 60_000);

    it('stops a running film within seconds and keeps nothing of it', async () => {
      const tools = app.get(MediaTools);
      const start = tools.ffmpeg.bind(tools);
      let isEncoding = () => {};
      const encoding = new Promise<void>((resolve) => (isEncoding = resolve));
      // The same program with the same arguments, only fed so slowly that it would need more than a minute.
      const slow = jest.spyOn(tools, 'ffmpeg').mockImplementation((args, options) => {
        if (!args.includes('libx264')) return start(args, options);
        isEncoding();
        return start(['-readrate', '0.02', ...args], options);
      });
      const { id } = await episode.ask();
      const running = app.jobs.drain(['media.render']);
      await encoding;
      // The first fifth is done, and the card can see that while ffmpeg runs.
      let progressPct = 0;
      for (let tries = 0; progressPct === 0 && tries < 60; tries++) {
        await new Promise((resolve) => setTimeout(resolve, 100));
        ({ progressPct } = await episode.get(id));
      }
      expect(progressPct).toBeGreaterThanOrEqual(20);
      expect(progressPct).toBeLessThan(85);
      const pressedAt = Date.now();
      const answer = await author.client.call(api.cancelRender, { params: { renderId: id } });
      expect(answer).toMatchObject({ status: 'RUNNING', cancelRequestedAt: expect.any(String) });
      // Ends only when ffmpeg is gone and its directory is deleted.
      await running;
      expect(Date.now() - pressedAt).toBeLessThan(10_000);
      slow.mockRestore();
      await expect(episode.get(id)).resolves.toMatchObject({ status: 'CANCELLED', outputs: [], attempts: 1 });
      expect(await episode.films()).toEqual([]);
      const records = await app.prisma.auditLog.findMany({
        where: { entityId: id, action: 'studio.render.cancel' },
      });
      expect(records).toMatchObject([{ actorUserId: author.user.id }]);
      // Asking again starts the same job from its beginning.
      await expect(episode.ask()).resolves.toMatchObject({ id, status: 'QUEUED' });
      await expect(episode.join()).resolves.toMatchObject({ id, status: 'SUCCEEDED' });
    }, 60_000);

    it('takes the stored film away again when he cancels in the last moment', async () => {
      const assets = app.get(MediaAssetsService);
      const store = assets.storeVideo.bind(assets);
      const { id } = await episode.ask();
      let stored: StoredFile | undefined;
      const spy = jest.spyOn(assets, 'storeVideo').mockImplementation(async (video, signal, announce) => {
        stored = await store(video, signal, announce);
        expect(await storage.head(stored.ref)).not.toBeNull();
        await author.client.call(api.cancelRender, { params: { renderId: id } });
        return stored;
      });
      await app.jobs.drain(['media.render']);
      spy.mockRestore();
      await expect(episode.get(id)).resolves.toMatchObject({ status: 'CANCELLED' });
      expect(await storage.head(stored!.ref)).toBeNull();
      expect(await storage.head({ bucket: 'private', key: `i/${stored!.id}/360.webp` })).toBeNull();
      expect(await episode.films()).toEqual([]);
    }, 60_000);

    it('finds the film that a killed process had stored, and keeps nothing of it', async () => {
      const assets = app.get(MediaAssetsService);
      const store = assets.storeVideo.bind(assets);
      const stored: StoredFile[] = [];
      let wakeUp = (_: Error) => {};
      const gone = new Promise<never>((_, reject) => (wakeUp = reject));
      const spy = jest.spyOn(assets, 'storeVideo').mockImplementation(async (video, signal, announce) => {
        stored.push(await store(video, signal, announce));
        return gone;
      });
      const isThere = async ({ ref }: StoredFile) => (await storage.head(ref)) !== null;
      const { id } = await episode.ask();
      const dead: Promise<void>[] = [];
      for (const attempt of [1, 2]) {
        dead.push(app.asSystem(() => app.get(RenderService).run(id, new AbortController().signal)));
        while (stored.length < attempt) await new Promise((resolve) => setTimeout(resolve, 20));
        expect(await isThere(stored[attempt - 1]!)).toBe(true);
        // The second attempt took away what the first one left.
        if (attempt === 2) expect(await isThere(stored[0]!)).toBe(false);
        app.clock.advance(4 * MINUTE);
        await app.jobs.runCron('media.sweep');
        await expect(episode.get(id)).resolves.toMatchObject({
          status: attempt === 1 ? 'QUEUED' : 'FAILED',
          errorCode: 'WORKER_LOST',
        });
      }
      // Nobody tries it a third time, so the last one went with the job.
      expect(await isThere(stored[1]!)).toBe(false);
      spy.mockRestore();
      wakeUp(new Error('The process is gone'));
      await Promise.all(dead);

      await author.client.call(api.retryRender, { params: { renderId: id } });
      const film = await episode.join();
      expect(film).toMatchObject({ id, status: 'SUCCEEDED' });
      expect((await episode.films()).map((file) => file.id)).toEqual([film.outputs[0]!.assetId]);
      const { params } = await app.prisma.renderJob.findUniqueOrThrow({ where: { id } });
      expect(params).not.toHaveProperty('stored');
    }, 60_000);

    it('ends a waiting film at once, also when another one is wanted', async () => {
      const first = await episode.ask();
      await expect(
        author.client.call(api.cancelRender, { params: { renderId: first.id } }),
      ).resolves.toMatchObject({ status: 'CANCELLED' });
      await episode.ask();
      await episode.take(shotId, two, { isChosen: true });
      const second = await episode.ask();
      expect(second.id).not.toBe(first.id);
      await expect(episode.get(first.id)).resolves.toMatchObject({ status: 'CANCELLED' });
      expect(await auditOf('studio.render.cancel', first.id)).toMatchObject([
        { before: { status: 'QUEUED' } },
        {
          actorUserId: author.user.id,
          before: { status: 'QUEUED' },
          after: { episodeId: episode.id, replacedBy: second.id },
        },
      ]);
      await expect(episode.join()).resolves.toMatchObject({ id: second.id, status: 'SUCCEEDED' });
    }, 60_000);

    it('starts nothing again for a take that may not be used any more, or for an episode that is gone', async () => {
      const { id, film } = await episode.ask();
      const params = { renderId: id };
      await author.client.call(api.cancelRender, { params });
      const refused = async () =>
        (await author.client.fail(api.retryRender, { params })) as { code: string; details: unknown };
      const notReady = { code: 'INVALID_STATE', details: { currentState: 'SHOTS_NOT_READY:1.1' } };

      const { resultId } = film!.takes[0]!;
      const setResult = (safetyStatus: 'BLOCKED' | 'PASSED') =>
        app.prisma.generationResult.update({ where: { id: resultId }, data: { safetyStatus } });
      const { assetId } = await setResult('BLOCKED');
      expect(await refused()).toMatchObject(notReady);
      await setResult('PASSED');
      const setFile = (status: 'REJECTED' | 'READY') =>
        app.prisma.mediaAsset.update({ where: { id: assetId! }, data: { status } });
      await setFile('REJECTED');
      expect(await refused()).toMatchObject(notReady);
      await setFile('READY');

      const setDeleted = (deletedAt: Date | null) =>
        app.prisma.episode.update({ where: { id: episode.id }, data: { deletedAt } });
      await setDeleted(new Date());
      expect(await refused()).toMatchObject({ code: 'NOT_FOUND' });
      await setDeleted(null);
      await expect(episode.get(id)).resolves.toMatchObject({ status: 'CANCELLED' });
      await author.client.call(api.retryRender, { params });
      await expect(episode.join()).resolves.toMatchObject({ id, status: 'SUCCEEDED' });
    }, 60_000);

    it('names the shot whose file is gone or damaged, also where ffmpeg would not notice', async () => {
      // The index stands at the front, so ffmpeg opens every part of this file and ends without an error.
      const whole = await small({ seconds: 5, isStreamable: true });
      const { assetId } = await episode.take(shotId, whole, { isChosen: true });
      const hole = Buffer.from(whole);
      hole.fill(0, Math.floor(whole.length * 0.4), Math.floor(whole.length * 0.6));
      const ref = await refOf(assetId);
      const replace = (bytes: Buffer) => storage.put(ref, bytes, { contentType: 'video/mp4' });
      const program = jest.spyOn(app.get(MediaTools), 'ffmpeg');
      await episode.ask();
      await storage.delete(ref);
      const failed = {
        status: 'FAILED',
        attempts: 1,
        errorCode: 'TAKE_NOT_READABLE',
        errorMessage: 'Shot 1.1 does not open. Film it again',
      };
      await expect(episode.join()).resolves.toMatchObject(failed);
      for (const bytes of [whole.subarray(0, Math.floor(whole.length * 0.45)), hole]) {
        await replace(bytes);
        await episode.ask();
        await expect(episode.join()).resolves.toMatchObject(failed);
      }
      expect(program).not.toHaveBeenCalled();
      program.mockRestore();

      // It breaks between the measuring and the cut.
      await replace(whole);
      const tools = app.get(MediaTools);
      const start = tools.ffmpeg.bind(tools);
      const spy = jest.spyOn(tools, 'ffmpeg').mockImplementationOnce(async (args, options) => {
        const measured = await start(args, options);
        await replace(hole);
        return measured;
      });
      await episode.ask();
      await expect(episode.join()).resolves.toMatchObject(failed);
      expect(spy).toHaveBeenCalledTimes(1);
      spy.mockRestore();
      await replace(whole);
      await episode.ask();
      await expect(episode.join()).resolves.toMatchObject({
        status: 'SUCCEEDED',
        film: { durationMs: 5000 },
      });
    }, 60_000);
  });

  it('becomes the video of the episode, passes the quality check there, and is never removed as an old film', async () => {
    const episode = await open({ title: 'Чужая: ночь / 1?' });
    const [shotA, shotB] = await episode.scene(2);
    const wide = { width: 720, height: 1280, kbps: 1500 };
    await episode.take(shotA!, await small(wide), { isChosen: true });
    await episode.take(shotB!, await small({ ...wide, picture: 'testsrc' }), { isChosen: true });
    const { id: finalId } = await episode.ask({ quality: 'FINAL' });
    // Somebody only wants to look at it while it waits. What was asked for stays.
    await expect(episode.ask()).resolves.toMatchObject({ id: finalId, status: 'QUEUED', quality: 'FINAL' });
    const film = await episode.join();
    expect(film).toMatchObject({
      id: finalId,
      status: 'SUCCEEDED',
      quality: 'FINAL',
      film: { width: 720, height: 1280, durationMs: 4000, canBeEpisodeVideo: true, isOutdated: false },
    });
    // The same film for a person who only wants to look at it.
    await expect(episode.ask()).resolves.toMatchObject({ id: film.id, quality: 'FINAL' });
    const { assetId } = film.outputs[0]!;
    expect(await download(assetId)).toContain('Чужая ночь 1, серия 1.mp4');

    const params = { episodeId: episode.id };
    await author.client.call(media.setEpisodeSource, { params, body: { assetId } });
    expect((await app.jobs.drain(['media.render'])).failed).toEqual([]);
    const { videoAssets, audioTracks } = await author.client.call(media.getEpisodeMedia, { params });
    expect(videoAssets).toMatchObject([{ status: 'READY', isCurrent: true, sourceAssetId: assetId }]);
    expect(audioTracks).toHaveLength(1);
    const report = await app.prisma.qcReport.findFirstOrThrow({
      where: { videoAssetId: videoAssets[0]!.id, subjectType: 'VIDEO_ASSET' },
      orderBy: { createdAt: 'desc' },
    });
    expect(report).toMatchObject({ blockingFailures: 0 });
    expect(report.result).not.toBe('FAIL');

    await episode.take(shotB!, await small({ ...wide, picture: 'smptebars' }), { isChosen: true });
    await episode.ask();
    const next = await episode.join();
    expect(next).toMatchObject({ status: 'SUCCEEDED' });
    expect(next.id).not.toBe(film.id);
    const kept = (await episode.films()).map(({ id }) => id).sort();
    expect(kept).toEqual([assetId, next.outputs[0]!.assetId].sort());
    const after = await author.client.call(media.getEpisodeMedia, { params });
    expect(after.videoAssets).toMatchObject([{ status: 'READY', isCurrent: true }]);
  }, 180_000);

  it('shows a take that is black, and refuses it for a film that is meant to be final', async () => {
    const episode = await open();
    const [shotA, shotB] = await episode.scene(2);
    const wide = { width: 720, height: 1280, kbps: 500 };
    await episode.take(shotA!, await small(wide), { isChosen: true });
    await episode.take(shotB!, await small({ ...wide, picture: 'color=c=black' }), { isChosen: true });
    await episode.ask({ quality: 'FINAL' });
    const refused = await episode.join();
    expect(refused).toMatchObject({
      status: 'FAILED',
      errorCode: 'TAKE_BLACK',
      errorMessage: 'Shot 1.2 is black. Film it again',
    });
    await expect(episode.ask()).resolves.toMatchObject({ id: refused.id, quality: 'PREVIEW' });
    const film = await episode.join();
    expect(film).toMatchObject({
      status: 'SUCCEEDED',
      film: { durationMs: 4000, notes: expect.arrayContaining([{ code: 'BLACK', shotId: shotB }]) },
    });
    expect(await episode.refused({ quality: 'FINAL' })).toBe('TAKE_BLACK:1.2');
  }, 60_000);

  describe('belongs to its project', () => {
    let episode: FilmEpisode;
    let film: RenderJob;
    beforeAll(async () => {
      episode = await open();
      const [shotId] = await episode.scene(1);
      await episode.take(shotId!, one, { isChosen: true });
      film = await episode.ask();
    }, 60_000);

    it('and does not exist for another creator', async () => {
      const stranger = await app.make.staff('creator');
      const params = { renderId: film.id };
      for (const route of [api.getRender, api.cancelRender, api.retryRender]) {
        expect(await stranger.client.fail(route, { params })).toMatchObject({ status: 404 });
      }
      const request = {
        params: { episodeId: episode.id },
        body: { kind: 'EPISODE_ASSEMBLY', quality: 'PREVIEW' } as const,
      };
      expect(await stranger.client.fail(api.createRender, request)).toMatchObject({ status: 404 });
      const query = { episodeId: episode.id };
      await expect(stranger.client.call(api.listRenders, { query })).resolves.toEqual({
        items: [],
        nextCursor: null,
      });
      await expect(episode.get(film.id)).resolves.toMatchObject({ status: 'QUEUED' });
    });

    it('and needs the right to generate: who runs the queue may look and stop, but not start', async () => {
      const operator = await app.make.staff('ai_ops');
      const params = { renderId: film.id };
      await expect(operator.client.call(api.getRender, { params })).resolves.toMatchObject({ id: film.id });
      const request = {
        params: { episodeId: episode.id },
        body: { kind: 'EPISODE_ASSEMBLY', quality: 'PREVIEW' } as const,
      };
      expect(await operator.client.fail(api.createRender, request)).toMatchObject({ status: 403 });
      await expect(operator.client.call(api.cancelRender, { params })).resolves.toMatchObject({
        status: 'CANCELLED',
      });
      expect(await operator.client.fail(api.retryRender, { params })).toMatchObject({ status: 403 });

      const moderator = await app.make.staff('moderator');
      expect(await moderator.client.fail(api.createRender, request)).toMatchObject({ status: 403 });
      for (const route of [api.getRender, api.cancelRender, api.retryRender]) {
        expect(await moderator.client.fail(route, { params })).toMatchObject({ status: 403 });
      }
      expect(await moderator.client.fail(api.listRenders)).toMatchObject({ status: 403 });
    });

    it('and is listed page by page with every other render of it, which has no film', async () => {
      await app.prisma.renderJob.create({
        data: {
          kind: 'THUMBNAILS',
          status: 'SUCCEEDED',
          idempotencyKey: `films-test:${randomUUID()}`,
          episodeId: episode.id,
          projectId: episode.projectId,
          params: {},
          inputHash: 'c'.repeat(64),
          queuedAt: new Date(app.clock.now().getTime() + 60_000),
        },
      });
      const query = { episodeId: episode.id, limit: 1 };
      const first = await author.client.call(api.listRenders, { query });
      expect(first.items).toMatchObject([{ kind: 'THUMBNAILS', film: null, requestedBy: null }]);
      const second = await author.client.call(api.listRenders, {
        query: { ...query, cursor: first.nextCursor! },
      });
      expect(second.items).toMatchObject([{ id: film.id, film: { width: 480 } }]);
      expect(second.nextCursor).toBeNull();
    });
  });
});

/** The picture goes on for two seconds, the sound stops after one. */
async function shortSound(clips: Clips): Promise<Buffer> {
  const source = await clips.save(
    await clips.video({ seconds: 2, width: 480, height: 854, rate: 24, kbps: 600 }),
    'mp4',
  );
  const target = await clips.save(Buffer.alloc(0), 'mp4');
  await ffmpeg(
    ...['-v', 'error', '-i', source, '-t', '1', '-i', source, '-map', '0:v', '-map', '1:a'],
    ...['-c', 'copy', target],
  );
  return readFile(target);
}
