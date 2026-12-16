/** Compile-time assertions, checked by `tsc -p tsconfig.test.json`. Nothing here runs. */
import {
  ApiError,
  type CallInput,
  clientEvent,
  createClient,
  defineRoutes,
  hasPermission,
  idParams,
  NoContentSchema,
  parseSetting,
  routes,
  type RouteBody,
  type RouteParams,
  type RouteQuery,
  type RouteResponse,
  type Preferences,
  type SignInResult,
  IdSchema,
  pageOf,
  pageQuery,
  parseSort,
  sortBy,
} from '../src';
import { z } from 'zod';

type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
declare function assertType<T extends true>(): T;

const api = createClient(routes, { baseUrl: '' });

// One route, end to end.
type Login = typeof routes.auth.login;
assertType<Equal<Login['id'], 'auth.login'>>();
assertType<Equal<RouteBody<Login>, { email: string; password: string }>>();
assertType<Equal<RouteResponse<Login>, SignInResult>>();
assertType<Equal<RouteParams<Login>, undefined>>();
const signIn: Promise<SignInResult> = api.auth.login({ body: { email: 'a@example.com', password: 'x' } });
void signIn;
// @ts-expect-error the body is required
void api.auth.login();
// @ts-expect-error unknown field
void api.auth.login({ body: { email: 'a@example.com', password: 'x', isAdmin: true } });

// Params and query; a query with defaults is optional for the caller and complete for the controller.
assertType<Equal<RouteParams<typeof routes.users.revokeSession>, { sessionId: string }>>();
assertType<Equal<RouteQuery<typeof routes.users.listSecurityEvents>, { cursor?: string; limit: number }>>();
void api.users.revokeSession({ params: { sessionId: 'id' } });
void api.users.listSecurityEvents();
void api.users.listSecurityEvents({ query: { limit: 5 } });
// @ts-expect-error missing path parameter
void api.users.revokeSession({});
const preferences: Promise<Preferences> = api.users.updatePreferences({ body: { dataSaverEnabled: true } });
void preferences;
const nothing: Promise<void> = api.auth.logout();
void nothing;

// Everything defineRoutes supports.
const demo = defineRoutes('demo', {
  list: {
    method: 'GET',
    path: '/demo',
    auth: { permission: ['content.edit', 'seo.manage'] },
    description: 'List',
    query: pageQuery({ q: z.string().optional(), sort: sortBy(['createdAt', 'title'], '-createdAt') }),
    response: pageOf(z.object({ id: IdSchema })),
  },
  spend: {
    method: 'POST',
    path: '/demo/:demoId/spend',
    auth: 'user',
    description: 'Spend',
    params: idParams('demoId'),
    response: NoContentSchema,
    status: 204,
    idempotent: true,
    rateLimit: 'money',
  },
  progress: {
    method: 'GET',
    path: '/demo/:demoId/progress',
    auth: 'user',
    description: 'Progress',
    params: idParams('demoId'),
    response: z.object({ percent: z.int() }),
    format: 'sse',
  },
});
assertType<Equal<CallInput<typeof demo.spend>['idempotencyKey'], string>>();
const demoApi = createClient({ demo }, { baseUrl: '' });
void demoApi.demo.list({ query: { sort: 'title' } });
// @ts-expect-error an idempotent route needs a key
void demoApi.demo.spend({ params: { demoId: 'id' } });
// @ts-expect-error not a sortable field
void demoApi.demo.list({ query: { sort: 'price' } });
// @ts-expect-error SSE routes are opened with buildUrl
void demoApi.demo.progress;
assertType<Equal<ReturnType<typeof parseSort<'title' | '-createdAt'>>['field'], 'title' | 'createdAt'>>();

const base = { method: 'GET', auth: 'user', description: 'x', response: NoContentSchema } as const;
// @ts-expect-error the path has a parameter but params is missing
defineRoutes('bad', { a: { ...base, path: '/x/:id' } });
// @ts-expect-error params does not match the path
defineRoutes('bad', { a: { ...base, path: '/x/:id', params: idParams('other') } });
// @ts-expect-error the path has no parameters
defineRoutes('bad', { a: { ...base, path: '/x', params: idParams('id') } });
// @ts-expect-error GET has no body
defineRoutes('bad', { a: { ...base, path: '/x', body: z.strictObject({}) } });
// @ts-expect-error unknown permission
defineRoutes('bad', { a: { ...base, path: '/x', auth: { permission: 'content.fly' } } });

// Errors narrow their details.
export function narrow(error: ApiError): number | undefined {
  if (error.is('INSUFFICIENT_COINS')) return error.details.shortfall;
  if (error.is('AD_COOLDOWN')) return error.details.retryAfterSeconds;
  return undefined;
}

// Settings, events, permissions.
assertType<Equal<ReturnType<typeof parseSetting<'rec.weights'>>['cont'], number>>();
clientEvent('id', 'feed_swipe', { direction: 'NEXT', dwellMs: 10 });
// @ts-expect-error server events cannot be built on a client
clientEvent('id', 'episode_unlocked', {});
// @ts-expect-error unknown permission
hasPermission([], 'content.fly');
