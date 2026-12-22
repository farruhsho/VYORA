/**
 * Sign in with Google and Apple on the web, without a script of the provider: the OpenID Connect authorization request
 * in the same tab, then back to `/api/oauth/callback`, which hands the identity token to `/oauth-callback` in the URL
 * fragment (never to a server log). The API checks signature, issuer, audience, time and nonce (oidc.verifier.ts).
 *
 * Owner setup (docs/STORE_SUBMISSION.md): the redirect URI `https://<site>/api/oauth/callback` is registered for the web
 * client id of Google and for the Services ID of Apple; the first id of GOOGLE_OAUTH_CLIENT_IDS / APPLE_SIGN_IN_CLIENT_IDS
 * (or the vault entries `google-sign-in` / `apple-sign-in`) is the web one. Without ids no button is shown.
 */
import type { OAuthCredential } from '@platform/contracts';

export type OAuthProvider = 'google' | 'apple';

const PENDING_KEY = 'oauth:pending';
/** The person has ten minutes at the provider. */
const PENDING_MS = 10 * 60_000;

interface Pending {
  provider: OAuthProvider;
  state: string;
  nonce: string;
  next: string;
  at: number;
}

export const CALLBACK_PATH = '/api/oauth/callback';

function random(bytes = 32): string {
  const values = crypto.getRandomValues(new Uint8Array(bytes));
  return btoa(String.fromCharCode(...values))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');
}

/** The address of the provider for this attempt. Remembers state and nonce in this tab only. */
export function authorizationUrl(
  provider: OAuthProvider,
  clientId: string,
  next: string,
  origin: string,
  storage: Storage,
  now = Date.now(),
): string {
  const pending: Pending = { provider, state: random(), nonce: random(), next, at: now };
  storage.setItem(PENDING_KEY, JSON.stringify(pending));
  const redirect = `${origin}${CALLBACK_PATH}`;
  if (provider === 'google') {
    const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    url.search = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirect,
      response_type: 'id_token',
      scope: 'openid email profile',
      nonce: pending.nonce,
      state: pending.state,
      prompt: 'select_account',
    }).toString();
    return url.toString();
  }
  const url = new URL('https://appleid.apple.com/auth/authorize');
  url.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirect,
    response_type: 'code id_token',
    // Apple sends the name and email only with form_post, and the name only on the first sign-in.
    response_mode: 'form_post',
    scope: 'name email',
    nonce: pending.nonce,
    state: pending.state,
  }).toString();
  return url.toString();
}

export type CallbackResult =
  | { ok: true; provider: OAuthProvider; credential: OAuthCredential; next: string; name: string | null }
  | { ok: false; reason: 'CANCELLED' | 'EXPIRED' | 'INVALID' };

/** Reads the fragment that `/api/oauth/callback` produced and forgets the attempt, so it cannot be replayed. */
export function readCallback(hash: string, storage: Storage, now = Date.now()): CallbackResult {
  const raw = storage.getItem(PENDING_KEY);
  storage.removeItem(PENDING_KEY);
  const values = new URLSearchParams(hash.replace(/^#/, ''));
  let pending: Pending | null = null;
  try {
    pending = raw ? (JSON.parse(raw) as Pending) : null;
  } catch {
    pending = null;
  }
  const error = values.get('error');
  if (error) return { ok: false, reason: error === 'access_denied' || error === 'user_cancelled_authorize' ? 'CANCELLED' : 'INVALID' };
  if (!pending) return { ok: false, reason: 'EXPIRED' };
  if (now - pending.at > PENDING_MS) return { ok: false, reason: 'EXPIRED' };
  const idToken = values.get('id_token');
  if (!idToken || values.get('state') !== pending.state) return { ok: false, reason: 'INVALID' };
  const code = values.get('code');
  return {
    ok: true,
    provider: pending.provider,
    next: pending.next,
    credential: {
      idToken,
      nonce: pending.nonce,
      ...(pending.provider === 'apple' && code ? { authorizationCode: code } : {}),
    },
    name: appleName(values.get('user')),
  };
}

/** Apple sends `{"name":{"firstName","lastName"},"email"}` once, on the first sign-in. */
function appleName(user: string | null): string | null {
  if (!user) return null;
  try {
    const { name } = JSON.parse(user) as { name?: { firstName?: unknown; lastName?: unknown } };
    const parts = [name?.firstName, name?.lastName].filter((part): part is string => typeof part === 'string');
    return parts.join(' ').trim().slice(0, 50) || null;
  } catch {
    return null;
  }
}
