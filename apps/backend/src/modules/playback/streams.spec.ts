import { routes } from '@platform/contracts';
import type { User } from '@prisma/client';
import { TestApp, type TestClient } from '../../../test/harness';
import { SECOND } from '../../kernel/util/time';
import { givePlan, makeTitle, type TestTitle } from '../access/titles.fixture-spec';
import { beat, guestOf, phoneOf, play } from './player.fixture-spec';
import { PlaybackModule } from './playback.module';

const { playback, auth } = routes;
let app: TestApp;
let title: TestTitle;

beforeAll(async () => {
  app = await TestApp.start({ imports: [PlaybackModule] });
  title = await makeTitle(app, { episodes: 4 });
});
afterAll(() => app.close());

const signedIn = async (phones: number): Promise<{ user: User; clients: TestClient[] }> => {
  const user = await app.make.user();
  const clients: TestClient[] = [];
  for (let phone = 1; phone <= phones; phone++) clients.push(await phoneOf(app, user, `Phone ${phone}`));
  return { user, clients };
};
const refused = (client: TestClient, number = 0) =>
  client.fail(playback.createPlaybackToken, {
    params: { episodeId: title.episodes[number]!.id },
    body: {},
  });

describe('one device (ARCHITECTURE 10.2)', () => {
  it('plays 1, preloads 2, swipes to 2, and after 40 seconds swipes back to 1', async () => {
    const { clients } = await signedIn(1);
    const phone = clients[0]!;
    const one = await play(phone, title.episodes[0]!);
    await beat(phone, one);
    const two = await play(phone, title.episodes[1]!);
    // Loading the next episode in advance is no stream.
    expect((await phone.call(playback.listStreams)).items).toMatchObject([
      { playbackSessionId: one.playbackSessionId },
    ]);
    await beat(phone, two);
    expect((await phone.call(playback.listStreams)).items).toMatchObject([
      { playbackSessionId: two.playbackSessionId },
    ]);
    app.clock.advance(30 * SECOND);
    await beat(phone, two);
    app.clock.advance(10 * SECOND);
    await beat(phone, one);
    expect((await phone.call(playback.listStreams)).items).toMatchObject([
      { playbackSessionId: one.playbackSessionId },
    ]);
    // Only the lease of episode 2 ended: the player may swipe forward to it again.
    const sessions = await app.prisma.playbackSession.findMany({
      where: { id: { in: [one.playbackSessionId, two.playbackSessionId] } },
      select: { id: true, endedAt: true, leaseExpiresAt: true },
    });
    expect(sessions.map(({ endedAt }) => endedAt)).toEqual([null, null]);
    expect(sessions.find(({ id }) => id === two.playbackSessionId)!.leaseExpiresAt <= app.clock.now()).toBe(
      true,
    );
    await beat(phone, two);
    await beat(phone, one);
    // The session also still renews its token.
    const renewed = await play(phone, title.episodes[0]!, { playbackSessionId: one.playbackSessionId });
    expect(renewed.playbackSessionId).toBe(one.playbackSessionId);
  });

  it('does the same for a guest, whose session is one device', async () => {
    const { client } = await guestOf(app);
    const one = await play(client, title.episodes[0]!);
    await beat(client, one);
    const two = await play(client, title.episodes[1]!);
    await beat(client, two);
    app.clock.advance(40 * SECOND);
    await beat(client, one);
  });
});

describe('several devices (BR-601, BR-1421)', () => {
  it('refuses the device above the limit, and lets it in when the first one is silent for a minute', async () => {
    const { clients } = await signedIn(2);
    const [first, second] = clients as [TestClient, TestClient];
    const waiting = await play(second, title.episodes[0]!);
    const running = await play(first, title.episodes[0]!);
    await beat(first, running);
    expect(await refused(second)).toMatchObject({
      status: 409,
      code: 'STREAM_LIMIT',
      details: { limit: 1 },
    });
    const { playbackSessionId } = waiting;
    const late = await second.fail(playback.sendHeartbeat, { body: { playbackSessionId } });
    expect(late.code).toBe('STREAM_LIMIT');
    await app.jobs.drain();
    app.clock.advance(60 * SECOND);
    await beat(second, waiting);
    const back = await first.fail(playback.sendHeartbeat, {
      body: { playbackSessionId: running.playbackSessionId },
    });
    expect(back.code).toBe('STREAM_LIMIT');
  });

  it('TV-47: the third stream of a standard plan is refused', async () => {
    const { user, clients } = await signedIn(3);
    await givePlan(app, user, 'STANDARD');
    const [one, two, three] = clients as [TestClient, TestClient, TestClient];
    for (const phone of [one, two]) await beat(phone, await play(phone, title.episodes[0]!));
    expect(await refused(three)).toMatchObject({ code: 'STREAM_LIMIT', details: { limit: 2 } });
  });

  it('never counts two streams into one place when both start in the same moment', async () => {
    const { clients } = await signedIn(4);
    const grants = await Promise.all(clients.map((phone) => play(phone, title.episodes[0]!)));
    const answers = await Promise.all(
      clients.map((phone, index) =>
        phone.send(playback.sendHeartbeat, {
          body: { playbackSessionId: grants[index]!.playbackSessionId },
        }),
      ),
    );
    expect(answers.map(({ status }) => status).sort()).toEqual([200, 409, 409, 409]);
  });

  it('frees the place with "stop other streams" within one heartbeat', async () => {
    const { clients } = await signedIn(2);
    const [old, current] = clients as [TestClient, TestClient];
    const running = await play(old, title.episodes[0]!);
    await beat(old, running);
    expect((await refused(current, 1)).code).toBe('STREAM_LIMIT');
    const list = await current.call(playback.listStreams);
    expect(list).toMatchObject({
      limit: 1,
      items: [{ platform: 'ANDROID', episodeNumber: 1, isThisDevice: false }],
    });
    expect(list.items[0]!.seriesTitle).toMatch(/^Title /);
    expect(await current.call(playback.stopOtherStreams)).toEqual({ stopped: 1 });
    await beat(current, await play(current, title.episodes[1]!));

    const { playbackSessionId } = running;
    const stopped = await old.fail(playback.sendHeartbeat, { body: { playbackSessionId } });
    expect(stopped.code).toBe('STREAM_LIMIT');
    const renewal = await old.fail(playback.createPlaybackToken, {
      params: { episodeId: title.episodes[0]!.id },
      body: { playbackSessionId },
    });
    expect(renewal.code).toBe('STREAM_LIMIT');
    expect(await current.call(playback.stopOtherStreams)).toEqual({ stopped: 0 });
  });

  it('frees the place when the player closes, also when it says so twice', async () => {
    const { clients } = await signedIn(2);
    const [first, second] = clients as [TestClient, TestClient];
    const running = await play(first, title.episodes[0]!);
    await beat(first, running);
    const params = { playbackSessionId: running.playbackSessionId };
    await first.call(playback.endPlaybackSession, { params });
    await first.call(playback.endPlaybackSession, { params });
    await beat(second, await play(second, title.episodes[0]!));
  });

  it('tells two browsers without an id apart by their address', async () => {
    const user = await app.make.user();
    const [home, office] = [await app.make.signIn(user), await app.make.signIn(user)];
    await beat(home.client, await play(home.client, title.episodes[0]!));
    expect((await refused(office.client)).code).toBe('STREAM_LIMIT');
    await beat(home.client, await play(home.client, title.episodes[1]!));
  });
});

describe('sessions of other people', () => {
  it('do not exist', async () => {
    const [{ clients: own }, { clients: strange }] = [await signedIn(1), await signedIn(1)];
    const { playbackSessionId } = await play(own[0]!, title.episodes[0]!);
    const thief = strange[0]!;
    const answers = [
      await thief.fail(playback.sendHeartbeat, { body: { playbackSessionId } }),
      await thief.fail(playback.endPlaybackSession, { params: { playbackSessionId } }),
      await thief.fail(playback.createPlaybackToken, {
        params: { episodeId: title.episodes[0]!.id },
        body: { playbackSessionId },
      }),
    ];
    expect(answers.map(({ code }) => code)).toEqual(['NOT_FOUND', 'NOT_FOUND', 'NOT_FOUND']);
  });

  it('end with the account', async () => {
    const { user, clients } = await signedIn(1);
    await beat(clients[0]!, await play(clients[0]!, title.episodes[0]!));
    const other = await app.make.signIn(user);
    await other.client.call(routes.users.requestDeletion, { body: { acknowledgeConsequences: true } });
    expect((await app.jobs.drain()).failed).toEqual([]);
    const open = await app.prisma.playbackSession.count({ where: { userId: user.id, endedAt: null } });
    expect(open).toBe(0);
    expect(await refused(other.client)).toMatchObject({ status: 403 });
  });

  it('need somebody: without a guest session there is no token', async () => {
    const error = await refused(app.client());
    expect(error.status).toBe(401);
    expect(auth.createGuestSession.auth).toBe('public');
  });
});
