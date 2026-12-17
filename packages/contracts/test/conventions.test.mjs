/** Checks every route of every domain against the conventions in README.md. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { z } from 'zod';
import c from '../dist/index.js';

const { routeList } = c;
const each = (check) => {
  const problems = routeList.flatMap((route) =>
    [check(route)]
      .flat()
      .filter(Boolean)
      .map((p) => `${route.id}: ${p}`),
  );
  assert.deepEqual(problems, []);
};
const isJson = (route) => (route.format ?? 'json') === 'json';

/** Paths of objects that accept unknown keys, found in the JSON Schema of a request body. */
function looseObjects(node, path = 'body') {
  if (Array.isArray(node)) return node.flatMap((child, i) => looseObjects(child, `${path}[${i}]`));
  if (node === null || typeof node !== 'object') return [];
  // `type` tells an object schema from the map of its fields, which may itself hold a field called "properties".
  const own = node.type === 'object' && node.properties && node.additionalProperties !== false ? [path] : [];
  return [...own, ...Object.entries(node).flatMap(([key, child]) => looseObjects(child, `${path}.${key}`))];
}

test('ids and method + path are unique', () => {
  const seen = new Map();
  each((route) => {
    const key = `${route.method} ${route.path.replace(/:\w+/g, ':')}`;
    const other = seen.get(key);
    seen.set(key, route.id);
    return other && `same method and path as ${other}`;
  });
});

test('no static path can be caught by a :param path, so handler order never matters', () => {
  const overlaps = (a, b) => {
    const [x, y] = [a.path.split('/'), b.path.split('/')];
    return (
      x.length === y.length && x.every((s, i) => s === y[i] || s.startsWith(':') || y[i].startsWith(':'))
    );
  };
  each((a) =>
    routeList
      .filter((b) => b.id > a.id && b.method === a.method && overlaps(a, b))
      .map((b) => `overlaps ${b.id}`),
  );
});

test('paths are lower-case kebab without a trailing slash', () => {
  each((r) => !/^(\/([a-z0-9]+(-[a-z0-9]+)*|:[a-z][A-Za-z0-9]*))+$/.test(r.path) && `bad path ${r.path}`);
});

test('GET has no side effects; bodies refuse unknown fields', () => {
  each((route) => [
    route.method === 'GET' && (route.body || route.idempotent) && 'GET with body or idempotency key',
    ...(route.body ? looseObjects(z.toJSONSchema(route.body, { io: 'input' })) : []).map(
      (path) => `use z.strictObject at ${path}`,
    ),
  ]);
});

test('status, response and format agree, and every schema has a JSON Schema', () => {
  each((route) => {
    const isVoid = route.response._zod.def.type === 'void';
    if (!isVoid) z.toJSONSchema(route.response);
    if (route.query) z.toJSONSchema(route.query, { io: 'input' });
    return [
      isJson(route) && isVoid !== (route.status === 204) && 'use status 204 with NoContentSchema',
      (route.format === 'redirect') !== (route.status === 302) && 'use status 302 with format redirect',
    ];
  });
});

test('money routes are idempotent and staff writes are audited', () => {
  const staffDomains = /^(admin|moderation|finance|security)\./;
  each((route) => [
    route.method !== 'GET' &&
      route.rateLimit === 'money' &&
      !route.idempotent &&
      'money write without idempotency key',
    route.method !== 'GET' &&
      typeof route.auth === 'object' &&
      staffDomains.test(route.id) &&
      !route.audited &&
      'staff write without audit',
  ]);
});

test('the permission matrix is complete and safe', () => {
  // Every staff row of PRD 2.2 and NAVIGATION 8.6 needs at least one key.
  const rows = new Set(Object.values(c.PERMISSIONS).map((p) => p.row));
  for (let row = 13; row <= 51; row += 1) {
    assert.ok(rows.has(row), `no permission for matrix row ${row}`);
  }
  for (const key of c.PERMISSION_KEYS) {
    const spec = c.permissionSpec(key);
    assert.ok(key.length <= 96 && spec.domain.length <= 32, key);
    const holders = c.ROLE_KEYS.filter((role) => c.DEFAULT_ROLE_PERMISSIONS[role].includes(key));
    assert.ok(holders.includes('owner'), key);
    if (spec.ownerOnly) assert.deepEqual(holders, ['owner'], key);
  }
  for (const role of c.ROLE_KEYS) {
    const keys = c.DEFAULT_ROLE_PERMISSIONS[role];
    assert.equal(new Set(keys).size, keys.length, role);
    for (const key of keys) assert.ok(c.PermissionKeySchema.safeParse(key).success, `${role}: ${key}`);
  }
});

test('brief 6: money settings belong to the owner, with re-authentication and an audit record', () => {
  const owner = [
    'economy.config.edit',
    'economy.price.edit',
    'economy.reward_limit.edit',
    'platform.payment_provider.manage',
    'platform.ads.edit',
    'finance.report.read',
    'finance.report.export',
    'finance.approval.decide',
  ];
  for (const key of owner) {
    const spec = c.permissionSpec(key);
    assert.ok(spec.ownerOnly && spec.sensitive, key);
  }
  each((route) => {
    if (typeof route.auth !== 'object') return [];
    const names = [route.auth.permission].flat();
    if (!names.every((name) => owner.includes(name))) return [];
    // Full reports: a longer re-authentication window, and every look is recorded. Configuration may be read without.
    const needsReauth = route.method !== 'GET' || names.includes('finance.report.read');
    return [
      needsReauth && !route.reauth && 'owner action without re-authentication',
      needsReauth && !route.audited && 'owner action without audit record',
    ];
  });
});

test('a route behind an owner-only permission needs a fresh sign-in, also when another permission opens it too', () => {
  // They only stop something or change nothing.
  const harmless = [
    'localization.revokeAutoPublishPolicy',
    'admin.cancelApproval',
    'admin.deleteReportSchedule',
    'admin.removeTester',
    'admin.testIntegration',
  ];
  each((route) => {
    if (typeof route.auth !== 'object' || route.method === 'GET') return [];
    if (harmless.includes(route.id) || route.id === 'admin.createExportDownload') return [];
    const ownerOnly = [route.auth.permission].flat().filter((name) => c.permissionSpec(name).ownerOnly);
    return ownerOnly.length > 0 && route.reauth !== true && `re-authenticate for ${ownerOnly.join(', ')}`;
  });
});

test('a report leaves the platform only after a re-authentication', () => {
  const { createExport, createExportDownload, createReportSchedule, updateReportSchedule } = c.routes.admin;
  assert.equal(createExportDownload.reauth, 'report');
  for (const route of [createExport, createReportSchedule, updateReportSchedule])
    assert.equal(route.reauth, true);
});

test('BR-853: every action has a fixed permission to decide it, which only the owner holds by default', () => {
  assert.deepEqual(Object.keys(c.APPROVAL_PERMISSIONS).sort(), [...c.ApprovalActionSchema.options].sort());
  for (const [action, permission] of Object.entries(c.APPROVAL_PERMISSIONS)) {
    assert.ok(c.permissionSpec(permission).fourEyes, action);
    const deciders = c.ROLE_KEYS.filter((role) => c.DEFAULT_ROLE_PERMISSIONS[role].includes(permission));
    assert.deepEqual(deciders, ['owner'], action);
  }
});

test('routes that are not built yet are listed once and exist', () => {
  const known = new Set(routeList.map((route) => route.id));
  const listed = Object.values(c.UNBOUND_ROUTES).flat();
  assert.deepEqual(
    listed.filter((id) => !known.has(id)),
    [],
  );
  assert.equal(new Set(listed).size, listed.length);
});

test('permission scope: own, any, denied', () => {
  const { creator, content_manager: manager, moderator } = c.DEFAULT_ROLE_PERMISSIONS;
  assert.equal(c.permissionScope(creator, 'content.edit'), 'own');
  assert.equal(c.permissionScope(manager, 'content.edit'), 'any');
  assert.equal(c.permissionScope(moderator, 'content.edit'), null);
  assert.equal(c.hasPermission(moderator, ['content.edit', 'content.unpublish']), true);
  assert.equal(c.hasPermission([], 'content.edit'), false);
});

test('settings: every default is inside its bounds, and bad values are refused', () => {
  for (const key of c.SETTING_KEYS) {
    const spec = c.settingSpec(key);
    assert.deepEqual(c.parseSetting(key, spec.default), spec.default, key);
  }
  const all = c.PlatformSettingsSchema.parse({ 'access.free_episode_count_default': 20 });
  assert.equal(all['access.free_episode_count_default'], 20);
  assert.equal(all['ai.budget.platform_monthly_usd'], 0);
  assert.throws(() => c.parseSetting('access.episode_price_default_coins', 0));
  assert.throws(() => c.parseSetting('loc.auto_publish', true));
  assert.throws(() => c.parseSetting('rec.weights', { ...c.SETTINGS['rec.weights'].default, cont: 0.9 }));
  assert.equal(c.settingPermission('economy.coin_packs'), 'economy.price.edit');
  assert.equal(c.settingPermission('rewards.unlock.reset_time_zone'), 'economy.reward_limit.edit');
});

test('client events: bad entries are reported one by one, server events are refused', () => {
  const id = '018f4e9c-7a10-7c3e-9d2a-3f5b6c7d8e9f';
  const good = c.clientEvent(id, 'feed_swipe', { direction: 'NEXT', dwellMs: 900 });
  const batch = c.ClientEventBatchSchema.parse({ appSessionId: id, locale: 'uz-Latn', events: [good] });
  assert.deepEqual(c.parseClientEvent(batch.events[0]), { ok: true, event: good });
  const reason = (change) => c.parseClientEvent({ ...good, ...change }).reason;
  assert.equal(reason({ name: 'episode_unlocked' }), 'SERVER_ONLY');
  assert.equal(reason({ name: 'toString' }), 'UNKNOWN_EVENT');
  assert.equal(reason({ properties: { ...good.properties, email: 'a@example.com' } }), 'INVALID_PROPERTIES');
});

test('shared schemas: query parsing, redirects and time zones', () => {
  const query = c.pageQuery({ free: c.queryBoolean().optional(), genre: c.queryList(z.string()).optional() });
  assert.deepEqual(query.parse({ free: 'false', genre: 'drama,romance', limit: '5' }), {
    free: false,
    genre: ['drama', 'romance'],
    limit: 5,
  });
  assert.deepEqual(query.parse({}), { limit: 20 });
  assert.equal(query.safeParse({ limit: '101' }).success, false);
  for (const bad of ['//evil.example', '/\\evil.example', 'https://evil.example', '/a b']) {
    assert.equal(c.InternalPathSchema.safeParse(bad).success, false, bad);
  }
  assert.equal(c.InternalPathSchema.safeParse('/series/x-ab12cd/ep/12?t=1').success, true);
  assert.equal(c.TimeZoneSchema.safeParse('Asia/Tashkent').success, true);
  assert.equal(c.TimeZoneSchema.safeParse('UTC').success, true);
  for (const bad of ['Mars/Base', 'EST', 'CET', 'GMT+3', 'Asia/']) {
    assert.equal(c.TimeZoneSchema.safeParse(bad).success, false, bad);
  }
  for (const { code } of c.LAUNCH_LOCALES) assert.ok(c.LanguageCodeSchema.safeParse(code).success, code);
  assert.deepEqual(c.parseSort('-createdAt'), { field: 'createdAt', direction: 'desc' });
});

test('errors: statuses are valid and framework statuses map to a code of the same status', () => {
  for (const [code, spec] of Object.entries(c.ERRORS)) {
    assert.match(code, /^[A-Z][A-Z_]*$/);
    assert.ok(spec.status >= 400 && spec.status < 600, code);
  }
  for (const status of [400, 401, 403, 404, 409, 410, 413, 415, 422, 429, 500, 503]) {
    assert.equal(c.ERRORS[c.errorCodeForStatus(status)].status, status);
  }
});
