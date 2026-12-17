import { routes } from '@platform/contracts';
import { TestApp } from '../../../test/harness';
import { publishSeries, watch, type SeriesRows } from '../engagement/catalog-rows.fixture-spec';
import { EngagementModule } from '../engagement/engagement.module';
import { DiscoveryModule } from './discovery.module';

const { engagement } = routes;

let app: TestApp;
let first: SeriesRows;
let second: SeriesRows;
beforeAll(async () => {
  app = await TestApp.start({ imports: [EngagementModule, DiscoveryModule] });
  first = await publishSeries(app, { titles: { 'en-US': 'Alpha' } });
  second = await publishSeries(app, { titles: { 'en-US': 'Beta' } });
});
afterAll(() => app.close());

describe('the list of favorites', () => {
  it('shows how far the person is', async () => {
    const { client, user } = await app.make.signedIn();
    const params = { seriesId: first.id };
    for (let press = 0; press < 2; press++) {
      expect(await client.call(engagement.addFavorite, { params })).toMatchObject({ isFavorite: true });
    }
    await watch(
      app,
      { userId: user.id },
      { seriesId: first.id, episodeId: first.episodeIds[0]!, completed: true },
    );
    const { items } = await client.call(engagement.listFavorites);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      series: { id: first.id, title: 'Alpha' },
      completedEpisodes: 1,
      resume: { episodeId: first.episodeIds[1], number: 2, reason: 'NEXT_EPISODE' },
    });
    for (let press = 0; press < 2; press++) {
      expect(await client.call(engagement.removeFavorite, { params })).toMatchObject({ isFavorite: false });
    }
    expect((await client.call(engagement.listFavorites)).items).toEqual([]);
  });

  it('sorts by date, title and last visit, and pages through all of them', async () => {
    const { client, user } = await app.make.signedIn();
    const third = await publishSeries(app, { titles: { 'en-US': 'Gamma' } });
    for (const { id } of [second, first, third]) {
      await client.call(engagement.addFavorite, { params: { seriesId: id } });
      app.clock.advance(1000);
    }
    await watch(app, { userId: user.id }, { seriesId: first.id, episodeId: first.episodeIds[0]! });
    const titles = async (sort: '-addedAt' | 'addedAt' | 'title' | '-title' | '-watchedAt') => {
      const found: string[] = [];
      let cursor: string | undefined;
      do {
        const page = await client.call(engagement.listFavorites, {
          query: { sort, limit: 1, ...(cursor ? { cursor } : {}) },
        });
        found.push(...page.items.map(({ series }) => series.title));
        cursor = page.nextCursor ?? undefined;
      } while (cursor);
      return found;
    };
    expect(await titles('-addedAt')).toEqual(['Gamma', 'Alpha', 'Beta']);
    expect(await titles('addedAt')).toEqual(['Beta', 'Alpha', 'Gamma']);
    expect(await titles('title')).toEqual(['Alpha', 'Beta', 'Gamma']);
    expect(await titles('-title')).toEqual(['Gamma', 'Beta', 'Alpha']);
    expect((await titles('-watchedAt'))[0]).toBe('Alpha');
  });

  it('goes on at the same place when the last title of a page is removed before the next one', async () => {
    const { client } = await app.make.signedIn();
    const more = [
      await publishSeries(app, { titles: { 'en-US': 'Delta' } }),
      await publishSeries(app, { titles: { 'en-US': 'Epsilon' } }),
    ];
    for (const { id } of [first, second, ...more]) {
      await client.call(engagement.addFavorite, { params: { seriesId: id } });
    }
    const query = { sort: 'title', limit: 2 } as const;
    const page = await client.call(engagement.listFavorites, { query });
    expect(page.items.map(({ series }) => series.title)).toEqual(['Alpha', 'Beta']);
    await client.call(engagement.removeFavorite, { params: { seriesId: second.id } });
    const next = await client.call(engagement.listFavorites, {
      query: { ...query, cursor: page.nextCursor! },
    });
    expect(next.items.map(({ series }) => series.title)).toEqual(['Delta', 'Epsilon']);
  });

  it('hides a title that this person may not see here, and keeps the row', async () => {
    const blocked = await publishSeries(app, { geo: { mode: 'BLOCK_LIST', countries: ['KZ'] } });
    const { client } = await app.make.signedIn({ countryCode: 'KZ' });
    await client.call(engagement.addFavorite, { params: { seriesId: blocked.id } });
    expect((await client.call(engagement.listFavorites)).items).toEqual([]);
    client.countryCode = 'KG';
    expect((await client.call(engagement.listFavorites)).items).toHaveLength(1);
  });
});

it('lists what a person follows, with the alert', async () => {
  const { client } = await app.make.signedIn();
  for (const [{ id }, notifyNewEpisodes] of [
    [first, true],
    [second, false],
  ] as const) {
    await client.call(engagement.followSeries, { params: { seriesId: id }, body: { notifyNewEpisodes } });
    app.clock.advance(1000);
  }
  const { items } = await client.call(engagement.listFollows);
  expect(items.map(({ series, notifyNewEpisodes }) => [series.title, notifyNewEpisodes])).toEqual([
    ['Beta', false],
    ['Alpha', true],
  ]);
});
