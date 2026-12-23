import { COOKIES } from '@platform/contracts/dist/common';
import { NextResponse, type NextRequest } from 'next/server';
import {
  DEFAULT_LOCALE,
  LOCALE_COOKIE,
  localeFromSegment,
  localizePath,
  matchAcceptLanguage,
  splitLocale,
} from '@/i18n/locales';
import { isAccountPath, isStaffPath } from '@/config/areas';
import { contentSecurityPolicy, createNonce } from '@/lib/security/csp';
import { openerPolicy } from '@/lib/security/headers';
import { mediaOrigins, paymentOrigins } from '@/lib/security/origins';

const isDev = process.env.NODE_ENV === 'development';

/**
 * Runs before every document. Three jobs, none of them authorization (the API decides, ARCHITECTURE 23):
 * 1. `/x` -> `/{locale}/x` (NAVIGATION 5.1). A URL that already names a language is never redirected to another one.
 * 2. Visitors without any session cookie go to the sign-in page when they open a private area.
 * 3. A fresh nonce, the Content-Security-Policy and the Cross-Origin-Opener-Policy. Next.js reads the nonce from the
 *    request header.
 */
export function proxy(request: NextRequest): NextResponse {
  const { pathname, search } = request.nextUrl;
  const { locale, path } = splitLocale(pathname);
  const staff = isStaffPath(pathname);

  const preferred =
    locale ??
    localeFromSegment(request.cookies.get(LOCALE_COOKIE)?.value) ??
    matchAcceptLanguage(request.headers.get('accept-language')) ??
    DEFAULT_LOCALE;

  const hasSession = request.cookies.has(COOKIES.accessToken) || request.cookies.has(COOKIES.refreshToken);
  if (!hasSession && (staff || isAccountPath(path))) {
    const target = new URL(localizePath('/login', preferred), request.url);
    target.searchParams.set('next', `${pathname}${search}`);
    return NextResponse.redirect(target, 307);
  }

  if (!locale && !staff) {
    const response = NextResponse.redirect(
      new URL(`${localizePath(pathname, preferred)}${search}`, request.url),
      307,
    );
    response.headers.set('Vary', 'Accept-Language, Cookie');
    return response;
  }

  const isHttps = (request.headers.get('x-forwarded-proto') ?? request.nextUrl.protocol).startsWith('https');
  const nonce = createNonce();
  const csp = contentSecurityPolicy({
    nonce,
    isDev,
    mediaOrigins: mediaOrigins(),
    paymentOrigins: paymentOrigins(),
    isHttps,
  });
  const headers = new Headers(request.headers);
  headers.set('x-nonce', nonce);
  headers.set('content-security-policy', csp);
  headers.set('x-app-path', `${pathname}${search}`);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set('Content-Security-Policy', csp);
  const opener = openerPolicy({ isHttps, host: request.headers.get('host') ?? request.nextUrl.host });
  if (opener) response.headers.set('Cross-Origin-Opener-Policy', opener);
  return response;
}

export const config = {
  // Documents only. /api keeps its body untouched (a proxy buffers it), and a path with an extension is a file.
  // /s/ chooses the language itself, so a short link of a clip needs only one redirect.
  // /.well-known/ holds files of the stores without an extension (apple-app-site-association).
  matcher: ['/((?!api(?:/|$)|go/|s/|_next/|dev/media/|\\.well-known/|.*\\.[a-zA-Z0-9]+$).*)'],
};
