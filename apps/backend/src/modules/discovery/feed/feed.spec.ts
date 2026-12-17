import { routes, type FeedItem } from '@platform/contracts';
import type { TestApp } from '../../../../test/harness';
import type { TestClient } from '../../../../test/harness/client';
import { CacheService } from '../../../kernel/cache/cache.service';
import { DAY, HOUR, addMs } from '../../../kernel/util/time';
import { CATALOG_TAG } from '../../catalog/catalog.service';
import { watch } from '../../engagement/catalog-rows.fixture-spec';
import { UserDataContributors } from '../../users/users.types';
import { SixTitles } from '../six-titles.fixture-spec';
import { FeedFeedbackService } from './feed-feedback.service';
import { FeedRanking } from './feed-ranking.service';

const { catalog, engagement, users } = routes;

let titles: SixTitles;
let app: TestApp;
beforeAll(async () => {
  titles = await SixTitles.start();
  app = titles.app;
});
afterAll(() => app.close());

describe('who sees what', () => {
  it('gives a guest free episodes, locks the rest and hides nothing that fits', async () => {
    const { client } = await titles.guest();
    const items = await titles.scroll(client);
    expect(new Set(titles.slugsOf(items))).toEqual(new Set(['crystal', 'night', 'border', 'vault', 'film']));
    items.forEach(({ kind }, index) => {
      if (kind !== 'LOCKED') return;
      expect(items.slice(index + 1, index + 10).every((next) => next.kind !== 'LOCKED')).toBe(true);
    });

    const list = await client.call(catalog.listEpisodes, { params: { seriesId: titles.id('crystal') } });
    expect(list).toMatchObject({ totalCount: 12, freeEpisodeCount: 10, nextCursor: null });
    expect(list.items.map(({ access }) => access.label)).toEqual([
      ...Array<string>(10).fill('FREE'),
      'LOCKED',
      'LOCKED',
    ]);
    expect(list.items[10]!.access.canWatch).toBe(false);
  });

  it('keeps titles above the rating away from a 13-year-old', async () => {
    const { client } = await app.make.signedIn({ ageYears: 13, countryCode: 'KG' });
    expect(titles.slugsOf(await titles.scroll(client))).not.toContain('night');
    const { items } = await client.call(catalog.listSeries);
    expect(items.map(({ title }) => title)).not.toContain('Night Shift');
    const params = { seriesId: titles.id('night') };
    expect(await client.fail(catalog.listEpisodes, { params })).toMatchObject({
      status: 403,
      code: 'RATING_RESTRICTED',
    });
    expect((await client.fail(catalog.getSeriesViewerState, { params })).code).toBe('RATING_RESTRICTED');
    // The public page stays the same for everybody. The viewer state tells the reason.
    expect(await client.call(catalog.getSeries, { params: { slug: 'night' } })).toMatchObject({
      title: 'Night Shift',
      rating: 'AGE_16',
    });
  });

  it('keeps a title away from a blocked country', async () => {
    const { client } = await titles.guest({ countryCode: 'KZ' });
    expect(titles.slugsOf(await titles.scroll(client))).not.toContain('border');
    const params = { seriesId: titles.id('border') };
    expect(await client.fail(catalog.listEpisodes, { params })).toMatchObject({
      status: 403,
      code: 'GEO_BLOCKED',
    });
    // Without a country only worldwide titles are certain to be allowed.
    const { items } = await app.client().call(catalog.listSeries);
    expect(items.map(({ title }) => title)).not.toContain('Beyond the Border');
  });

  it('opens everything for a person with a plan', async () => {
    const { client } = await titles.withPlan();
    const visitor = await titles.guest();
    const params = { seriesId: titles.id('vault') };
    const states = async (caller: TestClient) =>
      (await caller.call(catalog.listEpisodes, { params })).items.map(({ access }) =>
        [access.label, access.canWatch].join(' '),
      );
    expect(await states(visitor.client)).toEqual([
      'FREE true',
      'PREMIUM false',
      'PREMIUM false',
      'PREMIUM false',
    ]);
    expect(await states(client)).toEqual(['FREE true', 'PREMIUM true', 'PREMIUM true', 'PREMIUM true']);
    expect((await titles.scroll(client)).every(({ kind }) => kind !== 'LOCKED')).toBe(true);
  });

  it('shows titles in unknown languages only when asked for', async () => {
    const { client } = await titles.guest();
    expect(titles.slugsOf(await titles.scroll(client))).not.toContain('seoul');
    expect(titles.slugsOf(await titles.scroll(client, 'FOR_YOU', true))).toContain('seoul');
  });
});

describe('the feed', () => {
  const ids = (items: readonly FeedItem[]) => items.map(({ episode }) => episode.id);

  it('gives the same order for the same data and repeats nothing on later pages', async () => {
    const { client } = await titles.guest();
    const first = await titles.scroll(client);
    expect(ids(await titles.scroll(client))).toEqual(ids(first));
    expect(new Set(ids(first)).size).toBe(first.length);
    expect(first.length).toBeGreaterThan(10);
  });

  it('begins with the series the person is in the middle of (BR-905)', async () => {
    const { client, user } = await app.make.signedIn({ countryCode: 'KG' });
    const { id: seriesId, episodeIds } = titles.of('crystal');
    await watch(app, { userId: user.id }, { seriesId, episodeId: episodeIds[0]!, completed: true });
    const page = await client.call(catalog.getFeed);
    expect(page).toMatchObject({ mode: 'FOR_YOU', isPersonalized: true, weightsVersion: 1 });
    expect(page.items[0]).toMatchObject({
      kind: 'CONTINUE',
      series: { id: seriesId },
      episode: { number: 2, isTrailer: false },
      resumePositionMs: 0,
      nextEpisodeNumber: 3,
      caption: 'Every gate has a price',
    });
    // What was finished does not come back (BR-902).
    expect(ids(await titles.scroll(client))).not.toContain(episodeIds[0]);
  });

  it('answers with the popularity list when ranking does not work (NFR-AVAIL-03)', async () => {
    const { client } = await titles.guest();
    const now = app.clock.now();
    // Viewers of seven days: another order than the one of the dates and the counters.
    await app.prisma.seriesStatsDaily.createMany({
      data: (
        [
          ['border', 300],
          ['vault', 200],
          ['night', 100],
        ] as const
      ).map(([slug, distinctViewers]) => ({
        seriesId: titles.id(slug),
        date: new Date(now.toISOString().slice(0, 10)),
        distinctViewers,
        computedAt: now,
      })),
    });
    await app.get(CacheService).invalidateTag(CATALOG_TAG);
    const rank = jest.spyOn(app.get(FeedRanking), 'rank').mockRejectedValue(new Error('The ranking is down'));
    const firstOfEach = (items: readonly FeedItem[]) => [...new Set(titles.slugsOf(items))];
    try {
      const trending = titles.slugsOf((await client.call(catalog.listTrending)).items);
      expect(trending).toEqual(['border', 'vault', 'night', 'crystal', 'film']);
      const page = await client.call(catalog.getFeed);
      expect(rank).toHaveBeenCalled();
      expect(page.isPersonalized).toBe(false);
      expect(firstOfEach(page.items)).toEqual(trending);

      // Without the hidden titles of the person as well, the feed still answers.
      const hidden = jest
        .spyOn(app.get(FeedFeedbackService), 'excluded')
        .mockRejectedValue(new Error('The database is busy'));
      try {
        expect(firstOfEach((await client.call(catalog.getFeed)).items)).toEqual(trending);
        expect(hidden).toHaveBeenCalled();
      } finally {
        hidden.mockRestore();
      }
    } finally {
      rank.mockRestore();
      await app.prisma.seriesStatsDaily.deleteMany();
      await app.get(CacheService).invalidateTag(CATALOG_TAG);
    }
  });

  it('knows when a person does not want a personal feed (BR-909)', async () => {
    const { client } = await app.make.signedIn({ countryCode: 'KG' });
    await client.call(users.updatePreferences, { body: { personalizedFeed: false } });
    expect(await client.call(catalog.getFeed)).toMatchObject({ isPersonalized: false, weightsVersion: 1 });
  });

  it('forgets a series that is hidden, and brings it back (BR-910)', async () => {
    const { client, user } = await app.make.signedIn({ countryCode: 'KG' });
    const seriesId = titles.id('night');
    for (let press = 0; press < 2; press++) {
      await client.call(catalog.sendFeedFeedback, { body: { seriesId, kind: 'HIDE_SERIES' } });
    }
    expect(await app.prisma.feedFeedback.count({ where: { userId: user.id } })).toBe(1);
    expect(titles.slugsOf(await titles.scroll(client))).not.toContain('night');
    const { items } = await client.call(catalog.listHiddenSeries);
    expect(items.map(({ series }) => series.title)).toEqual(['Night Shift']);
    expect(await client.call(catalog.getSeriesViewerState, { params: { seriesId } })).toMatchObject({
      isHidden: true,
    });
    await client.call(catalog.deleteFeedFeedback, { params: { seriesId }, query: { kind: 'HIDE_SERIES' } });
    expect(titles.slugsOf(await titles.scroll(client))).toContain('night');
  });

  it('leaves a dismissed card out for a day, and a refused title for 90 days', async () => {
    const { client, user } = await app.make.signedIn({ countryCode: 'KG' });
    await client.call(catalog.sendFeedFeedback, {
      body: { seriesId: titles.id('film'), kind: 'DISMISS_LOCKED' },
    });
    await client.call(catalog.sendFeedFeedback, {
      body: { seriesId: titles.id('night'), kind: 'NOT_INTERESTED' },
    });
    const [taste] = await app.prisma.userGenreAffinity.findMany({ where: { userId: user.id } });
    expect(taste!.adjustment.toNumber()).toBe(-0.05);
    const now = app.clock.now();
    const seenAfter = async (ms: number) => {
      app.clock.set(addMs(now, ms));
      const { client: later } = await app.make.signIn(user, { countryCode: 'KG' });
      return titles.slugsOf(await titles.scroll(later));
    };
    try {
      expect(await seenAfter(0)).not.toEqual(expect.arrayContaining(['film']));
      const nextDay = await seenAfter(25 * HOUR);
      expect(nextDay).toContain('film');
      expect(nextDay).not.toContain('night');
      expect(await seenAfter(91 * DAY)).toContain('night');
    } finally {
      app.clock.set(now);
    }
  });

  it('follows with the newest episodes first, and is empty for a guest', async () => {
    const { client } = await app.make.signedIn({ countryCode: 'KG' });
    for (const slug of ['vault', 'crystal', 'seoul']) {
      await client.call(engagement.followSeries, { params: { seriesId: titles.id(slug) }, body: {} });
    }
    const items = await titles.scroll(client, 'FOLLOWING');
    expect(titles.slugsOf(items)).toEqual(['crystal', 'seoul', 'vault']);
    expect(items.every(({ isFollowing }) => isFollowing)).toBe(true);
    expect(await titles.scroll((await titles.guest()).client, 'FOLLOWING')).toEqual([]);
  });

  it('refuses a cursor of another feed', async () => {
    const { client } = await titles.guest();
    const { nextCursor } = await client.call(catalog.getFeed, { query: { limit: 1 } });
    const error = await client.fail(catalog.getFeed, { query: { mode: 'TRENDING', cursor: nextCursor! } });
    expect(error).toMatchObject({ status: 422, code: 'VALIDATION_FAILED' });
  });
});

describe('taste', () => {
  it('counts the watched genres and moves them, with the hidden titles, into the account', async () => {
    const visitor = await titles.guest();
    const { client, user } = await app.make.signedIn({ countryCode: 'KG' });
    const now = app.clock.now();
    const { guestSessionId } = visitor;
    const refuse = (slug: string, kind: 'HIDE_SERIES' | 'NOT_INTERESTED') =>
      visitor.client.call(catalog.sendFeedFeedback, { body: { seriesId: titles.id(slug), kind } });
    await refuse('film', 'HIDE_SERIES');
    await refuse('night', 'NOT_INTERESTED');
    await visitor.client.call(engagement.addFavorite, { params: { seriesId: titles.id('crystal') } });
    const { id: seriesId, episodeIds } = titles.of('crystal');
    await app.prisma.watchHistory.create({
      data: {
        userId: user.id,
        seriesId,
        episodeId: episodeIds[0]!,
        accessSource: 'FREE',
        startedAt: now,
        endedAt: now,
        watchedMs: 55_000,
      },
    });
    client.guestToken = visitor.client.guestToken;
    await client.call(users.mergeGuest, { body: { guestSessionId, accept: true } });
    client.guestToken = null;
    await app.jobs.drain();

    expect(titles.slugsOf(await titles.scroll(client))).not.toContain('film');
    const rows = await app.prisma.userGenreAffinity.findMany({
      where: { userId: user.id },
      include: { genre: true },
    });
    const taste = Object.fromEntries(
      rows.map((row) => [row.genre.slug, [row.watchSeconds30d, Number(row.adjustment)]]),
    );
    expect(taste).toEqual({ fantasy: [55, 0], drama: [0, -0.05] });
    expect(await app.prisma.feedFeedback.count({ where: { guestSessionId } })).toBe(0);

    const contributor = app
      .get(UserDataContributors)
      .values()
      .find(({ key }) => key === 'discovery')!;
    const paths: string[] = [];
    for await (const { path, content } of contributor.export(user.id)) {
      paths.push(path);
      expect((JSON.parse(content.toString()) as unknown[]).length).toBeGreaterThan(0);
    }
    expect(paths).toEqual(['discovery/feed-feedback.json', 'discovery/genre-affinities.json']);
  });
});
