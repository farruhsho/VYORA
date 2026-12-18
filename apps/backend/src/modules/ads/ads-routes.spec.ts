import { routes, type RouteDef } from '@platform/contracts';
import { randomUUID } from 'node:crypto';
import { TestApp } from '../../../test/harness';
import { RouteRegistry } from '../../kernel/http/route.registry';
import { AdsModule } from './ads.module';

/** The 15 routes of W2-2, bound once under the path of the contract, as the start of the application will check. */
const OWN: readonly RouteDef[] = [
  routes.wallet.getAdConfig,
  routes.wallet.getAdEligibility,
  routes.wallet.createAdSession,
  routes.wallet.getAdSession,
  routes.wallet.reportAdSession,
  routes.admin.listRewardPolicies,
  routes.admin.setRewardPolicy,
  routes.admin.retireRewardPolicy,
  routes.admin.getAdConfig,
  routes.admin.updateAdProvider,
  routes.admin.createAdPlacement,
  routes.admin.updateAdPlacement,
  routes.admin.updateAdRules,
  routes.finance.listRewardedUnlocks,
  routes.finance.reverseRewardedUnlock,
];

let app: TestApp;

beforeAll(async () => {
  app = await TestApp.start({ imports: [AdsModule] });
});
afterAll(() => app.close());

describe('the routes of rewarded ads', () => {
  it('are bound once each', () => {
    const bound = app
      .get(RouteRegistry)
      .list()
      .map(({ route }) => route.id);
    expect(OWN.map(({ id }) => bound.filter((other) => other === id).length)).toEqual(OWN.map(() => 1));
  });

  it('answer under their path, and every closed one asks for a sign-in', async () => {
    const client = app.client();
    for (const route of OWN) {
      const { status, body } = await client.request(route.method, `/api/v1${route.path.replace(/:\w+/g, randomUUID())}`);
      const error = (body as { error?: { details?: { resource?: string } } } | null)?.error;
      expect([route.id, status === 404 && error?.details?.resource === 'route']).toEqual([route.id, false]);
      if (route.auth !== 'guest' && route.auth !== 'public') expect([route.id, status]).toEqual([route.id, 401]);
    }
  });
});
