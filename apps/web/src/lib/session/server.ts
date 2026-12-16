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
  /** The short access cookie ran out but the session can continue: the browser refreshes it. */
  | { status: 'expired' }
  | { status: 'unavailable'; error: unknown };

/** The signed-in person, read once per request. For guards and first paint only: every API route checks again. */
export const readSession = cache(async (): Promise<ServerSession> => {
  const jar = await cookies();
  const canRefresh = jar.has(COOKIES.refreshToken);
  if (!jar.has(COOKIES.accessToken)) return { status: canRefresh ? 'expired' : 'anonymous' };
  const api = await sessionApi({ users: usersRoutes });
  try {
    return { status: 'user', me: await api.users.getMe() };
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      return { status: canRefresh ? 'expired' : 'anonymous' };
    }
    return { status: 'unavailable', error };
  }
});

/** What the browser needs to know before its first call. No personal data. */
export async function sessionHints(): Promise<{ hasSession: boolean; hasGuest: boolean }> {
  const jar = await cookies();
  return {
    hasSession: jar.has(COOKIES.accessToken) || jar.has(COOKIES.refreshToken),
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
