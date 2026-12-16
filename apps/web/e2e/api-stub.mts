/**
 * A tiny stand-in for the API, for the browser tests only: `node e2e/api-stub.mts`. It exists so that cookies, the
 * session refresh, the guards and the proxy are tested in a real browser without a database. The types come from the
 * contract, so a changed contract breaks the compilation of this file.
 *
 * Accounts: `viewer@example.test` and `staff@example.test` (asks for the code 000000). Any password but `wrong`.
 */
import type {
  AdminAuditRecord,
  CatalogLanding,
  HomePage,
  Me,
  PermissionName,
  ProjectSummary,
  SeriesCard,
  SessionList,
  SessionSummary,
  SignInResult,
} from '@platform/contracts';
import { COOKIES, HEADERS } from '@platform/contracts/dist/common.js';
import { createServer, type IncomingMessage } from 'node:http';

const PORT = Number(process.env.STUB_PORT ?? 4010);
const NOW = Date.now();
const ago = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();
const id = (n: number) => `00000000-0000-7000-8000-${String(n).padStart(12, '0')}`;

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

const TITLES = [
  'The Last Platform',
  'Letters to Osh',
  'Cold Harbour',
  'The Name on the Will',
  'Ash and Amber',
];
const series = (n: number): SeriesCard => ({
  id: id(100 + n),
  contentType: 'SERIES',
  slug: `stub-${n}`,
  title: TITLES[n]!,
  poster: {
    url: `/dev/media/stills/poster-${n + 1}.webp`,
    width: 720,
    height: 1280,
    dominantColor: '#20242b',
  },
  cover: { url: `/dev/media/stills/cover-${n + 1}.webp`, width: 1080, height: 608, dominantColor: '#20242b' },
  isAiGenerated: true,
  genres: [{ slug: 'mystery', name: 'Mystery' }],
  rating: 'AGE_13',
  completion: 'ONGOING',
  episodeCount: 40 + n,
  accessTier: 'STANDARD',
  badges: n === 0 ? ['NEW'] : [],
  audioLanguages: ['en-US'],
  subtitleLanguages: ['en-US', 'ru'],
});
const all = TITLES.map((_, n) => series(n));
const home: HomePage = {
  heroes: [{ series: all[1]!, tagline: 'Every envelope opens a door.', trailer: null }],
  rails: [
    { id: 'trending', kind: 'TRENDING', title: 'Trending now', subtitle: null, path: null, items: all },
    {
      id: 'new',
      kind: 'NEW_RELEASES',
      title: 'New this week',
      subtitle: null,
      path: null,
      items: [...all].reverse(),
    },
  ],
};

const landing: CatalogLanding = {
  hero: home.heroes[0]!,
  rails: home.rails,
  languages: [
    ['en-US', 'English', 5],
    ['ru', 'Русский', 3],
    ['ar', 'العربية', 1],
  ].map(([code, nativeName, count]) => ({
    code: String(code),
    englishName: String(nativeName),
    nativeName: String(nativeName),
    direction: code === 'ar' ? 'RTL' : 'LTR',
    audioSeriesCount: Number(count) - 1,
    subtitleSeriesCount: Number(count),
    isUiLanguage: true,
  })),
  freeEpisodeCount: 3,
};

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

const projects: ProjectSummary[] = TITLES.slice(0, 3).map((title, n) => ({
  id: id(400 + n),
  contentType: 'SERIES',
  title,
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

interface Reply {
  status?: number;
  body?: unknown;
  cookies?: string[];
}
const failure = (status: number, code: string): Reply => ({
  status,
  body: { error: { code, message: code } },
});
const cookie = (name: string, value: string, seconds: number, readable = false) =>
  `${name}=${value}; Path=/; SameSite=Lax; Max-Age=${seconds}${readable ? '' : '; HttpOnly'}`;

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

  if (route === 'POST /guest-sessions') {
    return {
      status: 201,
      body: { id: id(9), token: null },
      cookies: [cookie(COOKIES.guestToken, 'guest', 900)],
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
  if (route === 'GET /landing') return { body: landing };
  if (route === 'GET /home')
    return jar[COOKIES.guestToken] || account ? { body: home } : failure(401, 'UNAUTHORIZED');

  if (!account) return failure(401, 'TOKEN_EXPIRED');
  if (route === 'GET /me') return { body: me(account) };
  if (route === 'GET /me/sessions') return { body: { items: devices, limit: 5 } satisfies SessionList };
  if (route === 'POST /auth/logout') {
    const gone = Object.values(COOKIES).map((name) => cookie(name, '', 0));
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

createServer((request, response) => {
  void answer(request).then(({ status = 200, body, cookies = [] }) => {
    response.writeHead(status, { 'Content-Type': 'application/json', 'Set-Cookie': cookies });
    response.end(body === undefined ? undefined : JSON.stringify(body));
  });
}).listen(PORT, '127.0.0.1', () => console.log(`API stub on http://127.0.0.1:${PORT}`));
