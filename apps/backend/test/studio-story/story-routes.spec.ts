import { UNBOUND_ROUTE_IDS, routes, type RouteDef } from '@platform/contracts';
import { RouteRegistry } from '../../src/kernel/http/route.registry';
import { StudioStoryModule } from '../../src/modules/studio/story/studio-story.module';
import { TestApp } from '../harness';

/** What startup.spec checks for every module, for the routes of this one before it is wired into AppModule. */
const OWN = [
  'listProjects',
  'createProject',
  'getProject',
  'listEpisodes',
  'createEpisodes',
  'getPipeline',
  'getScript',
  'saveScriptDraft',
  'createScriptVersion',
  'listScenes',
  'createScene',
  'getScene',
  'updateScene',
  'deleteScene',
  'keepStaleScene',
  'decideGate',
] as const;

describe('routes of the studio story module', () => {
  let app: TestApp;
  beforeAll(async () => {
    app = await TestApp.start({ imports: [StudioStoryModule] });
  });
  afterAll(() => app.close());

  it('binds each of its routes once, and none of them is on the unbound list', () => {
    const bound = app
      .get(RouteRegistry)
      .list()
      .map(({ route }) => route.id);
    expect(new Set(bound).size).toBe(bound.length);
    const own = OWN.map((name) => routes.studio[name].id);
    expect(own.filter((id) => !bound.includes(id))).toEqual([]);
    expect(own.filter((id) => UNBOUND_ROUTE_IDS.has(id))).toEqual([]);
  });

  it('serves them under the contract path and closes them to anonymous callers', async () => {
    const client = app.client();
    for (const name of OWN) {
      const route: RouteDef = routes.studio[name];
      const path = `/api/v1${route.path.replace(/:[a-zA-Z]+/g, '0199a000-0000-7000-8000-000000000000')}`;
      const { status } = await client.request(route.method, path);
      expect([route.id, status]).toEqual([route.id, 401]);
    }
  });
});
