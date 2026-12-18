import { routes } from '@platform/contracts';
import { TestApp } from '../../../../test/harness';
import { CacheService } from '../../../kernel/cache/cache.service';
import { DAY, HOUR, addMs } from '../../../kernel/util/time';
import { CATALOG_TAG } from '../../catalog/catalog.service';
import { publishSeries, type SeriesRows } from '../../engagement/catalog-rows.fixture-spec';
import { EngagementModule } from '../../engagement/engagement.module';
import { DiscoveryModule } from '../discovery.module';

const { auth, catalog } = routes;

let app: TestApp;
let ember: SeriesRows;
let tide: SeriesRows;
beforeAll(async () => {
  app = await TestApp.start({ imports: [EngagementModule, DiscoveryModule] });
  // Twins in everything the feed measures except what the statistics say.
  const twin = { genres: ['drama'], episodes: 3, publishedAt: addMs(app.clock.now(), -3 * DAY) };
  ember = await publishSeries(app, { ...twin, titles: { 'en-US': 'Ember' } });
  tide = await publishSeries(app, { ...twin, titles: { 'en-US': 'Tide' } });
});
afterAll(() => app.close());

/** The rows `analytics.rollup` writes for two days: the same starts and viewers, different completions. */
async function statistics(completes: Record<string, number>): Promise<void> {
  const now = app.clock.now();
  const today = new Date(now.toISOString().slice(0, 10));
  await app.prisma.seriesStatsDaily.deleteMany();
  await app.prisma.seriesStatsDaily.createMany({
    data: Object.entries(completes).flatMap(([seriesId, completed]) =>
      [0, 1].map((age) => ({
        seriesId,
        date: addMs(today, -age * DAY),
        starts: 120,
        completes: completed,
        firstEpisodesStarts: 100,
        firstEpisodesCompletes: completed,
        distinctViewers: 60,
        computedAt: now,
      })),
    ),
  });
  await app.get(CacheService).invalidateTag(CATALOG_TAG);
}

async function firstSeries(): Promise<string[]> {
  const client = app.client({ countryCode: 'KG' });
  client.guestToken = (await client.call(auth.createGuestSession, { body: {} })).token;
  const { items } = await client.call(catalog.getFeed, { query: { limit: 2 } });
  return items.map(({ series }) => series.id);
}

describe('quality in the feed (BR-903)', () => {
  it('puts the title that more people watch to the end above its twin', async () => {
    await statistics({ [ember.id]: 85, [tide.id]: 25 });
    expect(await firstSeries()).toEqual([ember.id, tide.id]);

    // The same numbers the other way round: completion decides, not the id or the order of creation.
    await statistics({ [ember.id]: 25, [tide.id]: 85 });
    expect(await firstSeries()).toEqual([tide.id, ember.id]);
  });

  it('follows the rows that analytics.rollup counts from the sessions (S-7)', async () => {
    await app.prisma.seriesStatsDaily.deleteMany();
    const viewers = await Promise.all(Array.from({ length: 10 }, () => app.make.user()));
    // Ten people start episode 1 of each twin; eight finish Tide and two finish Ember.
    const sessions = [tide, ember].flatMap((series, index) =>
      viewers.map(({ id }, place) => {
        const finished = place < (index === 0 ? 8 : 2);
        const startedAt = addMs(app.clock.now(), -2 * HOUR);
        return {
          userId: id,
          seriesId: series.id,
          episodeId: series.episodeIds[0]!,
          accessSource: 'FREE' as const,
          startedAt,
          watchedMs: finished ? 60_000 : 20_000,
          endPositionMs: finished ? 60_000 : 20_000,
          completed: finished,
          validViewAt: addMs(startedAt, 10_000),
        };
      }),
    );
    await app.prisma.watchHistory.createMany({ data: sessions });
    expect((await app.jobs.runCron('analytics.rollup')).failed).toEqual([]);
    await app.get(CacheService).invalidateTag(CATALOG_TAG);

    expect(await firstSeries()).toEqual([tide.id, ember.id]);
    await app.prisma.watchHistory.deleteMany({ where: { seriesId: { in: [tide.id, ember.id] } } });
  });

  it('keeps a stable order while the statistics are empty', async () => {
    await app.prisma.seriesStatsDaily.deleteMany();
    await app.get(CacheService).invalidateTag(CATALOG_TAG);
    const first = await firstSeries();
    expect(first).toHaveLength(2);
    expect(await firstSeries()).toEqual(first);
  });
});
