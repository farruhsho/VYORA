/**
 * Server side of the API client. `publicApi` is for pages everybody may see: it sends no cookies, and the answers can be
 * cached. `sessionApi` forwards the cookies of the visitor: guards and personal data, never cached.
 */
import { createClient, type ApiClient, type RouteRegistry } from '@platform/contracts/dist/client';
import { COOKIES, HEADERS, WEB_SERVER_TOKEN_HEADER } from '@platform/contracts/dist/common';
import { cookies, headers } from 'next/headers';
import { connection } from 'next/server';

/** Origin of the API as this server reaches it. Read at run time, so one build runs in every environment. */
export function apiOrigin(): string {
  return new URL(process.env.API_INTERNAL_URL ?? 'http://localhost:4000').origin;
}

/** Waits for a real request first, so a build never calls the API. */
export async function publicApi<T extends RouteRegistry<T>>(registry: T): Promise<ApiClient<T>> {
  await connection();
  return createClient(registry, {
    baseUrl: apiOrigin(),
    credentials: 'omit',
    headers: () => ({
      [HEADERS.clientPlatform]: 'WEB',
      // All visitors share the address of this server, so the limit per address does not fit it.
      [WEB_SERVER_TOKEN_HEADER]: process.env.WEB_SERVER_TOKEN || undefined,
    }),
    timeoutMs: 8000,
  });
}

/** Options for a public call whose answer may be reused: 60 s is the limit of NFR-PERF-11. */
export const cached = (seconds = 60) => ({ init: { next: { revalidate: seconds } } as RequestInit });

/** No session refresh here: a Server Component cannot write the new cookies. See `SessionRecovery`. */
export async function sessionApi<T extends RouteRegistry<T>>(registry: T): Promise<ApiClient<T>> {
  const [jar, incoming] = await Promise.all([cookies(), headers()]);
  const cookie = [COOKIES.accessToken, COOKIES.guestToken]
    .flatMap((name) => {
      const value = jar.get(name)?.value;
      return value ? [`${name}=${encodeURIComponent(value)}`] : [];
    })
    .join('; ');
  return createClient(registry, {
    baseUrl: apiOrigin(),
    credentials: 'omit',
    headers: () => ({
      [HEADERS.clientPlatform]: 'WEB',
      Cookie: cookie || undefined,
      'X-Forwarded-For': incoming.get('x-forwarded-for') ?? undefined,
      'User-Agent': incoming.get('user-agent') ?? undefined,
    }),
    timeoutMs: 8000,
  });
}
