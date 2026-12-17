import { routes, type FeedItem, type FeedMode } from '@platform/contracts';
import { TestApp, type SignedIn } from '../../../test/harness';
import type { TestClient } from '../../../test/harness/client';
import { DAY, addMs } from '../../kernel/util/time';
import { publishSeries, type SeriesOptions, type SeriesRows } from '../engagement/catalog-rows.fixture-spec';
import { EngagementModule } from '../engagement/engagement.module';
import { DiscoveryModule } from './discovery.module';

const { auth, catalog } = routes;

/** A small platform: one title for each rule that decides who sees what. */
const TITLES: Record<string, SeriesOptions & { age: number }> = {
  crystal: {
    titles: { ru: 'Кристалл молчит', 'en-US': 'The Silent Crystal' },
    tagline: 'Every gate has a price',
    genres: ['fantasy', 'action'],
    episodes: 12,
    subtitles: ['en-US'],
    age: 1,
  },
  night: { titles: { 'en-US': 'Night Shift' }, genres: ['drama'], rating: 'AGE_16', age: 2 },
  border: {
    titles: { 'en-US': 'Beyond the Border' },
    genres: ['romance'],
    geo: { mode: 'BLOCK_LIST', countries: ['KZ'] },
    age: 3,
  },
  vault: {
    titles: { 'en-US': 'The Vault' },
    genres: ['drama', 'thriller'],
    accessTier: 'PREMIUM_ONLY',
    free: 1,
    episodes: 4,
    age: 20,
  },
  film: {
    titles: { 'en-US': 'One Last Letter' },
    contentType: 'FILM',
    genres: ['romance'],
    completion: 'COMPLETED',
    age: 30,
  },
  seoul: { titles: { ko: '서울의 밤' }, genres: ['drama'], age: 5 },
};

export class SixTitles {
  private readonly rows = new Map<string, SeriesRows>();

  private constructor(readonly app: TestApp) {}

  static async start(): Promise<SixTitles> {
    const platform = new SixTitles(await TestApp.start({ imports: [EngagementModule, DiscoveryModule] }));
    const now = platform.app.clock.now();
    try {
      for (const [slug, { age, ...options }] of Object.entries(TITLES)) {
        const publishedAt = addMs(now, -age * DAY);
        platform.rows.set(slug, await publishSeries(platform.app, { slug, publishedAt, ...options }));
      }
    } catch (error) {
      // Without this the open server would keep the test run alive forever.
      await platform.app.close();
      throw error;
    }
    return platform;
  }

  of(slug: string): SeriesRows {
    return this.rows.get(slug)!;
  }
  id(slug: string): string {
    return this.of(slug).id;
  }
  slugsOf(items: readonly { series: { id: string } }[]): string[] {
    return items.map(({ series }) => [...this.rows].find(([, { id }]) => id === series.id)![0]);
  }

  async guest(options: { countryCode?: string; locale?: string } = {}) {
    const client = this.app.client({ countryCode: 'KG', ...options });
    const session = await client.call(auth.createGuestSession, { body: {} });
    client.guestToken = session.token;
    return { client, guestSessionId: session.id };
  }

  async withPlan(): Promise<SignedIn> {
    const person = await this.app.make.signedIn({ countryCode: 'KG' });
    const now = this.app.clock.now();
    await this.app.prisma.entitlement.create({
      data: {
        userId: person.user.id,
        source: 'ADMIN_COMP',
        state: 'ACTIVE',
        startsAt: now,
        periodEnd: addMs(now, 30 * DAY),
        accessUntil: addMs(now, 30 * DAY),
        planTier: 'PREMIUM',
        contentAccess: 'ALL',
        adExperience: 'AD_FREE',
        maxQualityHeight: 1080,
        maxStreams: 2,
        maxDevices: 4,
        grantedById: person.user.id,
        reasonCode: 'OTHER',
      },
    });
    return person;
  }

  /** Every page of a feed, the way somebody scrolls through it. */
  async scroll(client: TestClient, mode: FeedMode = 'FOR_YOU', allLanguages = false): Promise<FeedItem[]> {
    const items: FeedItem[] = [];
    let cursor: string | undefined;
    do {
      const page = await client.call(catalog.getFeed, {
        query: { mode, allLanguages, limit: 4, ...(cursor ? { cursor } : {}) },
      });
      items.push(...page.items);
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
    return items;
  }
}
