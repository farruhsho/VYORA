import { routes } from '@platform/contracts';
import { TestApp, type SignedIn } from '../../../test/harness';
import { MINUTE } from '../../kernel/util/time';
import { UserDataContributors } from '../users/users.types';
import { publishSeries, type SeriesRows } from './catalog-rows.fixture-spec';
import { EngagementModule } from './engagement.module';
import { EngagementService } from './engagement.service';

const { auth, engagement, users } = routes;
const UNKNOWN = '01890000-0000-7000-8000-000000000000';

let app: TestApp;
let first: SeriesRows;
let second: SeriesRows;
beforeAll(async () => {
  app = await TestApp.start({ imports: [EngagementModule] });
  first = await publishSeries(app, { titles: { 'en-US': 'Alpha' } });
  second = await publishSeries(app, { titles: { 'en-US': 'Beta' } });
});
afterAll(() => app.close());

async function guest() {
  const client = app.client();
  const { token, id: guestSessionId } = await client.call(auth.createGuestSession, { body: {} });
  client.guestToken = token;
  return { client, guestSessionId };
}

describe('likes', () => {
  it('counts a person once, however often they press', async () => {
    const [episodeId] = first.episodeIds as [string];
    const params = { episodeId };
    const { client } = await app.make.signedIn();
    const other = await guest();
    expect(await client.call(engagement.likeEpisode, { params })).toEqual({ isLiked: true, likeCount: 1 });
    expect(await client.call(engagement.likeEpisode, { params })).toEqual({ isLiked: true, likeCount: 1 });
    expect(await other.client.call(engagement.likeEpisode, { params })).toEqual({
      isLiked: true,
      likeCount: 2,
    });
    expect(await client.call(engagement.unlikeEpisode, { params })).toEqual({ isLiked: false, likeCount: 1 });
    expect(await client.call(engagement.unlikeEpisode, { params })).toEqual({ isLiked: false, likeCount: 1 });
  });

  it('survives two presses at the same moment', async () => {
    const params = { episodeId: first.episodeIds[1]! };
    const { client } = await app.make.signedIn();
    await Promise.all(Array.from({ length: 5 }, () => client.call(engagement.likeEpisode, { params })));
    expect(await app.prisma.like.count({ where: params })).toBe(1);
  });

  it('does not exist for an unknown episode', async () => {
    const { client } = await guest();
    expect((await client.fail(engagement.likeEpisode, { params: { episodeId: UNKNOWN } })).status).toBe(404);
  });
});

describe('favorites', () => {
  it('keeps a title once', async () => {
    const { client, user } = await app.make.signedIn();
    const params = { seriesId: first.id };
    const rows = () => app.prisma.favorite.count({ where: { userId: user.id } });
    for (let press = 0; press < 2; press++) {
      expect(await client.call(engagement.addFavorite, { params })).toMatchObject({ isFavorite: true });
    }
    expect(await rows()).toBe(1);
    for (let press = 0; press < 2; press++) {
      expect(await client.call(engagement.removeFavorite, { params })).toMatchObject({ isFavorite: false });
    }
    expect(await rows()).toBe(0);
    const unknown = await client.fail(engagement.addFavorite, { params: { seriesId: UNKNOWN } });
    expect(unknown.status).toBe(404);
  });
});

describe('follows', () => {
  it('needs an account, can be repeated and changes the alert', async () => {
    const params = { seriesId: first.id };
    const { client, user } = await app.make.signedIn();
    expect(await client.call(engagement.followSeries, { params, body: {} })).toEqual({
      isFollowing: true,
      notifyNewEpisodes: true,
    });
    expect(
      await client.call(engagement.followSeries, { params, body: { notifyNewEpisodes: false } }),
    ).toEqual({ isFollowing: true, notifyNewEpisodes: false });
    const rows = () => app.prisma.follow.findMany({ where: { userId: user.id } });
    expect(await rows()).toMatchObject([{ seriesId: first.id, notifyNewEpisodes: false }]);
    await client.call(engagement.unfollowSeries, { params });
    await client.call(engagement.unfollowSeries, { params });
    expect(await rows()).toEqual([]);
    const { client: visitor } = await guest();
    expect((await visitor.fail(engagement.followSeries, { params, body: {} })).status).toBe(401);
  });
});

describe('what other modules read', () => {
  it('counts likes, favorites and follows per series', async () => {
    const series = await publishSeries(app);
    const service = app.get(EngagementService);
    const people = [await app.make.signedIn(), await app.make.signedIn()] as [SignedIn, SignedIn];
    for (const { client } of people) {
      await client.call(engagement.addFavorite, { params: { seriesId: series.id } });
      await client.call(engagement.likeEpisode, { params: { episodeId: series.episodeIds[0]! } });
    }
    await people[0].client.call(engagement.followSeries, { params: { seriesId: series.id }, body: {} });
    const counts = await service.countsOf([series.id, UNKNOWN]);
    expect(counts.get(series.id)).toEqual({ likes: 2, favorites: 2, follows: 1 });
    expect(counts.get(UNKNOWN)).toEqual({ likes: 0, favorites: 0, follows: 0 });
    expect(await service.followedSeriesIds(people[0].user.id)).toEqual([series.id]);
  });
});

describe('a guest who signs in', () => {
  it('keeps favorites and likes once, finds them in the export, and loses them with the account', async () => {
    const visitor = await guest();
    const { user, client } = await app.make.signedIn();
    const seen = { episodeId: first.episodeIds[0]! };
    for (const person of [visitor.client, client]) {
      await person.call(engagement.addFavorite, { params: { seriesId: first.id } });
      await person.call(engagement.likeEpisode, { params: seen });
    }
    app.clock.advance(MINUTE);
    await visitor.client.call(engagement.addFavorite, { params: { seriesId: second.id } });
    await visitor.client.call(engagement.likeEpisode, { params: { episodeId: second.episodeIds[0]! } });

    client.guestToken = visitor.client.guestToken;
    const { offer } = await client.call(users.previewGuestMerge);
    expect(offer).toMatchObject({ counts: { favorites: 2, likes: 2 } });
    await client.call(users.mergeGuest, { body: { guestSessionId: offer!.guestSessionId, accept: true } });
    client.guestToken = null;

    const saved = await app.prisma.favorite.findMany({ where: { userId: user.id } });
    expect(saved.map(({ seriesId }) => seriesId).sort()).toEqual([first.id, second.id].sort());
    expect(await app.prisma.like.count({ where: { userId: user.id } })).toBe(2);
    expect(await app.prisma.favorite.count({ where: { guestSessionId: visitor.guestSessionId } })).toBe(0);

    await client.call(engagement.followSeries, { params: { seriesId: first.id }, body: {} });
    const contributor = app
      .get(UserDataContributors)
      .values()
      .find(({ key }) => key === 'engagement')!;
    const files: Record<string, unknown[]> = {};
    for await (const { path, content } of contributor.export(user.id)) {
      files[path] = JSON.parse(content.toString()) as unknown[];
    }
    expect(files['engagement/favorites.json']).toHaveLength(2);
    expect(files['engagement/likes.json']).toHaveLength(2);
    expect(files['engagement/follows.json']).toMatchObject([{ seriesId: first.id, title: 'Alpha' }]);

    await app.prisma.inTransaction((tx) => contributor.erase(tx, user.id));
    const where = { userId: user.id };
    expect(
      (await app.prisma.favorite.count({ where })) +
        (await app.prisma.like.count({ where })) +
        (await app.prisma.follow.count({ where })),
    ).toBe(0);
  });
});
