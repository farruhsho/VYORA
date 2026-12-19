import { routes } from '@platform/contracts';
import { TestApp, type SignedIn } from '../../../test/harness';
import { publishSeries, type SeriesRows } from '../engagement/catalog-rows.fixture-spec';
import { EngagementModule } from '../engagement/engagement.module';
import { DiscoveryModule } from './discovery.module';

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

describe('likes and free episodes in the HTTP answers (K-015)', () => {
  it('give every episode of the list its likes and whether the viewer liked it', async () => {
    const listFor = async (by: SignedIn) => {
      const { status, body } = await by.client.send(catalog.listEpisodes, { params: { seriesId: title.id } });
      expect(status).toBe(200);
      // On the wire, not only after the schema of the test client.
      return (body as { items: { likeCount: number; isLiked: boolean }[] }).items;
    };
    const forAnn = await listFor(ann);
    expect(forAnn.map(({ likeCount, isLiked }) => [likeCount, isLiked])).toEqual([
      [2, true],
      [1, true],
      [0, false],
    ]);
    const forBob = await listFor(bob);
    expect(forBob.map(({ isLiked }) => isLiked)).toEqual([true, false, false]);
    // And the answer fits its contract.
    await ann.client.call(catalog.listEpisodes, { params: { seriesId: title.id } });
  });

  it('tell every feed item how many episodes of its title are free', async () => {
    const { status, body } = await bob.client.send(catalog.getFeed);
    expect(status).toBe(200);
    const items = (body as { items: { series: { id: string }; freeEpisodeCount: number }[] }).items;
    const ours = items.filter(({ series }) => series.id === title.id);
    expect(ours.length).toBeGreaterThan(0);
    expect(ours.map(({ freeEpisodeCount }) => freeEpisodeCount)).toEqual(ours.map(() => 1));
    const page = catalog.getFeed.response.parse(body);
    expect(page.items.every(({ freeEpisodeCount }) => Number.isInteger(freeEpisodeCount))).toBe(true);
  });
});
