import { routes } from '@platform/contracts';
import { TestApp } from '../../../../test/harness';
import { publishSeries } from '../../engagement/catalog-rows.fixture-spec';
import { EngagementModule } from '../../engagement/engagement.module';
import { DiscoveryModule } from '../discovery.module';

const { auth, catalog } = routes;
const GENRES = ['drama', 'romance', 'fantasy', 'thriller', 'action', 'mystery', 'comedy', 'drama'];

let app: TestApp;
beforeAll(async () => {
  app = await TestApp.start({ imports: [EngagementModule, DiscoveryModule] });
  for (const [index, genre] of GENRES.entries()) {
    await publishSeries(app, {
      titles: { 'en-US': `Long ${index}` },
      genres: [genre],
      episodes: 20,
      free: 20,
    });
  }
});
afterAll(() => app.close());

describe('a long feed session', () => {
  it('shows no episode twice, also far beyond the first hundred', async () => {
    const client = app.client({ countryCode: 'KG' });
    client.guestToken = (await client.call(auth.createGuestSession, { body: { uiLocale: 'en-US' } })).token;
    const seen: string[] = [];
    let cursor: string | undefined;
    do {
      const page = await client.call(catalog.getFeed, {
        query: { limit: 10, ...(cursor ? { cursor } : {}) },
      });
      expect(page.nextCursor?.length ?? 0).toBeLessThanOrEqual(512);
      seen.push(...page.items.map(({ episode }) => episode.id));
      cursor = page.nextCursor ?? undefined;
    } while (cursor && seen.length < 400);
    expect(new Set(seen).size).toBe(seen.length);
    // 160 episodes. A false hit of the filter may leave out one of them, never more than a few.
    expect(seen.length).toBeGreaterThan(150);
    expect(cursor).toBeUndefined();
  });
});
