/**
 * Browser client of our API. Everything goes to `/api` on our own origin (app/api/[...path]/route.ts), so the session
 * cookies are first-party and no token is ever visible to a script.
 *
 *   import { walletRoutes } from '@platform/contracts/dist/routes/wallet.routes';
 *   const api = apiFor({ wallet: walletRoutes });
 *   await api.wallet.getWallet();
 *
 * Import the route file of one domain. The package root pulls all 800 routes into the bundle; ESLint refuses it.
 */
import {
  ApiError,
  createClient,
  type ApiClient,
  type ClientOptions,
  type RouteRegistry,
} from '@platform/contracts/dist/client';
import { COOKIES, HEADERS } from '@platform/contracts/dist/common';
import { authRoutes } from '@platform/contracts/dist/routes/auth.routes';
import { announceSessionEnd } from '@/lib/session/events';
import { newId } from '@/lib/utils/id';
import { readStorage, writeStorage } from '@/lib/utils/storage';

export function readCookie(name: string): string | undefined {
  if (typeof document === 'undefined') return undefined;
  const entry = document.cookie.split('; ').find((part) => part.startsWith(`${name}=`));
  return entry ? decodeURIComponent(entry.slice(name.length + 1)) : undefined;
}

const INSTALL_ID = 'app_install_id';
let unstoredInstallId: string | undefined;

/**
 * Random id of this browser, like the install id of the apps (BR-540): the API tells devices and stream places apart by
 * it and keeps only its hash. Without storage it lasts as long as the page.
 */
export function installId(): string {
  const stored = readStorage(INSTALL_ID);
  if (stored) return stored;
  unstoredInstallId ??= newId();
  writeStorage(INSTALL_ID, unstoredInstallId);
  return unstoredInstallId;
}

const options: ClientOptions = {
  baseUrl: '',
  credentials: 'same-origin',
  headers: () => ({
    [HEADERS.clientPlatform]: 'WEB',
    [HEADERS.installId]: installId(),
    'Accept-Language': document.documentElement.lang || undefined,
  }),
  csrfToken: () => readCookie(COOKIES.csrfToken),
  validateResponses: process.env.NODE_ENV === 'development',
};

/** The refresh call itself, without a retry. */
const authApi = createClient({ auth: authRoutes }, options);

let running: Promise<boolean> | undefined;
const LOCK = 'app-session-refresh';
const REFRESHED_AT = 'app_session_refreshed_at';

/**
 * Rotates the session once for all clients of this tab, and one tab at a time. A refresh token works once, and using it
 * twice ends the session (AUTH-004), so a second tab waits and then uses the cookies the first one received.
 *
 * `false` = the session is over. A refresh that could not be answered (no network, 429, 5xx) throws that error instead:
 * it says nothing about the session, and the caller tries again later.
 */
export function refreshSession(): Promise<boolean> {
  running ??= rotate().finally(() => {
    running = undefined;
  });
  return running;
}

async function rotate(): Promise<boolean> {
  const startedAt = Date.now();
  const attempt = async (): Promise<boolean> => {
    if (Number(readStorage(REFRESHED_AT) ?? 0) >= startedAt) return true;
    try {
      await authApi.auth.refresh({ body: {} });
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 401) throw error;
      announceSessionEnd(error);
      return false;
    }
    writeStorage(REFRESHED_AT, String(Date.now()));
    return true;
  };
  return navigator.locks ? navigator.locks.request(LOCK, attempt) : attempt();
}

/** Typed client for the domains you pass. Create it once at module level. */
export function apiFor<T extends RouteRegistry<T>>(registry: T): ApiClient<T> {
  return createClient(registry, { ...options, refreshSession });
}
