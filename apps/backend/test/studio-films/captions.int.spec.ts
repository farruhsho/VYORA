import { UNBOUND_ROUTE_IDS, routes, type RenderJob, type RouteDef } from '@platform/contracts';
import type { EpisodeCaptions, SaveCaptionsRequest } from '@platform/contracts/dist/captions-schema';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { RouteRegistry } from '../../src/kernel/http/route.registry';
import { StorageService } from '../../src/kernel/storage/storage.service';
import { Clips, ffmpeg, type ClipOptions } from '../../src/modules/media/clips.fixture-spec';
import { TracksService } from '../../src/modules/media/tracks.service';
import { FilmLimits } from '../../src/modules/studio/timeline/film-limits';
import { TestApp, type SignedIn } from '../harness';
import { FilmEpisode } from './film-episode.fixture-spec';

const { captions: api, media } = routes;

/** Three shots of two seconds, as the skill writes them. Nobody speaks in the second. */
const SCRIPT = `ИНТ. БАССЕЙН — НОЧЬ

ШОТ 01 · 5 с · крупный · Глеб выходит из воды
Действие: Глеб держится за бортик.
Реплика: Глеб, тихо, хрипло; короткая пауза перед «утонул»: «Ты сказала, что я утонул?»
ПРОМПТ: A man in a pool.

ШОТ 02 · 5 с · Вода
Действие: Вода успокаивается.
Реплика: без слов
ПРОМПТ: Water.

ШОТ 03 · 5 с · Инга на берегу
Действие: Инга отступает.
Реплика: Инга (за кадром), шёпотом: «Тебя нашли.»
ПРОМПТ: A woman steps back.`;

/** The subtitles of an episode, over HTTP, with a film that a real ffmpeg has joined from small synthetic clips. */
describe('the subtitles of an episode', () => {
  let app: TestApp;
  let clips: Clips;
  let author: SignedIn;
  let director: SignedIn;
  let one: Buffer;
  let two: Buffer;
  let wide: Buffer;
  let wideTwo: Buffer;

  const small = (options: ClipOptions = {}) =>
    clips.video({ seconds: 2, width: 480, height: 854, rate: 24, kbps: 600, ...options });
  /** The shots of the script on the board, each with a take, and the film of them. */
  const filmed = async (clip = one, script = SCRIPT) => {
    const episode = await FilmEpisode.open(app, author, director, { script });
    const shots = [...(await episode.fill()).values()];
    const takes: { resultId: string; assetId: string }[] = [];
    for (const shotId of shots) takes.push(await episode.take(shotId, clip, { isChosen: true }));
    await episode.ask();
    const film = await episode.join();
    expect(film.status).toBe('SUCCEEDED');
    return { episode, shots, takes, film };
  };
  const get = ({ id }: FilmEpisode, who = author): Promise<EpisodeCaptions> =>
    who.client.call(api.getEpisodeCaptions, { params: { episodeId: id } });
  type Opened = Pick<EpisodeCaptions, 'renderId' | 'savedAt' | 'lines'>;
  const request = (
    { id }: FilmEpisode,
    { renderId, savedAt, lines }: Opened,
    idempotencyKey: string = randomUUID(),
  ) => ({
    params: { episodeId: id },
    body: { renderId: renderId!, savedAt, lines } satisfies SaveCaptionsRequest,
    idempotencyKey,
  });
  const save = (episode: FilmEpisode, captions: EpisodeCaptions, key?: string): Promise<EpisodeCaptions> =>
    author.client.call(api.saveEpisodeCaptions, request(episode, captions, key));
  const refused = async (episode: FilmEpisode, captions: Opened) => {
    const error = await author.client.fail(api.saveEpisodeCaptions, request(episode, captions));
    expect(error).toMatchObject({ status: 409, code: 'INVALID_STATE' });
    return (error.details as { currentState: string }).currentState;
  };
  const withLine = (
    captions: EpisodeCaptions,
    index: number,
    change: Partial<EpisodeCaptions['lines'][number]>,
  ): EpisodeCaptions => ({
    ...captions,
    lines: captions.lines.map((line, at) => (at === index ? { ...line, ...change } : line)),
  });
  const files = (episode: FilmEpisode) =>
    app.prisma.mediaAsset.findMany({
      where: { projectId: episode.projectId, kind: 'SUBTITLE', deletedAt: null },
      orderBy: { createdAt: 'asc' },
    });
  const tracks = ({ id: episodeId }: FilmEpisode) =>
    app.prisma.subtitleTrack.findMany({ where: { episodeId }, orderBy: { version: 'asc' } });
  const download = async (assetId: string) => {
    const { url } = await author.client.call(media.createAssetAccessUrl, {
      params: { assetId },
      body: { disposition: 'ATTACHMENT' },
    });
    const response = await fetch(url.replace(/^https?:\/\/[^/]+/, app.url));
    expect(response.status).toBe(200);
    const name = decodeURIComponent(response.headers.get('content-disposition')!);
    return { name, content: await response.text() };
  };
  const setVideo = ({ id }: FilmEpisode, { outputs }: RenderJob) =>
    author.client.call(media.setEpisodeSource, {
      params: { episodeId: id },
      body: { assetId: outputs[0]!.assetId! },
    });
  const settle = async () =>
    expect((await app.jobs.drain(['media.render', 'events.handle'])).failed).toEqual([]);

  beforeAll(async () => {
    clips = await Clips.open();
    app = await TestApp.start();
    author = await app.make.staff('creator');
    director = await app.make.staff('owner');
    one = await small();
    two = await small({ picture: 'testsrc' });
    wide = await small({ width: 720, height: 1280, kbps: 1500 });
    wideTwo = await small({ width: 720, height: 1280, kbps: 1500, picture: 'testsrc' });
  }, 180_000);
  afterAll(async () => {
    await app?.close();
    await clips?.close();
  });
  beforeEach(() => {
    jest.spyOn(app.get(FilmLimits), 'freeMemory').mockReturnValue(8_000_000_000);
  });
  afterEach(() => jest.restoreAllMocks());

  it('binds its routes once and closes them to anonymous callers', async () => {
    const bound = app
      .get(RouteRegistry)
      .list()
      .map(({ route }) => route.id);
    for (const route of Object.values<RouteDef>(api)) {
      expect(bound.filter((id) => id === route.id)).toHaveLength(1);
      expect(UNBOUND_ROUTE_IDS.has(route.id)).toBe(false);
      const path = `/api/v1${route.path.replace(/:[a-zA-Z]+/g, randomUUID())}`;
      expect([route.id, (await app.client().request(route.method, path)).status]).toEqual([route.id, 401]);
    }
  });

  it('come from the script, each in its shot, and become a file when a person has looked at them', async () => {
    const { episode, shots, film } = await filmed();
    const suggested = await get(episode);
    expect(suggested).toMatchObject({
      state: 'SUGGESTED',
      reason: null,
      languageCode: 'ru',
      renderId: film.id,
      filmAssetId: film.outputs[0]!.assetId,
      maxReadingCps: 20,
      savedAt: null,
      fileAssetId: null,
      forViewers: null,
      shots: [
        { shotId: shots[0], startMs: 0, endMs: 2000 },
        { shotId: shots[2], startMs: 4000, endMs: 6000 },
      ],
      lines: [
        { shotId: shots[0], said: 'Ты сказала, что я утонул?', atMs: 80, isRemoved: false },
        { shotId: shots[2], said: 'Тебя нашли.', text: 'Тебя нашли.', atMs: 80, isRemoved: false },
      ],
    });

    const changed = withLine(withLine(suggested, 0, { text: ' Ты сказала,  что я <утонул>? ' }), 1, {
      atMs: 580,
    });
    const saved = await save(episode, changed);
    expect(saved).toMatchObject({
      state: 'SAVED',
      savedAt: expect.any(String),
      // This film is too small to become the video of the episode, so nothing is said about viewers.
      forViewers: null,
      lines: [
        { said: 'Ты сказала, что я утонул?', text: 'Ты сказала, что я утонул ?' },
        { text: 'Тебя нашли.', atMs: 580 },
      ],
    });
    await expect(get(episode)).resolves.toEqual(saved);
    const { name, content } = await download(saved.fileAssetId!);
    expect(name).toContain('Завтра тебя хоронят, серия 1.srt');
    expect(content).toBe(
      [
        '1',
        '00:00:00,080 --> 00:00:01,920',
        'Ты сказала, что я утонул ?',
        '',
        '2',
        '00:00:04,580 --> 00:00:05,920',
        'Тебя нашли.',
        '',
      ].join('\r\n'),
    );
    await expect(files(episode)).resolves.toMatchObject([
      { mimeType: 'application/x-subrip', rightsType: 'ORIGINAL_AI', isTest: true, status: 'READY' },
    ]);
    await expect(
      app.prisma.auditLog.findMany({ where: { entityId: film.id, action: 'studio.captions.save' } }),
    ).resolves.toMatchObject([
      { actorUserId: author.user.id, after: { lines: 2, corrected: 1, removed: 0, duplicate: false } },
    ]);
    expect(await tracks(episode)).toEqual([]);

    // The same film, asked for once more, keeps them.
    await expect(episode.ask()).resolves.toMatchObject({ id: film.id });
    await expect(get(episode)).resolves.toEqual(saved);
  }, 60_000);

  it('make one file from several presses, and another one only for other lines', async () => {
    const { episode } = await filmed();
    const suggested = await get(episode);
    const key = randomUUID();
    const answers = await Promise.all([
      save(episode, suggested, key),
      save(episode, suggested, key),
      save(episode, suggested),
      save(episode, suggested),
    ]);
    expect(new Set(answers.map(({ fileAssetId }) => fileAssetId)).size).toBe(1);
    expect(await files(episode)).toHaveLength(1);

    const removed = await save(episode, withLine(answers[0]!, 0, { text: '   ' }));
    expect(removed.lines).toMatchObject([
      { text: 'Ты сказала, что я утонул?', isRemoved: true },
      { isRemoved: false },
    ]);
    // Nobody used the first file.
    expect((await files(episode)).map(({ id }) => id)).toEqual([removed.fileAssetId]);
    expect((await download(removed.fileAssetId!)).content).toContain('1\r\n00:00:04,080 --> 00:00:05,920');
  }, 60_000);

  it('have the words of everybody who speaks in a shot', async () => {
    const script = SCRIPT.replace('«Тебя нашли.»', '«Кто там?» Пауза. «Кто?»\nГлеб: «Это я.»');
    const { episode, shots } = await filmed(one, script);
    expect((await get(episode)).lines).toMatchObject([
      { shotId: shots[0], said: 'Ты сказала, что я утонул?' },
      { shotId: shots[2], said: 'Кто там? Кто?' },
      { shotId: shots[2], said: 'Это я.' },
    ]);
  }, 60_000);

  it('keep what was corrected in another window', async () => {
    const { episode } = await filmed();
    const opened = await get(episode);
    const phone = await save(episode, withLine(opened, 1, { text: 'Тебя ищут.' }));
    app.clock.advance(1000);
    // The other window was opened before that, and knows nothing of it.
    expect(await refused(episode, opened)).toBe('LINES_CHANGED');
    await expect(get(episode)).resolves.toEqual(phone);
    // The answer to the first window was lost on the way, and he presses once more.
    await expect(save(episode, { ...phone, savedAt: null })).resolves.toEqual(phone);

    const next = await save(episode, withLine(phone, 1, { text: 'Тебя уже ищут.' }));
    expect(next.savedAt).not.toBe(phone.savedAt);
    expect(await refused(episode, withLine(phone, 0, { text: 'Да.' }))).toBe('LINES_CHANGED');
    expect(await files(episode)).toHaveLength(1);
  }, 60_000);

  it('refuse lines that are not of this film', async () => {
    const { episode, takes, shots } = await filmed();
    const captions = await get(episode);
    const { renderId, savedAt, lines } = captions;
    expect(await refused(episode, { ...captions, renderId: randomUUID() })).toBe('FILM_CHANGED');
    expect(await refused(episode, { renderId, savedAt, lines: lines.slice(1) })).toBe('FILM_CHANGED');
    expect(await refused(episode, { renderId, savedAt, lines: [...lines].reverse() })).toBe('FILM_CHANGED');
    expect(await refused(episode, withLine(captions, 0, { said: 'Другие слова' }))).toBe('FILM_CHANGED');
    expect(await refused(episode, withLine(captions, 0, { atMs: 3000 }))).toBe('LINES_OUT_OF_PLACE');
    const none = lines.map((line) => ({ ...line, isRemoved: true }));
    expect(await refused(episode, { renderId, savedAt, lines: none })).toBe('NO_LINES');
    const long = request(episode, withLine(captions, 0, { text: 'а'.repeat(301) }));
    await expect(author.client.fail(api.saveEpisodeCaptions, long)).resolves.toMatchObject({ status: 422 });
    expect(await files(episode)).toEqual([]);
    expect(
      await app.prisma.mediaAsset.count({ where: { projectId: episode.projectId, kind: 'SUBTITLE' } }),
    ).toBe(0);
    // The take of the first shot was replaced while he looked at the lines.
    await episode.take(shots[0]!, two, { isChosen: true });
    await episode.ask();
    await episode.join();
    expect(await refused(episode, captions)).toBe('FILM_CHANGED');
    expect(takes).toHaveLength(3);
  }, 60_000);

  it('are old after a new film, and keep his words there', async () => {
    const { episode, shots } = await filmed();
    const suggested = await get(episode);
    const changed = withLine(withLine(suggested, 0, { text: 'Сказала, что я утонул?', atMs: 580 }), 1, {
      atMs: 580,
    });
    await save(episode, changed);

    await episode.take(shots[0]!, two, { isChosen: true });
    // Another take was chosen. Until it is joined, the film and its subtitles are what they were.
    await expect(get(episode)).resolves.toMatchObject({ state: 'SAVED' });
    await episode.ask();
    const film = await episode.join();
    const old = await get(episode);
    expect(old).toMatchObject({
      state: 'OUTDATED',
      renderId: film.id,
      savedAt: null,
      fileAssetId: null,
      lines: [
        // Another take: his words stay, their place in time does not.
        { text: 'Сказала, что я утонул?', atMs: 80 },
        // The same take.
        { text: 'Тебя нашли.', atMs: 580 },
      ],
    });
    await expect(save(episode, old)).resolves.toMatchObject({ state: 'SAVED', renderId: film.id });
  }, 60_000);

  it('are a track of the episode as soon as the film is its video, once for every change', async () => {
    const { episode, film } = await filmed(wide);
    const saved = await save(episode, await get(episode));
    expect(saved.forViewers).toBe('NOT_EPISODE_VIDEO');

    await setVideo(episode, film);
    await expect(get(episode)).resolves.toMatchObject({ forViewers: 'WITH_EPISODE' });
    expect(await tracks(episode)).toEqual([]);
    await settle();
    const [track, ...others] = await tracks(episode);
    expect(others).toEqual([]);
    expect(track).toMatchObject({
      languageCode: 'ru',
      kind: 'SUBTITLES',
      label: 'Русский',
      state: 'IN_REVIEW',
      assetId: saved.fileAssetId,
      cueCount: 2,
      isMachineTranslated: false,
    });
    const { body } = await app.get(StorageService).get({
      bucket: 'media',
      key: track!.playlistPath!.replace(/[^/]+$/, 'subtitles.vtt'),
    });
    let vtt = '';
    for await (const chunk of body) vtt += (chunk as Buffer).toString('utf8');
    expect(vtt).toContain('00:00:04.080 --> 00:00:05.920\nТебя нашли.');

    // The same lines again: the same track. Another word: the next version.
    await save(episode, saved);
    expect(await tracks(episode)).toHaveLength(1);
    const next = await save(episode, withLine(saved, 1, { text: 'Тебя нашли' }));
    await settle();
    expect(next.forViewers).toBe('WITH_EPISODE');
    expect(await tracks(episode)).toMatchObject([
      { version: 1, assetId: saved.fileAssetId },
      { version: 2, assetId: next.fileAssetId, state: 'IN_REVIEW' },
    ]);
    // The file of a track stays.
    expect(await files(episode)).toHaveLength(2);

    // What the publication of the episode does with the sound and the captions of its own language.
    const publish = () =>
      app.asSystem(() =>
        app.prisma.inTransaction((tx) => app.get(TracksService).publishOriginal(tx, episode.id, null)),
      );
    await publish();
    const at = app.clock.now();
    await app.prisma.episode.update({
      where: { id: episode.id },
      data: { status: 'PUBLISHED', publishedAt: at, firstPublishedAt: at, sequenceIndex: 1 },
    });
    await expect(get(episode)).resolves.toMatchObject({ forViewers: 'ON' });
    // Nothing publishes a track that comes later.
    const late = await save(episode, withLine(next, 1, { text: 'Нашли тебя.' }));
    await settle();
    expect(late.forViewers).toBe('NOT_RELEASED');
    expect((await tracks(episode)).map(({ state }) => state)).toEqual([
      'SUPERSEDED',
      'PUBLISHED',
      'IN_REVIEW',
    ]);
  }, 180_000);

  it('go with his newest words between two films that were both the video of the episode', async () => {
    const { episode, shots, takes, film: first } = await filmed(wide);
    await setVideo(episode, first);
    const taken = await episode.take(shots[0]!, wideTwo, { isChosen: true });
    await episode.ask();
    const second = await episode.join();
    await settle();
    await setVideo(episode, second);
    await settle();
    /** He chooses the other take of the first shot again. Both films are there already. */
    const goTo = async (film: RenderJob) => {
      await episode.choose(shots[0]!, (film.id === first.id ? takes[0]! : taken).resultId);
      app.clock.advance(1000);
      await expect(episode.ask()).resolves.toMatchObject({ id: film.id, status: 'SUCCEEDED' });
      return get(episode);
    };
    const say = async (text: string) => {
      app.clock.advance(1000);
      return save(episode, withLine(await get(episode), 1, { text }));
    };
    const trackFiles = async () => {
      await settle();
      return (await tracks(episode)).map(({ assetId }) => assetId);
    };

    // The second film is the video. The first one gets its subtitles while it is not.
    const inSecond = await say('Тебя ищут.');
    expect(inSecond.forViewers).toBe('WITH_EPISODE');
    await expect(goTo(first)).resolves.toMatchObject({
      state: 'OUTDATED',
      savedAt: null,
      lines: [{}, { text: 'Тебя ищут.' }],
    });
    const inFirst = await say('Тебя ищут!');
    expect(inFirst).toMatchObject({ state: 'SAVED', forViewers: 'NOT_EPISODE_VIDEO' });

    // Its package is there already, so no `render.finished` comes.
    app.clock.advance(3 * 60_000);
    await expect(setVideo(episode, first)).resolves.toMatchObject({ status: 'READY' });
    await expect(get(episode)).resolves.toMatchObject({ forViewers: 'WITH_EPISODE' });
    const files = [inSecond.fileAssetId, inFirst.fileAssetId];
    expect(await trackFiles()).toEqual(files);
    // The same video once more: the same track.
    await setVideo(episode, first);
    expect(await trackFiles()).toEqual(files);
    app.clock.advance(3 * 60_000);
    await expect(get(episode)).resolves.toMatchObject({ forViewers: 'WITH_EPISODE' });

    // The second film was saved before. What he has corrected since comes along, and he looks at it once more.
    await expect(goTo(second)).resolves.toMatchObject({
      state: 'OUTDATED',
      renderId: second.id,
      savedAt: inSecond.savedAt,
      lines: [{ text: 'Ты сказала, что я утонул?' }, { text: 'Тебя ищут!' }],
    });
    const again = await say('Тебя ищут!');
    expect(again).toMatchObject({ state: 'SAVED', forViewers: 'NOT_EPISODE_VIDEO' });
    // The same words in both: nothing is old.
    await expect(goTo(first)).resolves.toEqual({ ...inFirst, forViewers: 'WITH_EPISODE' });
    // The older track of the second film makes room for the newer lines.
    await setVideo(episode, second);
    files.push(again.fileAssetId);
    expect(await trackFiles()).toEqual(files);

    // Old words are not given to viewers without a question.
    await say('Нашли тебя.');
    await goTo(second);
    files.push((await say('Нашли.')).fileAssetId);
    await expect(goTo(first)).resolves.toMatchObject({ state: 'OUTDATED' });
    await setVideo(episode, first);
    expect(await trackFiles()).toEqual(files);
    const last = await say('Нашли.');
    expect(last.forViewers).toBe('WITH_EPISODE');
    files.push(last.fileAssetId);
    expect(await trackFiles()).toEqual(files);

    // The file of a track that somebody has uploaded for this video stays, although newer lines were saved.
    await app.prisma.mediaAsset.update({
      where: { id: last.fileAssetId! },
      data: { uploadedById: author.user.id, scanStatus: 'CLEAN' },
    });
    await setVideo(episode, second);
    await say('Нашли!');
    await setVideo(episode, first);
    expect(await trackFiles()).toEqual(files);
  }, 180_000);

  it('say why there are none', async () => {
    const empty = await FilmEpisode.open(app, author, director);
    await expect(get(empty)).resolves.toMatchObject({ state: 'NONE', reason: 'NO_FILM', lines: [] });
    expect(await refused(empty, { renderId: randomUUID(), savedAt: null, lines: anyLines() })).toBe(
      'NO_FILM',
    );

    const silent = await filmed(one, SCRIPT.replace(/Реплика: .*/g, 'Реплика: без слов'));
    await expect(get(silent.episode)).resolves.toMatchObject({ state: 'NONE', reason: 'NO_WORDS' });

    // The episode has got another shot since. What is said there is not known yet.
    const { sceneId } = await app.prisma.shot.findUniqueOrThrow({ where: { id: silent.shots[0]! } });
    await author.client.call(routes.studio.createShot, { params: { sceneId }, body: { durationMs: 2000 } });
    await expect(get(silent.episode)).resolves.toMatchObject({ state: 'NONE', reason: 'NOT_WHOLE' });

    // Only the first shot is filmed. Nobody speaks in it, but the script has lines.
    const script = SCRIPT.replace(/Реплика: Глеб.*/, 'Реплика: без слов');
    const partial = await FilmEpisode.open(app, author, director, { script });
    const [first] = (await partial.fill()).values();
    await partial.take(first!, one, { isChosen: true });
    await partial.ask();
    await expect(partial.join()).resolves.toMatchObject({ film: { skippedShotIds: [{}, {}] } });
    await expect(get(partial)).resolves.toMatchObject({ state: 'NONE', reason: 'NOT_WHOLE', lines: [] });

    // Shots that a person made himself say nothing.
    const [shotId] = await empty.scene(1);
    await empty.take(shotId!, one, { isChosen: true });
    await empty.ask();
    await empty.join();
    await expect(get(empty)).resolves.toMatchObject({ state: 'NONE', reason: 'NO_SCRIPT', lines: [] });

    function anyLines() {
      return [{ shotId: randomUUID(), said: 'Да', text: 'Да', atMs: 0, isRemoved: false }];
    }
  }, 60_000);

  it('belong to the project, and need the right to change the episode', async () => {
    const { episode } = await filmed();
    const captions = await get(episode);
    const params = { episodeId: episode.id };
    const stranger = await app.make.staff('creator');
    const moderator = await app.make.staff('moderator');
    expect(await stranger.client.fail(api.getEpisodeCaptions, { params })).toMatchObject({ status: 404 });
    expect(await stranger.client.fail(api.saveEpisodeCaptions, request(episode, captions))).toMatchObject({
      status: 404,
    });
    expect(await moderator.client.fail(api.getEpisodeCaptions, { params })).toMatchObject({ status: 403 });
    expect(await moderator.client.fail(api.saveEpisodeCaptions, request(episode, captions))).toMatchObject({
      status: 403,
    });
    await expect(get(episode, director)).resolves.toMatchObject({ state: 'SUGGESTED' });
  }, 60_000);

  it('count from the frames that are left of a take', async () => {
    // A quarter of a second of silent black at the start of the first take is cut away.
    const black = await clips.save(Buffer.alloc(0), 'mp4');
    await ffmpeg(
      ...['-v', 'error', '-i', await clips.save(one, 'mp4')],
      ...['-vf', "drawbox=color=black:t=fill:enable='lt(n,6)'", '-af', "volume=0:enable='lt(t,0.25)'"],
      ...['-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', black],
    );
    const { episode } = await filmed(await readFile(black));
    expect((await get(episode)).shots.map(({ startMs, endMs }) => [startMs, endMs])).toEqual([
      [0, 1750],
      [3500, 5250],
    ]);
  }, 60_000);
});
