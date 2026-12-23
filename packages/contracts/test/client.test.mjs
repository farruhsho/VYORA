import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { after, before, beforeEach, test } from 'node:test';
import contracts from '../dist/index.js';

const {
  ApiError,
  buildUrl,
  createClient,
  defineRoutes,
  idParams,
  newIdempotencyKey,
  NoContentSchema,
  routes,
} = contracts;

const ID = '018f4e9c-7a10-7c3e-9d2a-3f5b6c7d8e9f';
const demo = defineRoutes('demo', {
  spend: {
    method: 'POST',
    path: '/demo/:demoId/spend',
    auth: 'user',
    description: 'Spend',
    params: idParams('demoId'),
    response: NoContentSchema,
    status: 204,
    idempotent: true,
  },
  stream: {
    method: 'GET',
    path: '/demo/:demoId/stream',
    auth: 'user',
    description: 'Stream',
    params: idParams('demoId'),
    response: NoContentSchema,
    format: 'sse',
  },
});

let server;
let baseUrl;
let calls;
let handler;
before(async () => {
  server = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    const call = { method: req.method, url: req.url, headers: req.headers, body };
    calls.push(call);
    const answer = (await handler(call)) ?? {};
    res.writeHead(answer.status ?? 200, { 'Content-Type': 'application/json', ...answer.headers });
    res.end(answer.raw ?? (answer.body === undefined ? '' : JSON.stringify(answer.body)));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});
beforeEach(() => {
  calls = [];
  handler = () => ({ status: 204 });
});
after(() => {
  server.closeAllConnections();
  server.close();
});

const client = (options = {}) => createClient({ ...routes, demo }, { baseUrl, ...options });
const credentials = { email: 'a@example.com', password: 'correct horse' };
const failure = (code, status, extra = {}) => ({
  status,
  body: { error: { code, message: 'Message', requestId: 'req-1', ...extra } },
});

test('sends the JSON body and returns the typed answer', async () => {
  const answer = {
    status: 'MFA_REQUIRED',
    ticket: 'ticket-ticket-ticket-1',
    expiresAt: '2026-12-16T10:00:00.000Z',
  };
  handler = () => ({ body: answer });
  const result = await client({ validateResponses: true }).auth.login({ body: credentials });
  assert.deepEqual(result, answer);
  assert.equal(calls[0].method, 'POST');
  assert.equal(calls[0].url, '/api/v1/auth/login');
  assert.equal(calls[0].headers['content-type'], 'application/json');
  assert.deepEqual(JSON.parse(calls[0].body), credentials);
});

test('fills path parameters, the idempotency key, the CSRF token and custom headers', async () => {
  const key = newIdempotencyKey();
  const api = client({
    csrfToken: () => 'csrf-1',
    accessToken: async () => 'token-1',
    headers: () => ({ 'X-Client-Platform': 'WEB', 'X-App-Version': undefined }),
  });
  assert.equal(await api.demo.spend({ params: { demoId: ID }, idempotencyKey: key }), undefined);
  const { url, headers, body } = calls[0];
  assert.equal(url, `/api/v1/demo/${ID}/spend`);
  assert.equal(headers['idempotency-key'], key);
  assert.equal(headers['x-csrf-token'], 'csrf-1');
  assert.equal(headers.authorization, 'Bearer token-1');
  assert.equal(headers['x-client-platform'], 'WEB');
  assert.equal('x-app-version' in headers, false);
  assert.equal(body, '');
});

test('makes an idempotency key on a plain http address, where browsers have no crypto.randomUUID', () => {
  Object.defineProperty(globalThis.crypto, 'randomUUID', {
    value: undefined,
    configurable: true,
    writable: true,
  });
  try {
    const keys = new Set(Array.from({ length: 50 }, newIdempotencyKey));
    assert.equal(keys.size, 50);
    for (const key of keys)
      assert.match(key, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  } finally {
    delete globalThis.crypto.randomUUID;
  }
});

test('sends {} when an all-optional body is left out', async () => {
  handler = () => ({ body: {} });
  await client().auth.refresh();
  assert.equal(calls[0].body, '{}');
});

test('turns an error envelope into an ApiError with typed details', async () => {
  handler = () => failure('LOGIN_THROTTLED', 429, { details: { retryAfterSeconds: 60 } });
  await assert.rejects(client().auth.login({ body: credentials }), (error) => {
    assert.ok(error instanceof ApiError);
    assert.ok(error.is('LOGIN_THROTTLED'));
    assert.equal(error.details.retryAfterSeconds, 60);
    assert.equal(error.retryAfterSeconds, 60);
    assert.equal(error.status, 429);
    assert.equal(error.requestId, 'req-1');
    assert.equal(error.routeId, 'auth.login');
    return true;
  });
});

test('keeps unknown codes and falls back to the status for answers without an envelope', async () => {
  handler = () => failure('CODE_FROM_THE_FUTURE', 409);
  await assert.rejects(client().users.getMe(), { code: 'CODE_FROM_THE_FUTURE', status: 409 });
  handler = () => ({
    status: 503,
    raw: '<html>upstream</html>',
    headers: { 'Retry-After': '7', 'X-Request-Id': 'r9' },
  });
  await assert.rejects(client().users.getMe(), {
    code: 'SERVICE_UNAVAILABLE',
    retryAfterSeconds: 7,
    requestId: 'r9',
  });
});

test('refreshes once for parallel 401 answers and repeats each call', async () => {
  let fresh = false;
  let refreshes = 0;
  handler = () => (fresh ? { body: { id: ID } } : failure('TOKEN_EXPIRED', 401));
  const api = client({
    refreshSession: async () => {
      refreshes += 1;
      await new Promise((resolve) => setTimeout(resolve, 50));
      fresh = true;
      return true;
    },
  });
  const answers = await Promise.all([api.users.getMe(), api.users.getMe(), api.users.getMe()]);
  assert.equal(answers.length, 3);
  assert.equal(refreshes, 1);
  assert.equal(calls.length, 6);
});

test('does not loop when the refreshed session is refused or the refresh itself fails', async () => {
  handler = () => failure('UNAUTHORIZED', 401);
  await assert.rejects(client({ refreshSession: async () => true }).users.getMe(), { code: 'UNAUTHORIZED' });
  assert.equal(calls.length, 2);

  calls = [];
  handler = () => failure('REFRESH_TOKEN_INVALID', 401);
  const refreshSession = async () => {
    await api.auth.refresh();
    return true;
  };
  const api = client({ refreshSession });
  handler = ({ url }) => failure(url.endsWith('/refresh') ? 'UNAUTHORIZED' : 'TOKEN_EXPIRED', 401);
  await assert.rejects(api.users.getMe(), { routeId: 'auth.refresh' });
  assert.equal(calls.length, 2);
});

test('does not refresh after a wrong password', async () => {
  handler = () => failure('INVALID_CREDENTIALS', 401);
  let refreshed = false;
  const api = client({ refreshSession: async () => (refreshed = true) });
  await assert.rejects(api.auth.login({ body: credentials }), { code: 'INVALID_CREDENTIALS' });
  assert.equal(refreshed, false);
});

test('reports network failures, timeouts, cancellation and invalid answers', async () => {
  await assert.rejects(client({ baseUrl: 'http://127.0.0.1:1' }).users.getMe(), {
    code: 'NETWORK_ERROR',
    status: 0,
  });

  handler = () => new Promise((resolve) => setTimeout(() => resolve({ body: {} }), 300));
  await assert.rejects(client({ timeoutMs: 30 }).users.getMe(), { code: 'TIMEOUT' });
  const controller = new AbortController();
  setTimeout(() => controller.abort(), 30);
  await assert.rejects(client().users.getMe(undefined, { signal: controller.signal }), {
    name: 'AbortError',
  });

  handler = () => ({ raw: 'not json' });
  await assert.rejects(client().users.getMe(), { code: 'INVALID_RESPONSE' });
  handler = () => ({ body: { id: 1 } });
  await assert.rejects(client({ validateResponses: true }).users.getMe(), { code: 'INVALID_RESPONSE' });
});

test('builds URLs for streams and encodes values', () => {
  const list = routes.users.listSecurityEvents;
  assert.equal(
    buildUrl(list, { query: { cursor: 'a b&c', limit: 5 } }, 'https://api.example.com/'),
    'https://api.example.com/api/v1/me/security/events?cursor=a%20b%26c&limit=5',
  );
  assert.equal(buildUrl(demo.stream, { params: { demoId: 'a/../b' } }), '/api/v1/demo/a%2F..%2Fb/stream');
  assert.throws(() => buildUrl(demo.stream, { params: {} }), /missing path parameter "demoId"/);
  assert.equal('stream' in client().demo, false);
});
