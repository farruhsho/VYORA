import { EpisodeListQuerySchema, FeedQuerySchema, routes } from '@platform/contracts';
import { TestApp, type SignedIn } from '../../../test/harness';
import { publishSeries, type SeriesRows } from '../engagement/catalog-rows.fixture-spec';
import { EngagementModule } from '../engagement/engagement.module';
import { DiscoveryModule } from './discovery.module';
import { FeedService } from './feed/feed.service';
import { SeriesService } from './series.service';

const { catalog, engagement } = routes;

let app: TestApp;
let ann: SignedIn;
let bob: SignedIn;
let title: SeriesRows;
beforeAll(async () => {
  app = await TestApp.start({ imports: [EngagementModule, DiscoveryModule] });
  title = await publishSeries(app, { episodes: 3, free: 1 });
  [ann, bob] = await Promise.all([app.make.signedIn(), app.make.signedIn()]);
  const like = (by: SignedIn, episodeId: string) =>
    by.client.call(engagement.likeEpisode, { params: { episodeId } });
  await like(ann, title.episodeIds[0]!);
  await like(ann, title.episodeIds[1]!);
  await like(bob, title.episodeIds[0]!);
});
afterAll(() => app.close());

describe('likes of an episode list and free episodes of a feed item (K-015)', () => {
  it('give every episode of the list its likes and whether the viewer liked it', async () => {
    const listFor = (by: SignedIn) =>
      app.asPerson(by, () => app.get(SeriesService).episodes(title.id, EpisodeListQuerySchema.parse({})));
    const forAnn = await listFor(ann);
    expect(forAnn.items.map(({ likeCount, isLiked }) => [likeCount, isLiked])).toEqual([
      [2, true],
      [1, true],
      [0, false],
    ]);
    const forBob = await listFor(bob);
    expect(forBob.items.map(({ isLiked }) => isLiked)).toEqual([true, false, false]);
    // The contract names the fields, so the route passes them on.
    const answer = await ann.client.call(catalog.listEpisodes, { params: { seriesId: title.id } });
    expect(answer.items.map(({ likeCount, isLiked }) => [likeCount, isLiked])).toEqual([
      [2, true],
      [1, true],
      [0, false],
    ]);
  });

  it('tell every feed item how many episodes of its title are free, for the locked ones', async () => {
    const page = await app.asPerson(bob, () => app.get(FeedService).page(FeedQuerySchema.parse({})));
    const ours = page.items.filter(({ series }) => series.id === title.id);
    expect(ours.length).toBeGreaterThan(0);
    expect(ours.map(({ freeEpisodeCount }) => freeEpisodeCount)).toEqual(ours.map(() => 1));
    const answer = await bob.client.call(catalog.getFeed);
    const fromRoute = answer.items.filter(({ series }) => series.id === title.id);
    expect(fromRoute.map(({ freeEpisodeCount }) => freeEpisodeCount)).toEqual(fromRoute.map(() => 1));
  });
});
