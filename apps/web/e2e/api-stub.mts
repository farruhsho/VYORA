/**
 * A tiny stand-in for the API, for the browser tests only: `node e2e/api-stub.mts`. It exists so that cookies, the
 * session refresh, the guards, the proxy and every viewer screen are tested in a real browser without a database. The
 * types, the input checks and the checks of the answers come from the contract, so a changed contract breaks this file.
 *
 * Accounts: `viewer@example.test` and `staff@example.test` (asks for the code 000000). Any password but `wrong`.
 * It is the media server too: photoreal test stills and short HLS episodes from `npm run kit:media`.
 */
import type {
  AdminAuditRecord,
  Me,
  PermissionName,
  ProjectSummary,
  SessionList,
  SessionSummary,
  SignInResult,
} from '@platform/contracts';
import { COOKIES, HEADERS } from '@platform/contracts/dist/common.js';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer, type IncomingMessage } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ago, id, inLocale, STUB_PORT, TITLES } from './stub-catalog.mts';
import { answerRoute, Refusal, type Caller, type Reply } from './stub-router.mts';
import { acceptsToken, personOf } from './stub-viewer.mts';

type Account = 'viewer' | 'staff';
const PERMISSIONS: Record<Account, PermissionName[]> = {
  viewer: [],
  staff: ['audit.read', 'studio.project.read'],
};

const me = (account: Account): Me => ({
  id: id(account === 'staff' ? 2 : 1),
  email: `${account}@example.test`,
  emailVerified: true,
  status: 'ACTIVE',
  displayName: account === 'staff' ? 'Test Staff' : 'Test Viewer',
  avatarPresetKey: null,
  countryCode: 'KG',
  ageBand: 'ADULT',
  uiLocale: 'en-US',
  createdAt: ago(90_000),
  roles: account === 'staff' ? ['AUDITOR'] : [],
  permissions: PERMISSIONS[account],
  mfa: {
    enabled: account === 'staff',
    required: account === 'staff',
    verifiedThisSession: account === 'staff',
  },
  staffSession: null,
  premium: { isActive: false, state: null, accessUntil: null },
  flags: {},
  pendingDocuments: [],
  suspension: null,
  deletionScheduledFor: null,
});

const ACTIONS = ['series.publish', 'wallet.adjust', 'role.assign', 'settings.update'];
const audit: AdminAuditRecord[] = Array.from({ length: 12 }, (_, n) => ({
  id: id(300 + n),
  seq: 900 - n,
  occurredAt: ago(n * 17),
  actor: { type: 'USER', id: id(2), displayName: 'Test Staff', roles: ['AUDITOR'] },
  action: ACTIONS[n % ACTIONS.length]!,
  entityType: 'series',
  entityId: id(100 + n),
  reasonCode: null,
  reasonText: 'Written by the browser test',
  approvalId: null,
  requestId: `req-${n}`,
  ipHash: null,
  result: n % 5 === 1 ? 'DENIED' : 'SUCCESS',
  flagged: n === 3,
}));

const projects: ProjectSummary[] = TITLES.slice(0, 3).map(({ name }, n) => ({
  id: id(400 + n),
  contentType: 'SERIES',
  title: inLocale(name, 'en-US'),
  logline: null,
  seriesId: null,
  status: 'ACTIVE',
  column: 'DEVELOPMENT',
  owner: { id: id(2), displayName: 'Test Staff' },
  posterUrl: null,
  publishedEpisodeCount: n,
  targetEpisodeCount: 40,
  currentEpisodeNumber: n + 1,
  nextGate: null,
  blockerCount: n,
  budget: null,
  updatedAt: ago(n * 500),
}));

const devices: SessionSummary[] = ['Chrome on Windows', 'Pixel 9'].map((deviceName, n) => ({
  id: id(500 + n),
  platform: n === 0 ? 'WEB' : 'ANDROID',
  deviceName,
  countryCode: 'KG',
  createdAt: ago(9000),
  lastSeenAt: ago(n * 300),
  isCurrent: n === 0,
}));

const failure = (status: number, code: string): Reply => ({
  status,
  body: { error: { code, message: code } },
});
const cookie = (name: string, value: string, seconds: number, readable = false) =>
  `${name}=${value}; Path=/; SameSite=Lax; Max-Age=${seconds}${readable ? '' : '; HttpOnly'}`;

/** Who the progress and the saved titles belong to. A guest who signs in keeps them, as in the real API (BR-702). */
const PERSON = 'stub_person';

/** A refresh token works once, as in the real API (AUTH-004). */
let rotation = 0;
const usable = new Set<string>();
function sessionCookies(account: Account): string[] {
  const refresh = `${account}.${++rotation}`;
  usable.add(refresh);
  return [
    cookie(COOKIES.accessToken, account, 900),
    cookie(COOKIES.refreshToken, refresh, 86_400),
    cookie(COOKIES.csrfToken, `csrf${rotation}`, 86_400, true),
  ];
}
function signedIn(account: Account): Reply {
  const body: SignInResult = {
    status: 'AUTHENTICATED',
    session: { userId: me(account).id, sessionId: id(500), accessTokenExpiresAt: ago(-15), tokens: null },
  };
  return { body, cookies: sessionCookies(account) };
}
const page = (items: unknown[]): Reply => ({ body: { items, nextCursor: null } });

async function read(request: IncomingMessage): Promise<Record<string, unknown>> {
  let text = '';
  for await (const chunk of request) text += String(chunk);
  return text ? (JSON.parse(text) as Record<string, unknown>) : {};
}

async function answer(request: IncomingMessage): Promise<Reply> {
  const url = new URL(request.url ?? '/', 'http://stub');
  const route = `${request.method} ${url.pathname.replace('/api/v1', '')}`;
  const jar = Object.fromEntries((request.headers.cookie ?? '').split('; ').map((part) => part.split('=')));
  const body = await read(request);
  const account = jar[COOKIES.accessToken] as Account | undefined;
  const person = jar[PERSON] ?? randomUUID();
  const caller: Caller = { account, isGuest: jar[COOKIES.guestToken] !== undefined, key: person };

  if (route === 'POST /guest-sessions') {
    return {
      status: 201,
      body: { id: id(9), token: null },
      cookies: [cookie(COOKIES.guestToken, 'guest', 900), cookie(PERSON, person, 86_400)],
    };
  }
  if (route === 'POST /auth/login') {
    if (body.password === 'wrong') return failure(401, 'INVALID_CREDENTIALS');
    if (body.email !== 'staff@example.test') return signedIn('viewer');
    const step: SignInResult = {
      status: 'MFA_REQUIRED',
      ticket: 'ticket-of-the-browser-test',
      expiresAt: ago(-5),
    };
    return { body: step };
  }
  if (route === 'POST /auth/mfa/challenge') {
    return (body.factor as { code?: string }).code === '000000'
      ? signedIn('staff')
      : failure(401, 'MFA_CODE_INVALID');
  }
  if (route === 'POST /auth/refresh') {
    const token = jar[COOKIES.refreshToken] ?? '';
    const csrf = request.headers[HEADERS.csrfToken.toLowerCase()];
    if (!csrf || csrf !== jar[COOKIES.csrfToken]) return failure(403, 'CSRF_FAILED');
    return usable.delete(token)
      ? signedIn(token.split('.')[0] as Account)
      : failure(401, 'REFRESH_TOKEN_INVALID');
  }
  // For the tests only: what this person sent as statistics.
  if (route === 'GET /stub/events') return { body: personOf(caller).events };
  const answered = await answerRoute(request, url, body, caller);
  if (answered) return answered;

  if (!account) return failure(401, 'TOKEN_EXPIRED');
  if (route === 'GET /me') return { body: me(account) };
  if (route === 'GET /me/sessions') return { body: { items: devices, limit: 5 } satisfies SessionList };
  if (route === 'POST /auth/logout') {
    const gone = [...Object.values(COOKIES), PERSON].map((name) => cookie(name, '', 0));
    return { status: 204, cookies: gone };
  }
  if (account !== 'staff') return failure(403, 'PERMISSION_DENIED');
  if (route === 'GET /studio/projects') return page(projects);
  if (route === 'GET /admin/audit-logs') {
    const result = url.searchParams.get('result');
    const action = url.searchParams.get('action');
    return page(
      audit.filter((row) => (!result || row.result === result) && (!action || row.action.includes(action))),
    );
  }
  return failure(404, 'NOT_FOUND');
}

const MEDIA_ROOT = fileURLToPath(new URL('../.kit-media/', import.meta.url));
const MEDIA_TYPES: Record<string, string> = {
  '.m3u8': 'application/vnd.apple.mpegurl',
  '.ts': 'video/mp2t',
  '.vtt': 'text/vtt; charset=utf-8',
  '.webp': 'image/webp',
};
/** `/stills/…` is public. HLS lives under `/media/v1/{token}/…`, and a token that is over is refused. */
async function media(pathname: string): Promise<{ status: number; type?: string; body?: Buffer }> {
  let parts = pathname.split('/').filter(Boolean);
  if (parts[0] === 'media') {
    if (!acceptsToken(parts[2] ?? '')) return { status: 403 };
    parts = parts.slice(3);
  }
  const file = path.join(MEDIA_ROOT, ...parts);
  const type = MEDIA_TYPES[path.extname(file)];
  if (!type || !file.startsWith(MEDIA_ROOT)) return { status: 404 };
  try {
    return { status: 200, type, body: await readFile(file) };
  } catch {
    return { status: 404 };
  }
}

createServer((request, response) => {
  const { pathname } = new URL(request.url ?? '/', 'http://stub');
  if (!pathname.startsWith('/api/')) {
    void media(pathname).then(({ status, type, body }) => {
      response.writeHead(status, {
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'no-store',
        ...(type && { 'Content-Type': type }),
      });
      response.end(body);
    });
    return;
  }
  void answer(request)
    .catch((error: unknown): Reply => {
      if (error instanceof Refusal) return failure(error.status, error.code);
      console.error(error);
      return failure(500, 'INTERNAL_ERROR');
    })
    .then(({ status = 200, body, cookies = [] }) => {
      response.writeHead(status, { 'Content-Type': 'application/json', 'Set-Cookie': cookies });
      response.end(body === undefined ? undefined : JSON.stringify(body));
    });
}).listen(STUB_PORT, '127.0.0.1', () => console.log(`API stub on http://127.0.0.1:${STUB_PORT}`));
