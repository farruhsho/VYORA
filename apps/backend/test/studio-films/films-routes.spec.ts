import { UNBOUND_ROUTE_IDS, routes, type RouteDef } from '@platform/contracts';
import { RouteRegistry } from '../../src/kernel/http/route.registry';
import { TestApp } from '../harness';

const OWN = ['createRender', 'listRenders', 'getRender', 'cancelRender', 'retryRender'] as const;
/** Planned for later: the web asks `getRender` every two seconds instead. */
const LATER = ['streamRender', 'getRenderLog'] as const;

describe('routes of the studio films', () => {
  let app: TestApp;
  beforeAll(async () => {
    app = await TestApp.start();
  });
  afterAll(() => app.close());

  it('binds each of its routes once, and says which ones are not there yet', () => {
    const bound = app
      .get(RouteRegistry)
      .list()
      .map(({ route }) => route.id);
    expect(new Set(bound).size).toBe(bound.length);
    const own = OWN.map((name) => routes.studio[name].id);
    expect(own.filter((id) => !bound.includes(id))).toEqual([]);
    expect(own.filter((id) => UNBOUND_ROUTE_IDS.has(id))).toEqual([]);
    const later = LATER.map((name) => routes.studio[name].id);
    expect(later.filter((id) => bound.includes(id) || !UNBOUND_ROUTE_IDS.has(id))).toEqual([]);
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
