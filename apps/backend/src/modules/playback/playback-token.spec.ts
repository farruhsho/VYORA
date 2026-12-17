import { routes, type PlaybackGrant } from '@platform/contracts';
import { randomUUID } from 'node:crypto';
import { TestApp, type SignedIn, type TestClient } from '../../../test/harness';
import { StorageService } from '../../kernel/storage/storage.service';
import { DAY, MINUTE, SECOND, addMs, iso } from '../../kernel/util/time';
import { buyUnlock, openWindow } from '../access/grants.fixture-spec';
import {
  EPISODE_MS,
  givePlan,
  makeEpisode,
  makeTitle,
  makeTracks,
  type TestEpisode,
  type TestTitle,
} from '../access/titles.fixture-spec';
import { CatalogService } from '../catalog/catalog.service';
import { at, beat, guestOf, play, report } from './player.fixture-spec';
import { PlaybackModule } from './playback.module';

const { playback, users } = routes;
let app: TestApp;
let title: TestTitle;
let free: TestEpisode;
let locked: TestEpisode;

beforeAll(async () => {
  app = await TestApp.start({ imports: [PlaybackModule] });
  title = await makeTitle(app, { episodes: 12 });
  [free, locked] = [title.episodes[0]!, title.episodes[10]!];
});
afterAll(() => app.close());

const tokenRoute = ({ id }: TestEpisode, body = {}) => ({ params: { episodeId: id }, body });
/** The path of an address, as a player asks for it. */
const gate = (client: TestClient, address: string) =>
  client.request('GET', address.replace(/^https?:\/\/[^/]+/, ''));
const nextTo = (grant: PlaybackGrant, file: string) => grant.manifestUrl.replace('master.m3u8', file);

describe('the right to play', () => {
  it('TV-01: a guest plays episode 10 and gets no token for episode 11', async () => {
    const { client } = await guestOf(app);
    const grant = await play(client, title.episodes[9]!);
    expect(grant).toMatchObject({
      episodeId: title.episodes[9]!.id,
      seriesId: title.id,
      accessSource: 'FREE',
      durationMs: EPISODE_MS,
      startPositionMs: 0,
      maxHeight: 720,
      qualities: [
        { height: 1080, requiresPremium: true },
        { height: 720, requiresPremium: false },
        { height: 540, requiresPremium: false },
        { height: 360, requiresPremium: false },
      ],
      expiresAt: iso(addMs(app.clock.now(), 10 * MINUTE)),
    });
    expect(await client.fail(playback.createPlaybackToken, tokenRoute(locked))).toMatchObject({
      status: 403,
      code: 'ENTITLEMENT_REQUIRED',
      details: { status: 'LOCKED', requiresAccount: true },
    });
    const sessions = await app.prisma.playbackSession.findMany({ where: { episodeId: locked.id } });
    expect(sessions).toEqual([]);
  });

  it('[B6-13] refuses every way around the decision, and no answer names a place in the media storage', async () => {
    const { user, client } = await app.make.signedIn();
    const { client: stranger } = await app.make.signedIn();
    const storage = app.get(StorageService);
    const place = ({ id, videoId }: TestEpisode) => `${id}/v/${videoId}/720/index.m3u8`;
    for (const episode of [free, locked]) {
      const ref = { bucket: 'media' as const, key: `e/${place(episode)}` };
      await storage.put(ref, Buffer.from('#EXTM3U'), { contentType: 'application/vnd.apple.mpegurl' });
    }
    const grant = await play(client, free);

    // The address of the grant works, so the refusals below are no accident.
    const master = await gate(client, grant.manifestUrl);
    expect(master.status).toBe(200);
    expect(master.body).toContain(`v/${free.videoId}/720/index.m3u8`);
    expect(master.body).not.toContain('/1080/');
    expect((await gate(client, nextTo(grant, `v/${free.videoId}/720/index.m3u8`))).status).toBe(200);

    // A guessed path: without a token, with an invented one, and next to the gate.
    for (const path of [
      `/media/v1/e/${place(locked)}`,
      `/media/v1/${'a'.repeat(40)}/v/${locked.videoId}/720/index.m3u8`,
      `/media/v1/${grant.token.slice(0, -2)}xx/master.m3u8`,
      `/media/e/${place(locked)}`,
      `/media/public/e/${place(locked)}`,
    ]) {
      const { status, body } = await gate(stranger, path);
      expect([path, status >= 400 && status < 500]).toEqual([path, true]);
      expect(JSON.stringify(body)).not.toContain('EXTM3U');
    }

    // The token of a free episode on a locked one, and on a better picture than the plan has.
    expect((await gate(client, nextTo(grant, `v/${locked.videoId}/720/index.m3u8`))).status).toBe(403);
    expect((await gate(client, nextTo(grant, `v/${free.videoId}/1080/index.m3u8`))).status).toBe(403);

    // The session of another person cannot be renewed into an own token.
    const stolen = { playbackSessionId: grant.playbackSessionId };
    const theft = await stranger.fail(playback.createPlaybackToken, tokenRoute(free, stolen));
    expect(theft).toMatchObject({ status: 404, code: 'NOT_FOUND' });

    // A running session does not open another episode, and a locked episode gives no token.
    const other = await client.fail(playback.createPlaybackToken, tokenRoute(locked, stolen));
    const direct = await client.fail(playback.createPlaybackToken, tokenRoute(locked));
    expect([other.code, direct.code]).toEqual(['ENTITLEMENT_REQUIRED', 'ENTITLEMENT_REQUIRED']);

    // An expired token.
    app.clock.advance(10 * MINUTE - SECOND);
    expect((await gate(client, grant.manifestUrl)).status).toBe(200);
    app.clock.advance(SECOND);
    expect((await gate(client, grant.manifestUrl)).status).toBe(401);

    const fresh = (await app.make.signIn(user)).client;
    const answers = [
      theft,
      other,
      direct,
      await fresh.call(playback.getEpisodeAccess, { params: { episodeId: locked.id } }),
      await fresh.call(playback.getEpisodeAccess, { params: { episodeId: free.id } }),
      await fresh.call(playback.listStreams),
      await fresh.call(playback.listHistory, { query: {} }),
      await fresh.call(playback.listContinueWatching, { query: {} }),
    ];
    for (const text of answers.map((answer) => JSON.stringify(answer))) {
      expect(text).not.toMatch(/\/media\/v1|m3u8|\.m4s|objectKey|storagePrefix/);
      for (const { videoId } of [free, locked]) expect(text).not.toContain(videoId);
    }
  });

  it('BR-108: plays a trailer, which belongs to no season, also for a person with a plan', async () => {
    const premium = await makeTitle(app, {
      episodes: 1,
      series: { accessTier: 'PREMIUM_ONLY', freeEpisodeCount: 0 },
    });
    // As the catalogue makes it.
    const trailer = await makeEpisode(app, premium, {
      kind: 'TRAILER',
      episodeNumber: 2,
      sequenceIndex: null,
      seasonId: null,
    });
    const { user, client } = await app.make.signedIn();
    expect(await play(client, trailer)).toMatchObject({ accessSource: 'FREE', maxHeight: 720 });
    expect(await client.call(playback.getEpisodeAccess, { params: { episodeId: trailer.id } })).toMatchObject(
      { decision: { status: 'ALLOW', source: 'FREE' } },
    );
    await givePlan(app, user, 'PREMIUM');
    expect(await play(client, trailer)).toMatchObject({ accessSource: 'FREE', maxHeight: 1080 });
    expect((await play(client, premium.episodes[0]!)).accessSource).toBe('PREMIUM');
  });

  it('gives a token that ends with the grant', async () => {
    const { client } = await app.make.signedIn();
    const endsAt = addMs(app.clock.now(), 4 * MINUTE);
    await openWindow(app, { episodeId: title.episodes[11]!.id }, { endsAt });
    const grant = await play(client, title.episodes[11]!);
    expect(grant).toMatchObject({ accessSource: 'PROMO', expiresAt: iso(endsAt) });
    app.clock.set(endsAt);
    const { code } = await client.fail(
      playback.createPlaybackToken,
      tokenRoute(title.episodes[11]!, { playbackSessionId: grant.playbackSessionId }),
    );
    expect(code).toBe('ENTITLEMENT_REQUIRED');
  });

  it('renews the same session with a new token, and asks the resolver again', async () => {
    const { user, client } = await app.make.signedIn();
    await buyUnlock(app, user, locked);
    const grant = await play(client, locked);
    await beat(client, grant);
    app.clock.advance(9 * MINUTE);
    const { playbackSessionId } = grant;
    const renewed = await play(client, locked, { playbackSessionId, networkMode: 'CELLULAR' });
    expect(renewed).toMatchObject({ playbackSessionId, accessSource: 'COIN_UNLOCK', maxHeight: 540 });
    expect(renewed.token).not.toBe(grant.token);
    const rows = await app.prisma.playbackSession.findMany({ where: { userId: user.id } });
    expect(rows).toMatchObject([{ id: playbackSessionId, maxHeight: 540, networkMode: 'CELLULAR' }]);
    expect(rows[0]!.createdAt < rows[0]!.issuedAt).toBe(true);

    const unlock = await app.prisma.episodeUnlock.findFirstOrThrow({ where: { userId: user.id } });
    await app.prisma.episodeUnlock.update({
      where: { id: unlock.id },
      data: { revokedAt: app.clock.now(), revokedById: user.id, revokeReason: 'FRAUD' },
    });
    const { code } = await client.fail(
      playback.createPlaybackToken,
      tokenRoute(locked, { playbackSessionId }),
    );
    expect(code).toBe('ENTITLEMENT_REQUIRED');
  });

  it('shows the picture of the plan, and less for data saver or an own limit', async () => {
    const { user, client } = await app.make.signedIn();
    expect((await play(client, free)).maxHeight).toBe(720);
    await givePlan(app, user, 'PREMIUM');
    const best = await play(client, free);
    expect(best.maxHeight).toBe(1080);
    expect(best.qualities.every(({ requiresPremium }) => !requiresPremium)).toBe(true);
    expect((await play(client, free, { networkMode: 'DATA_SAVER' })).maxHeight).toBe(360);
    expect((await play(client, free, { maxHeight: 700 })).maxHeight).toBe(540);
  });

  it('picks sound and subtitles for the person, and names the language that is missing', async () => {
    const spoken = title.episodes[2]!;
    await makeTracks(app, spoken, { audio: ['en-US', 'ru'], subtitles: ['en-US', 'ru'] });
    const { client } = await app.make.signedIn();
    const prefer = (contentLanguages: string[], subtitlesEnabled: boolean) =>
      client.call(users.updatePreferences, { body: { contentLanguages, subtitlesEnabled } });
    const languagesOf = ({ audioTracks, subtitleTracks, ...grant }: PlaybackGrant) => [
      audioTracks.find(({ id }) => id === grant.selectedAudioTrackId)?.languageCode,
      subtitleTracks.find(({ id }) => id === grant.selectedSubtitleTrackId)?.languageCode,
      grant.missingAudioLanguage,
    ];
    await prefer(['ru'], true);
    const grant = await play(client, spoken);
    expect(languagesOf(grant)).toEqual(['ru', 'ru', null]);
    expect((await gate(client, grant.subtitleTracks[0]!.url)).status).toBe(404);
    await prefer(['de', 'ru'], false);
    expect(languagesOf(await play(client, spoken))).toEqual(['ru', undefined, 'de']);
  });
});

describe('staff preview (BR-206)', () => {
  let editor: SignedIn;
  beforeAll(async () => {
    editor = await app.make.staff('owner');
  });

  it('plays work that nobody else can see, and writes down who looked', async () => {
    const draft = await makeTitle(app, { episodes: 1, isPublished: false });
    const episode = draft.episodes[0]!;
    const { client: viewer } = await app.make.signedIn();
    expect(await viewer.fail(playback.createPlaybackToken, tokenRoute(episode))).toMatchObject({
      code: 'NOT_FOUND',
    });
    expect((await viewer.fail(playback.createPreviewToken, tokenRoute(episode))).status).toBe(403);
    const grant = await editor.client.call(playback.createPreviewToken, tokenRoute(episode));
    expect(grant).toMatchObject({ accessSource: 'STAFF_PREVIEW', maxHeight: 1080, startPositionMs: 0 });
    expect((await gate(editor.client, grant.manifestUrl)).status).toBe(200);
    const audit = await app.prisma.auditLog.findFirstOrThrow({
      where: { action: 'playback.preview', entityId: episode.id },
    });
    expect(audit).toMatchObject({
      actorUserId: editor.user.id,
      after: { videoAssetId: episode.videoId, playbackSessionId: grant.playbackSessionId },
    });

    // It is no view, no progress and no stream.
    await beat(editor.client, grant);
    app.clock.advance(30 * SECOND);
    const result = await report(editor.client, at(app, grant, 30_000, { watchedMs: 30_000 }));
    expect(result).toMatchObject({ accepted: 1, rejected: [] });
    expect((await editor.client.call(playback.listStreams)).items).toEqual([]);
    const where = { userId: editor.user.id };
    expect(await app.prisma.watchHistory.count({ where })).toBe(0);
    expect(await app.prisma.watchProgress.count({ where })).toBe(0);
  });

  it('refuses a video of another episode, and an episode without one', async () => {
    const draft = await makeTitle(app, { episodes: 2, isPublished: false });
    const [one, two] = draft.episodes as [TestEpisode, TestEpisode];
    const wrong = await editor.client.fail(
      playback.createPreviewToken,
      tokenRoute(one, { videoAssetId: two.videoId }),
    );
    expect(wrong.code).toBe('NOT_FOUND');
    await app.prisma.episode.update({ where: { id: one.id }, data: { currentVideoAssetId: null } });
    const empty = await editor.client.fail(playback.createPreviewToken, tokenRoute(one));
    expect(empty).toMatchObject({ code: 'INVALID_STATE', details: { currentState: 'DRAFT' } });
    const unknown = await editor.client.fail(playback.createPreviewToken, {
      params: { episodeId: randomUUID() },
      body: {},
    });
    expect(unknown.code).toBe('NOT_FOUND');
  });

  it('follows an episode that is taken offline', async () => {
    const own = await makeTitle(app, { episodes: 1 });
    const { client } = await app.make.signedIn();
    await play(client, own.episodes[0]!);
    const staff = await app.make.staff('owner');
    await app.asPerson(staff, () =>
      app.prisma.inTransaction((tx) =>
        app.get(CatalogService).transitionEpisode(tx, own.episodes[0]!.id, 'UNPUBLISHED', {
          reason: 'A wrong cut went out',
          reasonCode: 'OTHER',
        }),
      ),
    );
    const { code } = await client.fail(playback.createPlaybackToken, tokenRoute(own.episodes[0]!));
    expect(code).toBe('NOT_PUBLISHED');
  });
});

describe('cost', () => {
  it('answers 200 token requests', async () => {
    const people = await Promise.all(Array.from({ length: 10 }, () => app.make.signedIn()));
    for (const { client } of people) await play(client, free);
    const times: number[] = [];
    for (let request = 0; request < 200; request++) {
      const { client } = people[request % people.length]!;
      const started = performance.now();
      await play(client, title.episodes[request % 10]!);
      times.push(performance.now() - started);
    }
    times.sort((a, b) => a - b);
    const [p50, p95] = [times[99]!, times[189]!];
    process.stdout.write(`\nplayback token over HTTP: p50 ${p50.toFixed(1)} ms, p95 ${p95.toFixed(1)} ms\n`);
    // The target is 100 ms. The bound is loose, because other work may run on the machine of the test.
    expect(p95).toBeLessThan(1_000);
  });

  it('forgets sessions after 30 days', async () => {
    const { user, client } = await app.make.signedIn();
    await play(client, free);
    app.clock.advance(30 * DAY + SECOND);
    const fresh = await app.make.signIn(user);
    const { playbackSessionId } = await play(fresh.client, free);
    expect((await app.jobs.runCron('retention.purge')).failed).toEqual([]);
    const rows = await app.prisma.playbackSession.findMany({ where: { userId: user.id } });
    expect(rows.map(({ id }) => id)).toEqual([playbackSessionId]);
  });
});
