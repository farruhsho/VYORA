import { routes } from '@platform/contracts';
import { randomUUID } from 'node:crypto';
import { TestApp, type SignedIn } from '../../../test/harness';
import { HOUR, addMs } from '../../kernel/util/time';
import { MediaModule } from '../media/media.module';
import { EPISODE_DIRECTORY, type EpisodeDirectoryPort } from '../media/media.types';
import { CatalogModule } from './catalog.module';
import { CatalogReadService } from './catalog-read.service';
import { CatalogService } from './catalog.service';
import { PublicationChecks } from './catalog.types';
import { publishTitle } from './published-title.fixture-spec';

const { admin } = routes;
const REASON = { reasonCode: 'OTHER' as const, reasonText: 'The distributor asked for it' };

let app: TestApp;
let manager: SignedIn;
let creator: SignedIn;
let read: CatalogReadService;
beforeAll(async () => {
  app = await TestApp.start({ imports: [MediaModule, CatalogModule] });
  manager = await app.make.staff('content_manager');
  creator = await app.make.staff('creator');
  read = app.get(CatalogReadService);
});
afterAll(() => app.close());

const newSeries = (
  by: SignedIn,
  body: { title?: string; contentType?: 'SERIES' | 'FILM'; slug?: string } = {},
) =>
  by.client.call(admin.createSeries, {
    body: {
      originalLanguageCode: 'ru',
      title: 'Тихая гавань',
      rating: 'AGE_13',
      isAiGenerated: false,
      ...body,
    },
  });
const episodeBody = (seriesId: string, episodeNumber: number, seasonNumber = 1) => ({
  seriesId,
  kind: 'EPISODE' as const,
  seasonNumber,
  episodeNumber,
  title: `Part ${episodeNumber}`,
  isAiGenerated: false,
});
const newEpisode = (by: SignedIn, seriesId: string, episodeNumber: number, seasonNumber = 1) =>
  by.client.call(admin.createEpisode, { body: episodeBody(seriesId, episodeNumber, seasonNumber) });

describe('series', () => {
  it('are created with texts and genres, and every change is in the audit log', async () => {
    const genres = await app.prisma.genre.findMany({ where: { slug: { in: ['drama', 'family'] } } });
    const genreIds = genres.map(({ id }) => id);
    const series = await manager.client.call(admin.createSeries, {
      body: {
        originalLanguageCode: 'ru',
        title: 'Рассвет над городом',
        synopsis: 'Инженер находит письмо от самой себя.',
        rating: 'AGE_16',
        isAiGenerated: true,
        aiDisclosure: { aiVideo: true, aiAudio: true, aiTranslation: false, labelText: null },
        genreIds,
      },
    });
    expect(series).toMatchObject({
      slug: 'rassvet-nad-gorodom',
      status: 'DRAFT',
      title: 'Рассвет над городом',
      originalLanguageCode: 'ru',
      access: { accessTier: 'STANDARD' },
    });
    expect(series.genres.map(({ id }) => id)).toEqual(genreIds);

    const params = { seriesId: series.id };
    const countryRatings = [{ countryCode: 'KG', rating: 'AGE_16' as const }];
    const changed = await manager.client.call(admin.updateSeries, {
      params,
      body: { rating: 'AGE_18', genreIds: genreIds.slice(0, 1), countryRatings },
    });
    expect(changed).toMatchObject({ rating: 'AGE_18', countryRatings });
    const english = await manager.client.call(admin.putSeriesTranslation, {
      params: { ...params, languageCode: 'en-US' },
      body: { title: 'Dawn over the city', synopsis: '', tagline: '', reviewState: 'APPROVED' },
    });
    expect(english).toMatchObject({ reviewState: 'APPROVED', reviewedBy: { id: manager.user.id } });
    const entries = await app.prisma.auditLog.findMany({
      where: { entityId: series.id },
      orderBy: { seq: 'asc' },
    });
    expect(entries.map(({ action }) => action)).toEqual([
      'content.series.create',
      'content.series.update',
      'content.series.translate',
    ]);
    const found = await manager.client.call(admin.listSeries, { query: { q: 'dawn over' } });
    expect(found.items.map(({ id }) => id)).toEqual([series.id]);
  });

  it('get another handle when the title is taken, and refuse a chosen one', async () => {
    const [first, second] = [await newSeries(manager), await newSeries(manager)];
    expect(first.slug).toBe('tikhaia-gavan');
    expect(second.slug).toMatch(/^tikhaia-gavan-[0-9a-z]{6}$/);
    const body = {
      originalLanguageCode: 'ru',
      title: 'X',
      slug: first.slug,
      rating: 'ALL' as const,
      isAiGenerated: false,
    };
    expect(await manager.client.fail(admin.createSeries, { body })).toMatchObject({
      status: 409,
      code: 'UNIQUE_CONSTRAINT',
    });
  });

  it('refuse access fields: they belong to the owner and to another route', async () => {
    const series = await newSeries(manager);
    const episode = await newEpisode(manager, series.id, 1);
    for (const body of [{ accessTier: 'PREMIUM_ONLY' }, { freeEpisodeCount: 0 }, { coinPriceDefault: 1 }]) {
      const error = await manager.client.fail(admin.updateSeries, {
        params: { seriesId: series.id },
        body: body as never,
      });
      expect(error).toMatchObject({ status: 400, code: 'UNKNOWN_FIELD' });
    }
    for (const body of [
      { accessOverride: 'FREE' },
      { coinPrice: 0 },
      { earlyAccessUntil: null },
      { status: 'PUBLISHED' },
    ]) {
      const error = await manager.client.fail(admin.updateEpisode, {
        params: { episodeId: episode.id },
        body: body as never,
      });
      expect(error).toMatchObject({ status: 400, code: 'UNKNOWN_FIELD' });
    }
  });

  it('need a published episode before they go public', async () => {
    const { id: seriesId } = await newSeries(manager);
    expect(await manager.client.fail(admin.publishSeries, { params: { seriesId } })).toMatchObject({
      status: 409,
      code: 'GATE_NOT_PASSED',
    });
  });

  it('can be taken offline and leave every answer at once', async () => {
    const { id: seriesId } = await publishTitle(app, { titles: [['ru', 'Огни порта']] });
    const params = { seriesId };
    const { slug } = (await read.seriesByIds([seriesId], 'ru')).get(seriesId)!;
    expect((await read.seriesBySlug(slug))?.id).toBe(seriesId);
    const offline = await manager.client.call(admin.unpublishSeries, { params, body: REASON });
    expect(offline).toMatchObject({ status: 'UNPUBLISHED' });
    expect(await read.seriesBySlug(slug)).toBeNull();
    expect((await read.seriesByIds([seriesId], 'ru')).size).toBe(0);
    expect(await manager.client.fail(admin.deleteSeries, { params })).toMatchObject({
      code: 'INVALID_STATE',
    });
  });

  it('are deleted while they are drafts, and their handle is free again', async () => {
    const series = await newSeries(manager, { slug: 'short-lived' });
    const { id: episodeId } = await newEpisode(manager, series.id, 1);
    const params = { seriesId: series.id };
    await manager.client.call(admin.deleteSeries, { params });
    expect(await manager.client.fail(admin.getSeries, { params })).toMatchObject({ status: 404 });
    expect(await manager.client.fail(admin.getEpisode, { params: { episodeId } })).toMatchObject({
      status: 404,
    });
    expect((await newSeries(manager, { slug: 'short-lived' })).slug).toBe('short-lived');
  });

  it('are listed page by page in one order', async () => {
    const ids: string[] = [];
    let cursor: string | null = null;
    do {
      const query = { sort: 'title' as const, limit: 2, ...(cursor ? { cursor } : {}) };
      const page: { items: { id: string }[]; nextCursor: string | null } = await manager.client.call(
        admin.listSeries,
        { query },
      );
      ids.push(...page.items.map(({ id }) => id));
      cursor = page.nextCursor;
    } while (cursor);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toHaveLength(await app.prisma.series.count({ where: { deletedAt: null } }));
  });
});

describe('free episodes', () => {
  const freeOf = async (id: string) => {
    const { freeEpisodeCount, freeEpisodeCountAuto } = await app.prisma.series.findUniqueOrThrow({
      where: { id },
    });
    return [freeEpisodeCount, freeEpisodeCountAuto];
  };

  it('follow the length of a series until somebody chooses a number (BR-101)', async () => {
    const { id: seriesId } = await newSeries(manager);
    expect(await freeOf(seriesId)).toEqual([0, true]);
    const counts: number[] = [];
    const ids: string[] = [];
    for (let number = 1; number <= 6; number++) {
      ids.push((await newEpisode(manager, seriesId, number)).id);
      counts.push((await freeOf(seriesId))[0] as number);
    }
    expect(counts).toEqual([1, 1, 1, 2, 3, 3]);
    for (const episodeId of ids.slice(3))
      await manager.client.call(admin.deleteEpisode, { params: { episodeId } });
    // Nobody has watched a draft, so the number may fall.
    expect(await freeOf(seriesId)).toEqual([1, true]);
    // A trailer is free anyway and does not count.
    await manager.client.call(admin.createEpisode, {
      body: { ...episodeBody(seriesId, 1), kind: 'TRAILER' },
    });
    expect(await freeOf(seriesId)).toEqual([1, true]);

    const set = { freeEpisodeCount: 2, freeEpisodeCountAuto: false };
    await app.prisma.inTransaction((tx) =>
      app.get(CatalogService).setAccessFields(tx, { seriesId, episodeId: null, set }),
    );
    for (const number of [4, 5, 6]) await newEpisode(manager, seriesId, number);
    expect(await freeOf(seriesId)).toEqual([2, false]);
    const { access } = await manager.client.call(admin.getSeries, { params: { seriesId } });
    expect(access).toMatchObject({ freeEpisodeCount: 2, freeEpisodeCountAuto: false });
  });

  it('never become fewer after the first release (TV-62)', async () => {
    const { id: seriesId } = await publishTitle(app, { titles: [['ru', 'Десять серий']], episodes: 8 });
    const drafts = [await newEpisode(manager, seriesId, 9), await newEpisode(manager, seriesId, 10)];
    await app.prisma.series.update({
      where: { id: seriesId },
      data: { freeEpisodeCount: 6, freeEpisodeCountAuto: true },
    });
    for (const { id: episodeId } of drafts)
      await manager.client.call(admin.deleteEpisode, { params: { episodeId } });
    expect(await freeOf(seriesId)).toEqual([6, true]);
    for (let number = 9; number <= 18; number++) await newEpisode(manager, seriesId, number);
    expect(await freeOf(seriesId)).toEqual([10, true]);
  });
});

describe('films', () => {
  it('have exactly one episode: the API and the database refuse a second one', async () => {
    const film = await newSeries(manager, { contentType: 'FILM', title: 'Один вечер' });
    expect(film).toMatchObject({ episodeCount: 1, access: { freeEpisodeCount: 0, adUnlockScope: 'FILM' } });
    for (const episodeNumber of [1, 2]) {
      const error = await manager.client.fail(admin.createEpisode, {
        body: episodeBody(film.id, episodeNumber),
      });
      expect(error).toMatchObject({ status: 409, code: 'INVALID_STATE' });
    }
    const season = await app.prisma.season.findFirstOrThrow({ where: { seriesId: film.id } });
    const second = app.prisma.episode.create({
      data: { seriesId: film.id, seasonId: season.id, episodeNumber: 2, originalLanguageCode: 'ru' },
    });
    await expect(second).rejects.toThrow();
    expect(await app.prisma.episode.count({ where: { seriesId: film.id } })).toBe(1);

    const { items } = await manager.client.call(admin.listEpisodes, { query: { seriesId: film.id } });
    expect(items).toHaveLength(1);
    const params = { episodeId: items[0]!.id };
    expect(await manager.client.fail(admin.deleteEpisode, { params })).toMatchObject({
      code: 'INVALID_STATE',
    });
    // A trailer is no episode.
    const trailer = await manager.client.call(admin.createEpisode, {
      body: { ...episodeBody(film.id, 1), kind: 'TRAILER' },
    });
    expect(trailer).toMatchObject({ kind: 'TRAILER', sequenceIndex: null });
  });

  it('can become a series before the first release, and back while there is one episode', async () => {
    const { id: seriesId } = await newSeries(manager, { contentType: 'FILM' });
    const change = (contentType: 'SERIES' | 'FILM') =>
      manager.client.send(admin.updateSeries, { params: { seriesId }, body: { contentType } });
    const access = async () => (await manager.client.call(admin.getSeries, { params: { seriesId } })).access;
    expect((await change('SERIES')).status).toBe(200);
    expect(await access()).toMatchObject({ freeEpisodeCount: 1, freeEpisodeCountAuto: true });
    expect((await change('FILM')).status).toBe(200);
    expect(await access()).toMatchObject({ freeEpisodeCount: 0, freeEpisodeCountAuto: false });
    expect((await change('SERIES')).status).toBe(200);
    await newEpisode(manager, seriesId, 2);
    expect(await change('FILM')).toMatchObject({
      status: 409,
      body: { error: { code: 'INVALID_STATE', details: { currentState: 'HAS_EPISODES' } } },
    });
  });
});

describe('episodes', () => {
  it('keep one order over all seasons while they are added, moved and deleted', async () => {
    const { id: seriesId } = await newSeries(manager);
    const c = await newEpisode(manager, seriesId, 1, 2);
    const a = await newEpisode(manager, seriesId, 1);
    const b = await newEpisode(manager, seriesId, 2);
    const order = async () => {
      const rows = await app.prisma.episode.findMany({
        where: { seriesId, deletedAt: null },
        orderBy: { sequenceIndex: 'asc' },
      });
      expect(rows.map(({ sequenceIndex }) => sequenceIndex)).toEqual(rows.map((_, index) => index + 1));
      return rows.map(({ id }) => id);
    };
    expect(await order()).toEqual([a.id, b.id, c.id]);
    const again = await manager.client.fail(admin.createEpisode, { body: episodeBody(seriesId, 2) });
    expect(again).toMatchObject({ status: 409, code: 'UNIQUE_CONSTRAINT' });
    await manager.client.call(admin.updateEpisode, {
      params: { episodeId: a.id },
      body: { seasonNumber: 2, episodeNumber: 2 },
    });
    expect(await order()).toEqual([b.id, c.id, a.id]);
    await manager.client.call(admin.deleteEpisode, { params: { episodeId: b.id } });
    expect(await order()).toEqual([c.id, a.id]);
    // The number is free again.
    expect((await newEpisode(manager, seriesId, 2)).sequenceIndex).toBe(1);
  });

  it('keep their number after the first release', async () => {
    const { episodeIds } = await publishTitle(app, { titles: [['ru', 'Пять минут']] });
    const error = await manager.client.fail(admin.updateEpisode, {
      params: { episodeId: episodeIds[0]! },
      body: { episodeNumber: 9 },
    });
    expect(error).toMatchObject({ status: 409, code: 'SEQUENCE_LOCKED' });
  });

  it('are counted when they go offline', async () => {
    const { id, episodeIds } = await publishTitle(app, { titles: [['ru', 'Две сестры']], episodes: 2 });
    const params = { episodeId: episodeIds[1]! };
    await manager.client.call(admin.unpublishEpisode, { params, body: REASON });
    expect(await read.episodesOf(id, { from: 1, to: 9 }, 'ru')).toHaveLength(1);
    expect((await read.seriesByIds([id], 'ru')).get(id)).toMatchObject({ publishedEpisodeCount: 1 });
    const again = await manager.client.fail(admin.unpublishEpisode, { params, body: REASON });
    expect(again).toMatchObject({ code: 'INVALID_STATE' });
  });

  it('cannot be submitted while nobody can check the gates', async () => {
    // The application registers the studio, which checks the gates. Here the catalogue runs with an empty set of
    // checks, as if the studio were missing. A missing check must never read as "nothing to complain about".
    const { id: seriesId } = await newSeries(manager);
    const { id } = await newEpisode(manager, seriesId, 1);
    const catalog = app.get(CatalogService) as unknown as { checks: PublicationChecks };
    const registered = catalog.checks;
    catalog.checks = new PublicationChecks();
    try {
      const blockers = app.asSystem(() =>
        app.prisma.inTransaction((tx) => app.get(CatalogService).publicationBlockers(tx, id)),
      );
      await expect(blockers).rejects.toThrow('"gates" is not registered');
      const { status } = await manager.client.send(admin.submitEpisode, { params: { episodeId: id } });
      expect(status).toBe(500);
    } finally {
      catalog.checks = registered;
    }
    expect(await app.prisma.episode.findUniqueOrThrow({ where: { id } })).toMatchObject({
      status: 'DRAFT',
    });
  });

  it('give the media module what it needs', async () => {
    const { id: seriesId } = await newSeries(creator);
    const { id: episodeId } = await newEpisode(creator, seriesId, 1);
    const directory = app.get<EpisodeDirectoryPort>(EPISODE_DIRECTORY);
    expect(await directory.find(episodeId)).toEqual({
      episodeId,
      seriesId,
      projectId: null,
      ownerUserId: creator.user.id,
      originalLanguageCode: 'ru',
      status: 'DRAFT',
      currentVideoAssetId: null,
    });
    expect(await directory.find(randomUUID())).toBeNull();
  });
});

describe('creators', () => {
  it('work on their own titles only, and those of others do not exist for them', async () => {
    const own = await newSeries(creator);
    expect(own.owner).toMatchObject({ id: creator.user.id });
    const foreign = await newSeries(manager);
    const { id: episodeId } = await newEpisode(manager, foreign.id, 1);
    const series = { params: { seriesId: foreign.id } };
    const episode = { params: { episodeId } };
    const text = { title: 'Mine', synopsis: '', reviewState: 'DRAFT' as const };
    const { client } = creator;
    const answers = [
      await client.fail(admin.getSeries, series),
      await client.fail(admin.updateSeries, { ...series, body: { rating: 'ALL' } }),
      await client.fail(admin.putSeriesTranslation, {
        params: { ...series.params, languageCode: 'ru' },
        body: { ...text, tagline: '' },
      }),
      await client.fail(admin.deleteSeries, series),
      await client.fail(admin.createEpisode, { body: episodeBody(foreign.id, 5) }),
      await client.fail(admin.getEpisode, episode),
      await client.fail(admin.updateEpisode, { ...episode, body: { ratingOverride: 'ALL' } }),
      await client.fail(admin.putEpisodeTranslation, {
        params: { episodeId, languageCode: 'ru' },
        body: text,
      }),
      await client.fail(admin.submitEpisode, episode),
      await client.fail(admin.deleteEpisode, episode),
    ];
    expect(answers.map(({ status }) => status)).toEqual(Array(10).fill(404));

    const { items } = await client.call(admin.listSeries, { query: { limit: 100 } });
    expect(new Set(items.map(({ owner }) => owner?.id))).toEqual(new Set([creator.user.id]));
    const episodes = await client.call(admin.listEpisodes, { query: { limit: 100 } });
    expect(episodes.items.some(({ id }) => id === episodeId)).toBe(false);
    // Nobody gives a title away, or makes one for somebody else.
    const given = await client.fail(admin.updateSeries, {
      params: { seriesId: own.id },
      body: { ownerUserId: manager.user.id },
    });
    expect(given).toMatchObject({ status: 403 });
  });

  it('cannot decide what is public or how the home screen looks', async () => {
    const { id: seriesId } = await newSeries(creator);
    const { id: episodeId } = await newEpisode(creator, seriesId, 1);
    const { client } = creator;
    const genre = { params: { genreId: randomUUID() } };
    const collection = { params: { collectionId: randomUUID() } };
    const answers = [
      await client.fail(admin.publishSeries, { params: { seriesId } }),
      await client.fail(admin.unpublishSeries, { params: { seriesId }, body: REASON }),
      await client.fail(admin.unpublishEpisode, { params: { episodeId }, body: REASON }),
      await client.fail(admin.createGenre, {
        body: { slug: 'mine', names: [{ languageCode: 'en-US', name: 'Mine' }], isActive: true },
      }),
      await client.fail(admin.updateGenre, { ...genre, body: { isActive: false } }),
      await client.fail(admin.deleteGenre, genre),
      await client.fail(admin.reorderGenres, { body: { ids: [randomUUID()] } }),
      await client.fail(admin.createCollection, { body: collectionBody('mine') }),
      await client.fail(admin.updateCollection, { ...collection, body: { isActive: false } }),
      await client.fail(admin.setCollectionSeries, { ...collection, body: { seriesIds: [] } }),
      await client.fail(admin.deleteCollection, collection),
      await client.fail(admin.setHomeRails, { body: { expectedVersion: 0, rails: [] } }),
    ];
    expect(answers.map(({ status }) => status)).toEqual(Array(12).fill(403));
    const viewer = await app.make.signedIn();
    expect(await viewer.client.fail(admin.listSeries)).toMatchObject({ status: 403 });
    expect(await app.client().fail(admin.listSeries)).toMatchObject({ status: 401 });
  });
});

describe('genres', () => {
  it('are created, renamed, ordered and deleted', async () => {
    const { client } = manager;
    const before = await read.genres('ru');
    const body = { slug: 'medical', names: [{ languageCode: 'en-US', name: 'Medical' }], isActive: true };
    const genre = await client.call(admin.createGenre, { body });
    expect(genre).toMatchObject({ slug: 'medical', seriesCount: 0 });
    expect(await client.fail(admin.createGenre, { body })).toMatchObject({ code: 'UNIQUE_CONSTRAINT' });

    const params = { genreId: genre.id };
    const names = [
      { languageCode: 'en-US', name: 'Hospital' },
      { languageCode: 'ru', name: 'Больница' },
    ];
    expect((await client.call(admin.updateGenre, { params, body: { names } })).names).toEqual(names);
    const ids = (await client.call(admin.listGenres)).items.map(({ id }) => id);
    const order = [genre.id, ...ids.filter((id) => id !== genre.id)];
    const { items } = await client.call(admin.reorderGenres, { body: { ids: order } });
    expect(items.map(({ id }) => id)).toEqual(order);
    expect((await read.genres('ru')).length).toBeGreaterThanOrEqual(before.length);
    // An order that forgets a genre was made from an old list.
    const old = await client.fail(admin.reorderGenres, { body: { ids: order.slice(1) } });
    expect(old).toMatchObject({ status: 409, code: 'CONFLICT' });
    await client.call(admin.deleteGenre, { params });
    expect(await client.fail(admin.updateGenre, { params, body: { names } })).toMatchObject({ status: 404 });
  });

  it('stay while a title uses them', async () => {
    const drama = await app.prisma.genre.findUniqueOrThrow({ where: { slug: 'drama' } });
    await publishTitle(app, { titles: [['ru', 'Мост']], genres: ['drama'] });
    const error = await manager.client.fail(admin.deleteGenre, { params: { genreId: drama.id } });
    expect(error).toMatchObject({ status: 409, code: 'INVALID_STATE' });
    const view = (await read.genres('ru')).find(({ slug }) => slug === 'drama');
    expect(view).toMatchObject({ name: 'Драма' });
    expect(view!.seriesCount).toBeGreaterThan(0);
  });
});

const collectionBody = (slug: string) => ({
  slug,
  kind: 'EDITORIAL_ROW' as const,
  isActive: true,
  startsAt: null,
  endsAt: null,
  countryCodes: [],
  translations: [
    { languageCode: 'en-US', title: 'For the evening', subtitle: null },
    { languageCode: 'ru', title: 'На вечер', subtitle: null },
  ],
});

describe('collections and home rails', () => {
  it('show public titles in the order of the editor', async () => {
    const { client } = manager;
    const { id: collectionId } = await client.call(admin.createCollection, {
      body: collectionBody('evening'),
    });
    const first = await publishTitle(app, { titles: [['ru', 'Первый снег']] });
    const second = await publishTitle(app, { titles: [['ru', 'Последний поезд']] });
    const draft = await newSeries(manager);
    const params = { collectionId };
    const seriesIds = [second.id, draft.id, first.id];
    const detail = await client.call(admin.setCollectionSeries, { params, body: { seriesIds } });
    expect(detail.series.map(({ id }) => id)).toEqual(seriesIds);
    const viewed = async () => (await read.collections('ru')).find(({ id }) => id === collectionId);
    expect(await viewed()).toMatchObject({ title: 'На вечер', seriesIds: [second.id, first.id] });
    const page = await read.publishedSeries({
      collectionSlug: 'evening',
      sort: 'TITLE',
      cursor: null,
      limit: 10,
      locale: 'ru',
    });
    expect(page.items.map(({ title }) => title)).toEqual(['Первый снег', 'Последний поезд']);

    const unknown = { params, body: { seriesIds: [randomUUID()] } };
    expect(await client.fail(admin.setCollectionSeries, unknown)).toMatchObject({
      code: 'VALIDATION_FAILED',
    });
    const startsAt = addMs(app.clock.now(), HOUR).toISOString();
    await client.call(admin.updateCollection, { params, body: { startsAt } });
    expect(await viewed()).toBeUndefined();
    const endsAt = app.clock.now().toISOString();
    expect(await client.fail(admin.updateCollection, { params, body: { endsAt } })).toMatchObject({
      code: 'VALIDATION_FAILED',
    });
    const { items } = await client.call(admin.listCollections, { query: { kind: 'EDITORIAL_ROW' } });
    expect(items.map(({ id }) => id)).toContain(collectionId);
  });

  it('give the second of two editors a conflict', async () => {
    const { client } = manager;
    const other = await app.make.staff('content_manager');
    const { id: collectionId } = await client.call(admin.createCollection, {
      body: collectionBody('weekend'),
    });
    const { version, rails } = await client.call(admin.getHomeRails);
    expect(rails.length).toBeGreaterThan(0);
    const rail = {
      source: 'COLLECTION' as const,
      collectionId,
      isEnabled: true,
      audience: 'ALL' as const,
      countryCodes: [],
    };
    const body = { expectedVersion: version, rails: [rail, ...rails.slice(0, 2)] };
    const answers = await Promise.all([
      client.send(admin.setHomeRails, { body }),
      other.client.send(admin.setHomeRails, { body: { expectedVersion: version, rails: [] } }),
    ]);
    expect(answers.map(({ status }) => status).sort()).toEqual([200, 409]);
    expect(answers.find(({ status }) => status === 409)!.body).toMatchObject({
      error: { code: 'VERSION_CONFLICT', details: { currentVersion: version + 1 } },
    });

    const current = await client.call(admin.getHomeRails);
    await client.call(admin.setHomeRails, { body: { ...body, expectedVersion: current.version } });
    // Viewers get no empty shelf.
    expect((await read.homeRails('ru'))[0]).toMatchObject({ source: 'SYSTEM' });
    const { id: seriesId } = await publishTitle(app, { titles: [['ru', 'Суббота']] });
    const filled = { params: { collectionId }, body: { seriesIds: [seriesId] } };
    await client.call(admin.setCollectionSeries, filled);
    expect((await read.homeRails('ru'))[0]).toMatchObject({
      source: 'COLLECTION',
      collection: { title: 'На вечер' },
    });
    const twice = { expectedVersion: current.version + 1, rails: [rail, rail] };
    expect(await client.fail(admin.setHomeRails, { body: twice })).toMatchObject({
      code: 'VALIDATION_FAILED',
    });

    // A deleted collection leaves no hole on the home screen.
    await client.call(admin.deleteCollection, { params: { collectionId } });
    expect((await client.call(admin.getHomeRails)).rails).toEqual(rails.slice(0, 2));
    expect((await read.homeRails('ru')).every(({ source }) => source === 'SYSTEM')).toBe(true);
  });
});

describe('what viewers read', () => {
  const search = async (text: string, locale = 'ru') =>
    (await read.searchTitles({ text, locale, cursor: null, limit: 10 })).items.map(({ title }) => title);

  it('finds a Cyrillic title, a translated one and one with a typing error', async () => {
    const russian = 'Наследница ледяного дома';
    await publishTitle(app, {
      titles: [
        ['ru', russian],
        ['en-US', 'The Heiress of the Ice House'],
        ['de', 'Die Erbin des Eishauses', 'DRAFT'],
      ],
    });
    await publishTitle(app, { titles: [['en-US', 'Midnight Contract']] });
    expect(await search('наследница')).toEqual([russian]);
    expect(await search('НАСЛЕДНИЦА ЛЕДЯНОГО')).toEqual([russian]);
    // One wrong letter, one missing letter, two letters in the wrong order.
    expect(await search('наследнеца')).toContain(russian);
    expect(await search('midnght')).toContain('Midnight Contract');
    expect(await search('contarct')).toContain('Midnight Contract');
    expect(await search('heiress', 'ru')).toEqual([russian]);
    expect(await search('heiress', 'en-US')).toEqual(['The Heiress of the Ice House']);
    // Nobody approved the German title.
    expect(await search('Erbin')).toEqual([]);
    expect(await search('%')).toEqual([]);
    expect(await search('   ')).toEqual([]);
  });

  it('ranks an exact title, then a whole word, then the beginning of a word, and folds «ё»', async () => {
    await publishTitle(app, { titles: [['ru', 'Пепельный рассвет']] });
    await publishTitle(app, { titles: [['ru', 'Король: ПЕПЕЛ']] });
    await publishTitle(app, { titles: [['ru', 'Пепел']] });
    await publishTitle(app, { titles: [['ru', 'Ёжик в тумане']] });
    expect(await search('пепел')).toEqual(['Пепел', 'Король: ПЕПЕЛ', 'Пепельный рассвет']);
    expect((await search('КОРОЛЬ пепел'))[0]).toBe('Король: ПЕПЕЛ');
    expect(await search('ежик')).toEqual(['Ёжик в тумане']);
    expect(await search('ёжик в')).toEqual(['Ёжик в тумане']);
    // A typing error is still found by trigrams, but it is not a real match.
    const typo = await read.searchTitles({ text: 'Пепль', locale: 'ru', cursor: null, limit: 10 });
    expect(typo.strictIds).toEqual([]);
    const real = await read.searchTitles({ text: 'пепел', locale: 'ru', cursor: null, limit: 10 });
    expect(real.strictIds).toHaveLength(3);
    expect(real.titleIds).toHaveLength(3);
  });

  it('does not find a draft', async () => {
    await newSeries(manager, { title: 'Совершенно секретно' });
    expect(await search('совершенно секретно')).toEqual([]);
  });

  it('pages through titles of one language and one type', async () => {
    for (const title of ['Ясный день', 'Ёлка', 'Азбука'])
      await publishTitle(app, { titles: [['ru', title]], contentType: 'FILM', audio: ['ru', 'ky'] });
    const titles: string[] = [];
    let cursor: string | null = null;
    do {
      const page: Awaited<ReturnType<CatalogReadService['publishedSeries']>> = await read.publishedSeries({
        languageCode: 'ky',
        contentType: 'FILM',
        sort: 'TITLE',
        cursor,
        limit: 1,
        locale: 'ru',
      });
      titles.push(...page.items.map(({ title }) => title));
      cursor = page.nextCursor;
    } while (cursor);
    expect(titles).toEqual(['Азбука', 'Ёлка', 'Ясный день']);
    const languages = await read.languages();
    expect(languages.find(({ code }) => code === 'ky')).toMatchObject({
      audioSeriesCount: 3,
      subtitleSeriesCount: 0,
    });
  });

  it('gives the original texts until a translation is approved', async () => {
    const { id } = await publishTitle(app, {
      titles: [
        ['ru', 'Чужое имя'],
        ['ky', 'Бөтөн ысым', 'DRAFT'],
      ],
    });
    const view = async () => (await read.seriesByIds([id], 'ky')).get(id)!;
    expect(await view()).toMatchObject({ title: 'Чужое имя', textLanguage: 'ru' });
    await manager.client.call(admin.putSeriesTranslation, {
      params: { seriesId: id, languageCode: 'ky' },
      body: { title: 'Бөтөн ысым', synopsis: '', tagline: '', reviewState: 'APPROVED' },
    });
    // The cached copy is gone with the change.
    expect(await view()).toMatchObject({ title: 'Бөтөн ысым', textLanguage: 'ky' });
  });

  it('knows the facts for the access decision', async () => {
    const { id, episodeIds } = await publishTitle(app, { titles: [['ru', 'Цена тишины']] });
    const episodeId = episodeIds[0]!;
    const catalog = app.get(CatalogService);
    const facts = await catalog.episodeFacts([episodeId, randomUUID()]);
    expect([...facts.keys()]).toEqual([episodeId]);
    expect(facts.get(episodeId)).toMatchObject({
      seriesId: id,
      sequenceIndex: 1,
      status: 'PUBLISHED',
      accessTier: 'STANDARD',
      isDeleted: false,
    });
    const set = { accessOverride: 'PREMIUM_ONLY' as const, coinPrice: 25 };
    await app.prisma.inTransaction((tx) => catalog.setAccessFields(tx, { seriesId: id, episodeId, set }));
    expect((await catalog.episodeFacts([episodeId])).get(episodeId)).toMatchObject({
      accessOverride: 'PREMIUM_ONLY',
      price: 25,
    });
  });
});
