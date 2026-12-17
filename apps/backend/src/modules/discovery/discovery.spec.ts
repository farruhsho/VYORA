import { routes } from '@platform/contracts';
import type { TestApp } from '../../../test/harness';
import type { TestClient } from '../../../test/harness/client';
import { CacheService } from '../../kernel/cache/cache.service';
import { DAY, addMs } from '../../kernel/util/time';
import { CatalogReadService } from '../catalog/catalog-read.service';
import { CATALOG_TAG } from '../catalog/catalog.service';
import { SixTitles } from './six-titles.fixture-spec';

const { catalog, engagement } = routes;

let titles: SixTitles;
let app: TestApp;
beforeAll(async () => {
  titles = await SixTitles.start();
  app = titles.app;
});
afterAll(() => app.close());

describe('search', () => {
  it.each([
    ['ru', 'кристалл'],
    ['en-US', 'silent crys'],
    ['en-US', 'Кристалл молчит'],
    ['en-US', 'silent cristal'],
  ])('finds a title on a page in %s by "%s"', async (locale, q) => {
    const { client } = await titles.guest();
    const page = await client.call(catalog.search, { query: { q, locale } });
    expect(page).toMatchObject({ matching: 'FULL', fallback: [], totalCount: 1 });
    expect(page.items[0]).toMatchObject({
      id: titles.id('crystal'),
      title: locale === 'ru' ? 'Кристалл молчит' : 'The Silent Crystal',
    });
  });

  it('offers popular titles when nothing matches', async () => {
    const { client } = await titles.guest();
    const page = await client.call(catalog.search, { query: { q: 'zzzz qqqq' } });
    expect(page).toMatchObject({ items: [], totalCount: 0, nextCursor: null });
    expect(page.fallback.length).toBeGreaterThan(3);
  });

  it('matches the beginning of titles when the search is down', async () => {
    const { client } = await titles.guest();
    const down = jest.spyOn(app.get(CatalogReadService), 'searchTitles').mockRejectedValue(new Error('down'));
    try {
      const page = await client.call(catalog.search, { query: { q: 'shif' } });
      expect(page.matching).toBe('TITLE_PREFIX');
      expect(page.items.map(({ title }) => title)).toEqual(['Night Shift']);
    } finally {
      down.mockRestore();
    }
  });

  it('filters, and never shows what the person may not see', async () => {
    const { client } = await titles.guest({ countryCode: 'KZ' });
    expect((await client.call(catalog.search, { query: { q: 'border' } })).items).toEqual([]);
    const films = await client.call(catalog.search, { query: { q: 'letter', contentType: 'SERIES' } });
    expect(films.items).toEqual([]);
  });

  it('suggests titles and genres while somebody types', async () => {
    const { client } = await titles.guest();
    const { series } = await client.call(catalog.suggestSearch, { query: { q: 'the' } });
    expect(series.map(({ title }) => title)).toContain('The Silent Crystal');
    const { genres } = await client.call(catalog.suggestSearch, { query: { q: 'дра', locale: 'ru' } });
    expect(genres).toEqual([{ slug: 'drama', name: 'Драма' }]);
  });
});

describe('pages of a series', () => {
  it('shows a series in the language of the page, with its languages and labels', async () => {
    const page = await app
      .client()
      .call(catalog.getSeries, { params: { slug: 'crystal' }, query: { locale: 'ru' } });
    expect(page).toMatchObject({
      title: 'Кристалл молчит',
      textLanguage: 'ru',
      episodeCount: 12,
      isAiGenerated: true,
      aiDisclosure: { video: true, audio: true, translation: false },
      languages: {
        audio: [{ code: 'ru', nativeName: 'Русский', isOriginal: true }],
        subtitles: [{ code: 'en-US', isMachineTranslated: false }],
      },
      genres: [{ slug: 'fantasy', name: 'Фэнтези' }, { slug: 'action' }],
    });
    // The short id at the end decides, whatever stands before it.
    const again = await app.client().call(catalog.getSeries, { params: { slug: page.slug } });
    expect(again.id).toBe(page.id);
    const missing = await app.client().fail(catalog.getSeries, { params: { slug: 'nothing-here' } });
    expect(missing.status).toBe(404);
  });

  it('counts likes, favorites and follows of the page as they are now', async () => {
    const { client } = await app.make.signedIn({ countryCode: 'KG' });
    const params = { seriesId: titles.id('border') };
    await client.call(engagement.addFavorite, { params });
    await client.call(engagement.followSeries, { params, body: {} });
    expect(await client.call(catalog.getSeries, { params: { slug: 'border' } })).toMatchObject({
      favoriteCount: 1,
      followCount: 1,
    });
    expect(await client.call(catalog.getSeriesViewerState, { params })).toEqual({
      isFavorite: true,
      isFollowing: true,
      notifyNewEpisodes: true,
      isHidden: false,
      resume: {
        episodeId: titles.of('border').episodeIds[0],
        number: 1,
        positionMs: 0,
        durationMs: 60_000,
        reason: 'START',
      },
    });
  });

  it('pages through episodes and starts where it is asked to', async () => {
    const { client } = await titles.guest();
    const params = { seriesId: titles.id('crystal') };
    const numbers: number[] = [];
    let cursor: string | undefined;
    do {
      const page = await client.call(catalog.listEpisodes, {
        params,
        query: { limit: 5, ...(cursor ? { cursor } : {}) },
      });
      numbers.push(...page.items.map(({ number }) => number));
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
    expect(numbers).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    const from = await client.call(catalog.listEpisodes, { params, query: { fromNumber: 11 } });
    expect(from.items.map(({ number }) => number)).toEqual([11, 12]);
  });

  it('describes one episode and its neighbours for search engines', async () => {
    const at = (episodeNumber: number) => ({ params: { slug: 'crystal', episodeNumber } });
    const client = app.client();
    expect(await client.call(catalog.getEpisodePage, at(1))).toMatchObject({
      isFree: true,
      previous: null,
      next: { number: 2 },
    });
    expect(await client.call(catalog.getEpisodePage, at(11))).toMatchObject({
      isFree: false,
      previous: { number: 10 },
      next: { number: 12 },
    });
    expect((await client.fail(catalog.getEpisodePage, at(13))).status).toBe(404);
  });

  it('shows more like this', async () => {
    const { client } = await titles.guest();
    const params = { seriesId: titles.id('night') };
    const { items } = await client.call(catalog.listRelatedSeries, { params });
    expect(items.map(({ title }) => title)).toEqual(['The Vault']);
  });
});

describe('browsing', () => {
  it('filters by language', async () => {
    const { client } = await titles.guest();
    const { items, totalCount } = await client.call(catalog.listSeries, { query: { audio: 'ko' } });
    expect(totalCount).toBe(1);
    expect(items[0]!.id).toBe(titles.id('seoul'));
  });

  it('lists, sorts and pages by genre', async () => {
    const { client } = await titles.guest();
    const params = { slug: 'drama' };
    const query = { sort: 'title', limit: 1 } as const;
    const page = await client.call(catalog.getGenre, { params, query });
    expect(page).toMatchObject({
      genre: { slug: 'drama', seriesCount: 3 },
      totalCount: 2,
      items: [{ title: 'Night Shift' }],
      relatedGenres: [{ slug: 'thriller' }],
    });
    const second = await client.call(catalog.getGenre, { params, query: { ...query, page: 2 } });
    expect(second.items.map(({ title }) => title)).toEqual(['The Vault']);
    const byCursor = await client.call(catalog.getGenre, {
      params,
      query: { ...query, cursor: page.nextCursor! },
    });
    expect(byCursor.items).toEqual(second.items);
    expect((await client.fail(catalog.getGenre, { params: { slug: 'nope' } })).status).toBe(404);
    const { items } = await client.call(catalog.listGenres);
    expect(items.map(({ slug }) => slug)).toEqual(expect.arrayContaining(['drama', 'romance', 'fantasy']));
    expect(items.every(({ seriesCount }) => seriesCount > 0)).toBe(true);
  });

  it('shows a collection while it runs, and says when it is over', async () => {
    const { client } = await titles.guest();
    const now = app.clock.now();
    for (const [slug, startsAt, endsAt] of [
      ['winter', null, addMs(now, DAY)],
      ['spring', addMs(now, DAY), null],
      ['autumn', null, addMs(now, -DAY)],
    ] as const) {
      await app.prisma.collection.create({
        data: {
          slug,
          kind: 'EDITORIAL_ROW',
          startsAt,
          endsAt,
          translations: { create: { languageCode: 'en-US', title: `Collection ${slug}` } },
          items: {
            create: ['film', 'crystal'].map((title, position) => ({ seriesId: titles.id(title), position })),
          },
        },
      });
    }
    await app.get(CacheService).invalidateTag(CATALOG_TAG);
    const page = await client.call(catalog.getCollection, { params: { slug: 'winter' } });
    expect(page.items.map(({ series }) => series.title)).toEqual(['One Last Letter', 'The Silent Crystal']);
    expect(page.collection).toMatchObject({ title: 'Collection winter', seriesCount: 2 });
    expect((await client.fail(catalog.getCollection, { params: { slug: 'spring' } })).status).toBe(404);
    expect((await client.fail(catalog.getCollection, { params: { slug: 'autumn' } })).status).toBe(410);
    const { items } = await client.call(catalog.listCollections);
    expect(items.map(({ slug }) => slug)).toEqual(['winter']);
  });
});

describe('the first screens', () => {
  it('fills the home screen and the landing page', async () => {
    const { client } = await titles.guest();
    const home = await client.call(catalog.getHome);
    expect(home.rails.map(({ kind }) => kind)).toEqual(
      expect.arrayContaining(['TRENDING', 'NEW_RELEASES', 'FILMS', 'PREMIUM']),
    );
    const russian = await client.call(catalog.getHome, { query: { locale: 'ru' } });
    expect(russian.rails.find(({ kind }) => kind === 'TRENDING')?.title).toBe('Сейчас смотрят');

    const landing = await app.client().call(catalog.getLanding, { query: { locale: 'ru' } });
    expect(landing).toMatchObject({ freeEpisodeCount: 10 });
    expect(landing.languages.find(({ code }) => code === 'ru')).toMatchObject({ audioSeriesCount: 1 });
  });

  it('follows the order of the editor, with a row only for members', async () => {
    const { id: collectionId } = await app.prisma.collection.create({
      data: {
        slug: 'picks',
        kind: 'EDITORIAL_ROW',
        translations: { create: { languageCode: 'en-US', title: 'Our picks' } },
        items: { create: { seriesId: titles.id('film'), position: 0 } },
      },
    });
    const editor = await app.make.staff('content_manager');
    const everybody = { isEnabled: true, countryCodes: [] as string[], audience: 'ALL' as const };
    await editor.client.call(routes.admin.setHomeRails, {
      body: {
        expectedVersion: 0,
        rails: [
          { source: 'COLLECTION', collectionId, ...everybody },
          { source: 'SYSTEM', key: 'FILMS', ...everybody, audience: 'REGISTERED' },
          { source: 'SYSTEM', key: 'TRENDING', ...everybody },
        ],
      },
    });
    const railsFor = async (client: TestClient) =>
      (await client.call(catalog.getHome)).rails.map(({ kind, title }) => `${kind} ${title}`);
    expect(await railsFor((await titles.guest()).client)).toEqual([
      'COLLECTION Our picks',
      'TRENDING Trending',
    ]);
    const { client } = await app.make.signedIn({ countryCode: 'KG' });
    expect(await railsFor(client)).toEqual(['COLLECTION Our picks', 'FILMS Films', 'TRENDING Trending']);
  });

  it('has a page for every language', async () => {
    const client = app.client();
    const page = await client.call(catalog.getLanguage, { params: { languageCode: 'ru' } });
    expect(page.language).toMatchObject({ code: 'ru', audioSeriesCount: 1, subtitleSeriesCount: 0 });
    expect(page.rails.map(({ kind }) => kind)).toEqual(['AUDIO_LANGUAGE', 'NEW_RELEASES', 'TRENDING']);
    expect(page.genres.map(({ slug }) => slug).sort()).toEqual(['action', 'fantasy']);
    const { items } = await client.call(catalog.listLanguages);
    expect(items.map(({ code }) => code)).toEqual(expect.arrayContaining(['en-US', 'ru']));
    expect((await client.fail(catalog.getLanguage, { params: { languageCode: 'qq' } })).status).toBe(404);
  });

  it('keeps the home screen when one part breaks', async () => {
    const { client } = await titles.guest();
    const broken = jest
      .spyOn(app.get(CatalogReadService), 'homeRails')
      .mockRejectedValue(new Error('broken'));
    try {
      expect((await client.call(catalog.getHome)).rails.length).toBeGreaterThan(2);
    } finally {
      broken.mockRestore();
    }
  });

  it('tells an app what it needs before anybody signs in', async () => {
    const config = await app.client().call(catalog.getAppConfig);
    expect(config).toMatchObject({
      freeEpisodeCount: 10,
      storeLinks: { appStore: null, googlePlay: null },
      flags: { registrations: true },
    });
    expect(config.uiLanguages.map(({ code }) => code)).toContain('ru');
  });
});

describe('popularity and counters', () => {
  it('writes the counted numbers into the catalog every hour', async () => {
    const { client } = await app.make.signedIn({ countryCode: 'KG' });
    const { id, episodeIds } = titles.of('film');
    await client.call(engagement.likeEpisode, { params: { episodeId: episodeIds[0]! } });
    await client.call(engagement.addFavorite, { params: { seriesId: id } });
    await app.jobs.runCron('discovery.counters');
    const series = await app.prisma.series.findUniqueOrThrow({ where: { id } });
    expect(series).toMatchObject({ likeCount: 1, favoriteCount: 1, followCount: 0 });
    const episode = await app.prisma.episode.findUniqueOrThrow({ where: { id: episodeIds[0]! } });
    expect(episode.likeCount).toBe(1);
  });

  it('ranks by the viewers of seven days once there are some', async () => {
    const { client } = await titles.guest();
    expect((await client.call(catalog.listTrending)).computedAt).toBeNull();
    const now = app.clock.now();
    const today = new Date(now.toISOString().slice(0, 10));
    const viewers = [
      ['night', 1, 100],
      ['border', 1, 40],
      ['film', 1, 20],
      ['vault', 0, 500],
    ] as const;
    await app.prisma.seriesStatsDaily.createMany({
      data: viewers.map(([slug, age, distinctViewers]) => ({
        seriesId: titles.id(slug),
        date: addMs(today, -age * DAY),
        distinctViewers,
        computedAt: now,
      })),
    });
    await app.get(CacheService).invalidateTag(CATALOG_TAG);
    const page = await client.call(catalog.listTrending);
    expect(page.computedAt).toBe(now.toISOString());
    expect(page.items.map(({ rank, series }) => `${rank} ${series.title}`)).toEqual([
      '1 The Vault',
      '2 Night Shift',
      '3 Beyond the Border',
      '4 One Last Letter',
      '5 The Silent Crystal',
    ]);
    expect(page.items[0]!.series.badges).toEqual(['PREMIUM', 'HOT']);
    const query = { sort: '-popularity', limit: 2 } as const;
    const { items } = await client.call(catalog.listSeries, { query });
    expect(items.map(({ title }) => title)).toEqual(['The Vault', 'Night Shift']);
  });
});
