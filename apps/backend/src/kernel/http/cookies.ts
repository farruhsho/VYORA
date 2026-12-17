import { API_PREFIX, COOKIES, HEADERS } from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import type { CookieOptions, Request, Response } from 'express';
import { AppConfig } from '../../config/app-config.service';
import { DAY } from '../util/time';

/** How a request proves who sent it. Header credentials win, and cookies are then ignored. */
export type CredentialSource = 'header' | 'cookie' | 'none';

export const cookieOf = (req: Request, name: string): string | null => {
  const value = (req.cookies as Record<string, unknown> | undefined)?.[name];
  return typeof value === 'string' && value.length > 0 && value.length <= 4096 ? value : null;
};

export function bearerToken(req: Request): string | null {
  const match = /^Bearer ([A-Za-z0-9._~+/=-]{1,4096})$/.exec(req.headers.authorization ?? '');
  return match?.[1] ?? null;
}

export function guestHeaderToken(req: Request): string | null {
  const value = req.headers[HEADERS.guestToken.toLowerCase()];
  return typeof value === 'string' && value.length <= 512 && value.length > 0 ? value : null;
}

export function credentialSource(req: Request): CredentialSource {
  if (bearerToken(req) || guestHeaderToken(req)) return 'header';
  const names = [COOKIES.accessToken, COOKIES.refreshToken, COOKIES.guestToken];
  return names.some((name) => cookieOf(req, name)) ? 'cookie' : 'none';
}

/** The refresh cookie is sent only to the identity routes. */
const REFRESH_PATH = `${API_PREFIX}/auth`;

/** Cookies of the web client: httpOnly, SameSite=Lax, Secure outside local development. */
@Injectable()
export class CookieService {
  constructor(private readonly config: AppConfig) {}

  /**
   * True: answer with cookies and `tokens: null`. Tokens appear in a body only for the apps, and never when a cookie
   * authenticated the request or a browser sent it, so a script in the web app cannot ask for them.
   */
  usesCookies(req: Request, platform: string): boolean {
    return platform === 'WEB' || req.headers.origin !== undefined || credentialSource(req) === 'cookie';
  }

  setSession(
    res: Response,
    tokens: { accessToken: string; refreshToken: string; refreshExpiresAt: Date },
  ): void {
    // The access cookie outlives its token on purpose: an expired token then answers TOKEN_EXPIRED, which tells the
    // client to refresh, and the CSRF check still knows the session.
    res.cookie(COOKIES.accessToken, tokens.accessToken, this.options(tokens.refreshExpiresAt));
    res.cookie(COOKIES.refreshToken, tokens.refreshToken, {
      ...this.options(tokens.refreshExpiresAt),
      path: REFRESH_PATH,
    });
  }

  setAccessToken(res: Response, accessToken: string, expires: Date): void {
    res.cookie(COOKIES.accessToken, accessToken, this.options(expires));
  }

  clearSession(res: Response): void {
    res.clearCookie(COOKIES.accessToken, this.options());
    res.clearCookie(COOKIES.refreshToken, { ...this.options(), path: REFRESH_PATH });
    res.clearCookie(COOKIES.csrfToken, { ...this.options(), httpOnly: false });
  }

  setGuest(res: Response, token: string, expires: Date): void {
    res.cookie(COOKIES.guestToken, token, this.options(expires));
  }

  clearGuest(res: Response): void {
    res.clearCookie(COOKIES.guestToken, this.options());
  }

  /** Readable by the web client, which sends it back in X-CSRF-Token. */
  setCsrf(res: Response, token: string, now: Date): void {
    res.cookie(COOKIES.csrfToken, token, {
      ...this.options(new Date(now.getTime() + 90 * DAY)),
      httpOnly: false,
    });
  }

  private options(expires?: Date): CookieOptions {
    return {
      httpOnly: true,
      secure: this.config.get('COOKIE_SECURE'),
      sameSite: 'lax',
      path: '/',
      domain: this.config.get('COOKIE_DOMAIN'),
      ...(expires ? { expires } : {}),
    };
  }
}
