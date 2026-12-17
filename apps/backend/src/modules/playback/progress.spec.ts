import { HEADERS, routes, type ProgressEvent } from '@platform/contracts';
import type { User } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { TestApp, type SignedIn, type TestClient } from '../../../test/harness';
import { OutboxService } from '../../kernel/events/outbox.service';
import { DAY, HOUR, MINUTE, SECOND, addMs, iso } from '../../kernel/util/time';
import { decide } from '../access/grants.fixture-spec';
import {
  EPISODE_MS,
  actorOf,
  makeEpisode,
  makeTitle,
  type TestEpisode,
  type TestTitle,
} from '../access/titles.fixture-spec';
import { AnalyticsService } from '../analytics/analytics.service';
import { UserDataContributors } from '../users/users.types';
import { at, beat, guestOf, phoneOf, play, report } from './player.fixture-spec';
import { PlaybackModule } from './playback.module';
import { ProgressService } from './progress.service';

const { playback, users, admin } = routes;
let app: TestApp;
let title: TestTitle;

beforeAll(async () => {
  app = await TestApp.start({ imports: [PlaybackModule] });
  title = await makeTitle(app, { episodes: 12 });
});
afterAll(() => app.close());

const progressOf = (user: Pick<User, 'id'>, episode: TestEpisode) =>
  app.prisma.watchProgress.findFirstOrThrow({ where: { userId: user.id, episodeId: episode.id } });
/** Plays for a while: the clock moves and the player reports once. */
async function watch(client: TestClient, episode: TestEpisode, seconds: number, from = 0) {
  const grant = await play(client, episode);
  await beat(client, grant);
  app.clock.advance(seconds * SECOND);
  const watchedMs = seconds * SECOND;
  await report(client, at(app, grant, from + watchedMs, { watchedMs }));
  return grant;
}

describe('progress across devices (BR-760 to BR-763)', () => {
  it('goes on at 0:42 on the second device', async () => {
    const user = await app.make.user();
    const [a, b] = [await phoneOf(app, user), await phoneOf(app, user)];
    const grant = await watch(a, title.episodes[0]!, 42);
    await a.call(playback.endPlaybackSession, {
      params: { playbackSessionId: grant.playbackSessionId },
    });
    expect((await play(b, title.episodes[0]!)).startPositionMs).toBe(42_000);
  });

  it('changes nothing when a batch comes again', async () => {
    const { user, client } = await app.make.signedIn();
    const grant = await play(client, title.episodes[0]!);
    await beat(client, grant);
    const batch: ProgressEvent[] = [];
    for (const position of [10_000, 20_000, 30_000]) {
      app.clock.advance(10 * SECOND);
      batch.push(at(app, grant, position, { watchedMs: 10_000 }));
    }
    const first = await report(client, ...batch);
    expect(first).toEqual({ accepted: 3, rejected: [], completedEpisodeIds: [], autoUnlocks: [] });
    const read = async () => [
      await app.prisma.watchProgress.findMany({ where: { userId: user.id } }),
      await app.prisma.watchHistory.findMany({ where: { userId: user.id } }),
    ];
    const before = await read();
    expect(before).toMatchObject([
      [{ positionMs: 30_000, maxPositionMs: 30_000, completed: false }],
      [{ watchedMs: 30_000, startPositionMs: 0, endPositionMs: 30_000, accessSource: 'FREE' }],
    ]);
    app.clock.advance(5 * SECOND);
    expect(await report(client, ...batch)).toEqual(first);
    expect(await read()).toEqual(before);
  });

  it.each([
    ['two seconds ahead', 2 * SECOND],
    ['three minutes behind', -3 * MINUTE],
  ])('changes nothing when a batch comes again from a phone whose clock is %s', async (_, offsetMs) => {
    const { user, client } = await app.make.signedIn();
    const grant = await play(client, title.episodes[0]!);
    await beat(client, grant);
    const phone = (positionMs: number) =>
      at(app, grant, positionMs, { watchedMs: 10_000, clientTs: iso(addMs(app.clock.now(), offsetMs)) });
    const batch: ProgressEvent[] = [];
    for (const position of [10_000, 20_000]) {
      app.clock.advance(10 * SECOND);
      batch.push(phone(position));
    }
    const first = await report(client, ...batch);
    const read = async () => [
      await app.prisma.watchProgress.findMany({ where: { userId: user.id } }),
      await app.prisma.watchHistory.findMany({ where: { userId: user.id } }),
    ];
    const before = await read();
    expect(before).toMatchObject([[{ positionMs: 20_000 }], [{ watchedMs: 20_000, endPositionMs: 20_000 }]]);
    // The answer was lost, and the phone sends the batch again.
    app.clock.advance(8 * SECOND);
    expect(await report(client, ...batch)).toEqual(first);
    expect(await read()).toEqual(before);
    // What the phone reports next still counts.
    app.clock.advance(2 * SECOND);
    await report(client, phone(30_000));
    expect(await read()).toMatchObject([
      [{ positionMs: 30_000, maxPositionMs: 30_000 }],
      [{ watchedMs: 30_000, endPositionMs: 30_000 }],
    ]);
  });

  it('refuses a position past the end, an old report and an episode that the person may not watch', async () => {
    const { user, client } = await app.make.signedIn();
    const grant = await play(client, title.episodes[0]!);
    const noSession = { playbackSessionId: undefined };
    const result = await report(
      client,
      at(app, grant, EPISODE_MS + 1),
      at(app, grant, 5_000, { clientTs: iso(addMs(app.clock.now(), -31 * DAY)) }),
      at(app, grant, 5_000, { ...noSession, episodeId: randomUUID() }),
      at(app, grant, 5_000, { ...noSession, episodeId: title.episodes[10]!.id }),
      at(app, grant, 4_000),
    );
    expect(result).toEqual({
      accepted: 1,
      rejected: [
        { index: 0, reason: 'INVALID_POSITION' },
        { index: 1, reason: 'TOO_OLD' },
        { index: 2, reason: 'EPISODE_NOT_FOUND' },
        { index: 3, reason: 'EPISODE_NOT_FOUND' },
      ],
      completedEpisodeIds: [],
      autoUnlocks: [],
    });
    expect(await app.prisma.watchProgress.findMany({ where: { userId: user.id } })).toMatchObject([
      { episodeId: title.episodes[0]!.id, positionMs: 4_000 },
    ]);
  });

  it('takes the later moment, also when its report arrives first, and never takes the end back', async () => {
    const { user, client } = await app.make.signedIn();
    const episode = title.episodes[1]!;
    const event = (positionMs: number, agoMs: number) => ({
      episodeId: episode.id,
      positionMs,
      clientTs: iso(addMs(app.clock.now(), -agoMs)),
    });
    const publish = jest.spyOn(app.get(OutboxService), 'publish');
    const done = await client.call(playback.reportProgress, {
      body: { events: [event(0.9 * EPISODE_MS, HOUR)] },
    });
    expect(done.completedEpisodeIds).toEqual([episode.id]);
    await client.call(playback.reportProgress, { body: { events: [event(9_000, MINUTE)] } });
    await client.call(playback.reportProgress, { body: { events: [event(60_000, 2 * HOUR)] } });
    expect(await progressOf(user, episode)).toMatchObject({
      positionMs: 9_000,
      maxPositionMs: 0.9 * EPISODE_MS,
      completed: true,
      completedAt: addMs(app.clock.now(), -HOUR),
    });
    const completions = publish.mock.calls.filter(([, name]) => name === 'episode.completed');
    expect(completions.map(([, , payload]) => payload)).toEqual([
      { userId: user.id, guestSessionId: null, episodeId: episode.id, seriesId: title.id },
    ]);
    publish.mockRestore();
  });

  it('believes no clock more than its own', async () => {
    const { user, client } = await app.make.signedIn();
    const grant = await play(client, title.episodes[2]!);
    await beat(client, grant);
    app.clock.advance(20 * SECOND);
    const now = app.clock.now();
    await report(client, at(app, grant, 20_000, { clientTs: iso(addMs(now, 3 * HOUR)) }));
    expect(await progressOf(user, title.episodes[2]!)).toMatchObject({ clientTs: now, positionMs: 20_000 });
    // The same wrong clock does not block the next report.
    app.clock.advance(10 * SECOND);
    await report(client, at(app, grant, 30_000, { clientTs: iso(addMs(now, 3 * HOUR + 10 * SECOND)) }));
    expect(await progressOf(user, title.episodes[2]!)).toMatchObject({ positionMs: 30_000 });
  });

  it('writes nothing into the session of another person', async () => {
    const [own, stranger] = [await app.make.signedIn(), await app.make.signedIn()];
    const grant = await watch(own.client, title.episodes[0]!, 20);
    await report(stranger.client, at(app, grant, 50_000, { watchedMs: 20_000 }));
    expect(await progressOf(own.user, title.episodes[0]!)).toMatchObject({ positionMs: 20_000 });
    const views = await app.prisma.watchHistory.findMany({
      where: { playbackSessionId: grant.playbackSessionId },
    });
    expect(views).toMatchObject([{ userId: own.user.id, watchedMs: 20_000 }]);
  });

  it('completes an episode at its credits', async () => {
    const credited = await makeTitle(app, { episodes: 1, overrides: { 1: { creditsStartMs: 100_000 } } });
    const { client } = await app.make.signedIn();
    const grant = await play(client, credited.episodes[0]!);
    expect(grant.creditsStartMs).toBe(100_000);
    const { completedEpisodeIds } = await report(client, at(app, grant, 100_000));
    expect(completedEpisodeIds).toEqual([credited.episodes[0]!.id]);
  });

  it('keeps both reports when two devices send at the same moment', async () => {
    const user = await app.make.user();
    const [a, b] = [await phoneOf(app, user), await phoneOf(app, user)];
    const episodeId = title.episodes[3]!.id;
    const send = (client: TestClient, positionMs: number, agoMs: number) =>
      client.call(playback.reportProgress, {
        body: { events: [{ episodeId, positionMs, clientTs: iso(addMs(app.clock.now(), -agoMs)) }] },
      });
    await Promise.all([send(a, 70_000, MINUTE), send(b, 15_000, SECOND), send(a, 80_000, 2 * MINUTE)]);
    expect(await progressOf(user, title.episodes[3]!)).toMatchObject({
      positionMs: 15_000,
      maxPositionMs: 80_000,
    });
  });
});

describe('valid views (BR-462, BR-765)', () => {
  const viewsOf = (user: Pick<User, 'id'>) =>
    app.prisma.watchHistory.findMany({ where: { userId: user.id }, orderBy: { startedAt: 'asc' } });

  it('counts a view after ten seconds, and the next one after half an hour', async () => {
    const { user, client } = await app.make.signedIn();
    await watch(client, title.episodes[0]!, 9);
    expect((await viewsOf(user)).map(({ validViewAt }) => validViewAt)).toEqual([null]);
    await watch(client, title.episodes[0]!, 12);
    await watch(client, title.episodes[0]!, 12);
    app.clock.advance(31 * MINUTE);
    const again = await app.make.signIn(user);
    await watch(again.client, title.episodes[0]!, 12);
    expect((await viewsOf(user)).map(({ validViewAt }) => validViewAt !== null)).toEqual([
      false,
      true,
      false,
      true,
    ]);
  });

  it('counts only the time that has passed, and marks what nobody can watch', async () => {
    const { user, client } = await app.make.signedIn();
    const grant = await play(client, title.episodes[0]!);
    app.clock.advance(5 * SECOND);
    await report(client, at(app, grant, 100_000, { watchedMs: 100_000 }));
    expect(await viewsOf(user)).toMatchObject([
      { watchedMs: 5_000, validViewAt: null, suspicionReason: 'IMPOSSIBLE_SPEED' },
    ]);
  });

  it('tells the statistics about the end of a session, but not about an episode that was only loaded', async () => {
    const { client } = await app.make.signedIn();
    const track = jest.spyOn(app.get(AnalyticsService), 'track');
    const loaded = await play(client, title.episodes[1]!);
    const { audioTracks } = loaded;
    expect(audioTracks).toEqual([]);
    const grant = await play(client, title.episodes[0]!);
    await beat(client, grant);
    app.clock.advance(20 * SECOND);
    await report(client, at(app, grant, 20_000, { watchedMs: 20_000, audioLanguage: 'en-US' }));
    for (const { playbackSessionId } of [loaded, grant])
      await client.call(playback.endPlaybackSession, { params: { playbackSessionId } });
    const ended = track.mock.calls.filter(([, name]) => name === 'playback_session_ended');
    expect(ended.map(([, , facts]) => facts)).toMatchObject([
      { playbackSessionId: grant.playbackSessionId, watchedS: 20, maxPositionS: 20, durationS: 120 },
    ]);
    track.mockRestore();
  });
});

describe('continue watching (V21, J-18)', () => {
  const list = async (client: TestClient) =>
    (await client.call(playback.listContinueWatching, { query: {} })).items;

  it('has one row per unfinished series: the open episode, or the next one', async () => {
    const { user, client } = await app.make.signedIn();
    const other = await makeTitle(app, { episodes: 2 });
    await watch(client, title.episodes[0]!, 30);
    app.clock.advance(MINUTE);
    await watch(client, other.episodes[0]!, 110);
    expect(await list(client)).toMatchObject([
      {
        series: { id: other.id },
        episode: { id: other.episodes[1]!.id, number: 2 },
        resume: { positionMs: 0, reason: 'NEXT_EPISODE' },
        access: { label: 'FREE', canWatch: true },
      },
      {
        series: { id: title.id },
        episode: { id: title.episodes[0]!.id, number: 1 },
        resume: { positionMs: 30_000, durationMs: EPISODE_MS, reason: 'CONTINUE' },
      },
    ]);
    await watch(client, other.episodes[1]!, 110);
    expect((await list(client)).map(({ series }) => series.id)).toEqual([title.id]);
    const actor = actorOf(user);
    const candidates = await app.asSystem(() => app.get(ProgressService).continueCandidates(actor, 5));
    expect(candidates).toMatchObject([
      { seriesId: title.id, nextEpisodeId: title.episodes[0]!.id, positionMs: 30_000 },
    ]);
  });

  it('shows a locked next episode with its lock', async () => {
    const { client } = await app.make.signedIn();
    await watch(client, title.episodes[9]!, 110);
    expect(await list(client)).toMatchObject([
      { episode: { number: 11 }, access: { label: 'LOCKED', canWatch: false } },
    ]);
  });

  it('hides a series until it is watched again, and keeps the progress', async () => {
    const { user, client } = await app.make.signedIn();
    await watch(client, title.episodes[0]!, 30);
    const params = { seriesId: title.id };
    await client.call(playback.deleteContinueWatching, { params });
    await client.call(playback.deleteContinueWatching, { params });
    expect(await list(client)).toEqual([]);
    expect(await progressOf(user, title.episodes[0]!)).toMatchObject({ positionMs: 30_000 });
    expect((await client.call(playback.listHistory, { query: {} })).items).toHaveLength(1);
    await watch(client, title.episodes[0]!, 5, 30_000);
    expect(await list(client)).toMatchObject([{ resume: { positionMs: 35_000 } }]);
  });

  it('goes through pages without a gap or a double', async () => {
    const { client } = await app.make.signedIn();
    const titles = [title];
    for (let more = 0; more < 4; more++) titles.push(await makeTitle(app, { episodes: 1 }));
    for (const { episodes } of titles) await watch(client, episodes[0]!, 10);
    const seen: string[] = [];
    let cursor: string | undefined;
    do {
      const page = await client.call(playback.listContinueWatching, { query: { limit: 2, cursor } });
      seen.push(...page.items.map(({ series }) => series.id));
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
    expect(seen).toEqual(titles.map(({ id }) => id).reverse());
  });
});

describe('history (V19)', () => {
  const page = (client: TestClient, query = {}) => client.call(playback.listHistory, { query });

  it('has one row per episode, newest first, without what was only swiped past', async () => {
    const { client } = await app.make.signedIn();
    const [one, two, three] = title.episodes as [TestEpisode, TestEpisode, TestEpisode];
    await watch(client, one, 20);
    await watch(client, two, 110);
    await watch(client, three, 2);
    await watch(client, one, 10, 20_000);
    const { items } = await page(client);
    expect(items).toMatchObject([
      { episode: { id: one.id }, positionMs: 30_000, completed: false },
      { episode: { id: two.id }, series: { id: title.id }, completed: true, durationMs: EPISODE_MS },
    ]);
    const first = await page(client, { limit: 1 });
    const second = await page(client, { limit: 1, cursor: first.nextCursor });
    expect([...first.items, ...second.items]).toEqual(items);
    expect(second.nextCursor).toBeNull();
  });

  it('forgets one episode, or everything', async () => {
    const { user, client } = await app.make.signedIn();
    for (const episode of title.episodes.slice(0, 3)) await watch(client, episode, 20);
    const params = { episodeId: title.episodes[0]!.id };
    await client.call(playback.deleteHistoryItem, { params });
    await client.call(playback.deleteHistoryItem, { params });
    expect((await page(client)).items).toHaveLength(2);
    expect((await play(client, title.episodes[0]!)).startPositionMs).toBe(0);
    await client.call(playback.clearHistory);
    expect((await page(client)).items).toEqual([]);
    expect(await app.prisma.watchProgress.count({ where: { userId: user.id } })).toBe(0);
  });
});

describe('a guest who signs in (BR-750 to BR-756)', () => {
  const asGuest = (token: string | null) => ({ headers: { [HEADERS.guestToken]: token ?? undefined } });

  it('TV-21: keeps the later position and the farthest point, once', async () => {
    const episode = title.episodes[2]!;
    const [guest, account] = [await guestOf(app), await app.make.signedIn()];
    const day = app.clock.now();
    const send = (client: TestClient, positionMs: number, clientTs: Date) =>
      client.call(playback.reportProgress, {
        body: { events: [{ episodeId: episode.id, positionMs, clientTs: iso(clientTs) }] },
      });
    await send(account.client, 100_000, addMs(day, -HOUR));
    await send(guest.client, 40_000, day);
    const watched = await watch(guest.client, title.episodes[4]!, 30);

    const { guestSessionId } = guest;
    const token = asGuest(guest.client.guestToken);
    expect(await account.client.call(users.previewGuestMerge, token)).toEqual({
      offer: {
        guestSessionId,
        counts: { episodesInProgress: 2, historyItems: 1, favorites: 0, likes: 0 },
      },
    });
    const merge = () =>
      account.client.call(users.mergeGuest, { ...token, body: { guestSessionId, accept: true } });
    expect(await merge()).toMatchObject({
      status: 'MERGED',
      merged: { episodesInProgress: 2, historyItems: 1 },
    });
    expect(await progressOf(account.user, episode)).toMatchObject({
      positionMs: 40_000,
      maxPositionMs: 100_000,
      completed: false,
      clientTs: day,
    });
    const session = await app.prisma.guestSession.findUniqueOrThrow({ where: { id: guestSessionId } });
    expect(session.status).toBe('MERGED');

    const read = async () => [
      await app.prisma.watchProgress.findMany({ where: { userId: account.user.id } }),
      await app.prisma.watchHistory.findMany({ where: { userId: account.user.id } }),
    ];
    const after = await read();
    expect(after.map((rows) => rows.length)).toEqual([2, 1]);
    expect(await merge()).toMatchObject({ status: 'MERGED', merged: { episodesInProgress: 0 } });
    expect(await read()).toEqual(after);
    expect(await app.prisma.watchProgress.count({ where: { guestSessionId } })).toBe(0);

    // The player that was open during the sign-in plays on.
    await beat(account.client, watched);

    // TV-22: the data of the guest belongs to one account.
    const stranger = await app.make.signedIn();
    expect(await stranger.client.call(users.previewGuestMerge, token)).toEqual({ offer: null });
    const error = await stranger.client.fail(users.mergeGuest, {
      ...token,
      body: { guestSessionId, accept: true },
    });
    expect(error).toMatchObject({ status: 409, code: 'MERGE_NOT_AVAILABLE' });
  });
});

describe('what others do with the progress', () => {
  let owner: SignedIn;
  beforeAll(async () => {
    owner = await app.make.staff('owner');
  });

  it('TV-03: an episode that was watched stays open when it is no longer free', async () => {
    const own = await makeTitle(app, { episodes: 10 });
    const nine = own.episodes[8]!;
    const [u, v] = [await app.make.signedIn(), await app.make.signedIn()];
    await watch(u.client, nine, 30);
    const { impact } = await owner.client.call(admin.updateSeriesAccess, {
      params: { seriesId: own.id },
      body: { freeEpisodeCount: 8, dryRun: false, note: 'Eight free episodes are enough' },
    });
    expect(impact).toMatchObject({ grandfatheredUsers: 1, grandfatheredGuests: 0 });
    expect((await play(u.client, nine)).accessSource).toBe('GRANTED_UNLOCK');
    expect(await decide(app, actorOf(v.user), nine)).toMatchObject({ status: 'LOCKED' });
  });

  it('counts a film as one episode, and a trailer not at all', async () => {
    const { client } = await app.make.signedIn();
    const film = await makeTitle(app, {
      episodes: 1,
      series: { contentType: 'FILM', freeEpisodeCount: 0, adUnlockScope: 'FILM' },
      overrides: { 1: { accessOverride: 'FREE' } },
    });
    const trailer = await makeEpisode(app, film, {
      kind: 'TRAILER',
      episodeNumber: 2,
      sequenceIndex: null,
    });
    await watch(client, trailer, 20);
    const list = () => client.call(playback.listContinueWatching, { query: {} });
    expect((await list()).items).toEqual([]);
    await watch(client, film.episodes[0]!, 20);
    expect((await list()).items).toMatchObject([{ series: { id: film.id } }]);
    await watch(client, film.episodes[0]!, 95, 20_000);
    expect((await list()).items).toEqual([]);
  });

  it('is in the export, and is gone with the account', async () => {
    const { user, client } = await app.make.signedIn();
    const { client: neighbour, user: other } = await app.make.signedIn();
    for (const someone of [client, neighbour]) await watch(someone, title.episodes[0]!, 20);
    const files: string[] = [];
    for await (const { path, content } of app.get(UserDataContributors).get('playback')!.export(user.id)) {
      files.push(path);
      expect(JSON.parse(String(content))).toHaveLength(1);
    }
    expect(files).toEqual(['playback/progress.json', 'playback/history.json', 'playback/sessions.json']);

    await client.call(users.requestDeletion, { body: { acknowledgeConsequences: true } });
    app.clock.advance(30 * DAY + HOUR);
    await app.jobs.runCron('users.delete-due');
    expect((await app.jobs.drain()).failed).toEqual([]);
    const left = (userId: string) =>
      Promise.all([
        app.prisma.watchProgress.count({ where: { userId } }),
        app.prisma.watchHistory.count({ where: { userId } }),
        app.prisma.playbackSession.count({ where: { userId } }),
      ]);
    expect((await app.prisma.user.findUniqueOrThrow({ where: { id: user.id } })).status).toBe('DELETED');
    expect(await left(user.id)).toEqual([0, 0, 0]);
    expect(await left(other.id)).toEqual([1, 1, 1]);
  });
});
