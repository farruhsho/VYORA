import { ApiError } from '@platform/contracts/dist/client';
import { COOKIES } from '@platform/contracts/dist/common';
import { usersRoutes } from '@platform/contracts/dist/routes/users.routes';
import type { Me } from '@platform/contracts';
import { cookies, headers } from 'next/headers';
import { cache } from 'react';
import { sessionApi } from '@/lib/api/server';

export type ServerSession =
  | { status: 'user'; me: Me }
  | { status: 'anonymous' }
  /** The short access token ran out but the session may still live: the browser refreshes it or says that it is over. */
  | { status: 'expired' }
  | { status: 'unavailable'; error: unknown };

/**
 * The signed-in person, read once per request. For guards and first paint only: every API route checks again.
 *
 * The browser sends the refresh cookie to `/api/v1/auth` only, so a page never sees it. The access cookie is the sign: it
 * lives as long as the session, its token 15 minutes. A refused token therefore means "refresh first", not "signed out".
 */
export const readSession = cache(async (): Promise<ServerSession> => {
  if (!(await cookies()).has(COOKIES.accessToken)) return { status: 'anonymous' };
  const api = await sessionApi({ users: usersRoutes });
  try {
    return { status: 'user', me: await api.users.getMe() };
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) return { status: 'expired' };
    return { status: 'unavailable', error };
  }
});

/** What the browser needs to know before its first call. No personal data. */
export async function sessionHints(): Promise<{ hasSession: boolean; hasGuest: boolean }> {
  const jar = await cookies();
  return {
    hasSession: jar.has(COOKIES.accessToken),
    hasGuest: jar.has(COOKIES.guestToken),
  };
}

/** Path and query of the current document, set by proxy.ts. */
export async function currentPath(): Promise<string> {
  return (await headers()).get('x-app-path') ?? '/';
}

/** Any role with permissions makes a person staff. Role names are data, so they are not compared. */
export const isStaff = (me: Me): boolean => me.permissions.length > 0 || me.mfa.required;

export const needsSecondFactor = (me: Me): boolean =>
  me.mfa.required && !(me.mfa.enabled && me.mfa.verifiedThisSession);
