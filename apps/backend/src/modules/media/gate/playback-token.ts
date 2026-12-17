/**
 * Playback token: a JWT signed with HS256 (ARCHITECTURE section 10.1). This folder imports no framework and no Node
 * module, because the production Worker runs the same files. `playback` decides who gets a token, the gate checks it.
 */
export type PlaybackHeight = 360 | 540 | 720 | 1080;

export interface PlaybackClaims {
  /** `playback_sessions.token_jti` */
  jti: string;
  /** Playback session. */
  sid: string;
  sub: `u:${string}` | `g:${string}`;
  /** Episode. */
  ep: string;
  /** Video asset. */
  va: string;
  /** Highest rendition this token may read. */
  h: PlaybackHeight;
  /** Staff preview: the master playlist also lists finished tracks that are not published (BR-206). */
  pv?: true;
  /** Seconds since 1970. */
  iat: number;
  exp: number;
}

export type TokenProblem = 'MALFORMED' | 'SIGNATURE' | 'EXPIRED';

const HEADER = encode(new TextEncoder().encode('{"alg":"HS256","typ":"JWT"}'));
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const HEIGHTS: readonly number[] = [360, 540, 720, 1080];
/** A token lives 10 minutes at most (PLAY-001). A longer one was not made by us, whatever its signature says. */
const MAX_LIFE_SECONDS = 600;

/** The same claims always give the same token. */
export async function signPlaybackToken(claims: PlaybackClaims, secret: string): Promise<string> {
  const { jti, sid, sub, ep, va, h, pv, iat, exp } = claims;
  const ordered = { jti, sid, sub, ep, va, h, ...(pv ? { pv } : {}), iat, exp };
  const content = `${HEADER}.${encode(new TextEncoder().encode(JSON.stringify(ordered)))}`;
  const signature = await crypto.subtle.sign('HMAC', await keyOf(secret, 'sign'), bytes(content));
  return `${content}.${encode(new Uint8Array(signature))}`;
}

/** `secrets`: the current one, then the previous one while keys are changed. */
export async function readPlaybackToken(
  token: string,
  secrets: readonly string[],
  now: Date,
): Promise<{ claims: PlaybackClaims } | { problem: TokenProblem }> {
  const [header, payload, signature, ...rest] = token.split('.');
  // The header is compared as a whole, so no other algorithm can be asked for.
  if (header !== HEADER || !payload || !signature || rest.length > 0) return { problem: 'MALFORMED' };
  const proof = decode(signature);
  if (!proof) return { problem: 'MALFORMED' };
  let isGenuine = false;
  for (const secret of secrets) {
    const key = await keyOf(secret, 'verify');
    isGenuine ||= await crypto.subtle.verify('HMAC', key, proof, bytes(`${header}.${payload}`));
  }
  if (!isGenuine) return { problem: 'SIGNATURE' };
  const claims = claimsOf(payload);
  if (!claims) return { problem: 'MALFORMED' };
  if (claims.exp * 1000 <= now.getTime()) return { problem: 'EXPIRED' };
  return { claims };
}

function claimsOf(payload: string): PlaybackClaims | null {
  const raw = decode(payload);
  if (!raw) return null;
  let value: Partial<PlaybackClaims> | null;
  try {
    value = JSON.parse(new TextDecoder().decode(raw)) as Partial<PlaybackClaims> | null;
  } catch {
    return null;
  }
  if (!value) return null;
  const { ep, va, h, iat, exp } = value;
  const isValid =
    typeof ep === 'string' &&
    UUID.test(ep) &&
    typeof va === 'string' &&
    UUID.test(va) &&
    typeof h === 'number' &&
    HEIGHTS.includes(h) &&
    typeof iat === 'number' &&
    typeof exp === 'number' &&
    exp > iat &&
    exp - iat <= MAX_LIFE_SECONDS;
  return isValid ? (value as PlaybackClaims) : null;
}

const keyOf = (secret: string, use: 'sign' | 'verify') =>
  crypto.subtle.importKey('raw', bytes(secret), { name: 'HMAC', hash: 'SHA-256' }, false, [use]);

const bytes = (text: string): Uint8Array<ArrayBuffer> => new TextEncoder().encode(text);

export function encode(data: Uint8Array): string {
  let binary = '';
  for (const byte of data) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

/** Null when the text is not base64url. */
export function decode(text: string): Uint8Array<ArrayBuffer> | null {
  if (!/^[A-Za-z0-9_-]+$/.test(text)) return null;
  try {
    const binary = atob(text.replaceAll('-', '+').replaceAll('_', '/'));
    return Uint8Array.from(binary, (char) => char.charCodeAt(0));
  } catch {
    return null;
  }
}
