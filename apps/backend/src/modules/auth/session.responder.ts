import { COOKIES, type AuthSession, type SessionSummary, type SignInResult } from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import type { Request, Response } from 'express';
import { Clock } from '../../kernel/clock/clock';
import { ContextService } from '../../kernel/context/request-context';
import { CookieService, bearerToken, cookieOf } from '../../kernel/http/cookies';
import { CsrfService } from '../../kernel/http/csrf.service';
import { iso } from '../../kernel/util/time';
import { AccessTokenService } from './access-token.service';
import { SessionActorResolver } from './actor.resolver';
import type { SessionView } from './auth.types';
import type { OpenedGuest } from './guests.service';
import { SessionsService, type IssuedTokens } from './sessions.service';
import type { SignInStep } from './sign-in.service';

export const toSessionSummary = (session: SessionView, currentId: string | null): SessionSummary => ({
  id: session.id,
  platform: session.platform,
  deviceName: session.deviceName,
  countryCode: session.countryCode,
  createdAt: iso(session.createdAt),
  lastSeenAt: iso(session.lastSeenAt),
  isCurrent: session.id === currentId,
});

/** Puts credentials where they belong: httpOnly cookies for browsers, the body for the apps. */
@Injectable()
export class SessionResponder {
  constructor(
    private readonly cookies: CookieService,
    private readonly csrf: CsrfService,
    private readonly clock: Clock,
    private readonly context: ContextService,
    private readonly accessTokens: AccessTokenService,
    private readonly sessions: SessionsService,
    private readonly resolver: SessionActorResolver,
  ) {}

  session(req: Request, res: Response, tokens: IssuedTokens): AuthSession {
    const session = {
      userId: tokens.userId,
      sessionId: tokens.sessionId,
      accessTokenExpiresAt: iso(tokens.accessExpiresAt),
    };
    if (this.usesCookies(req)) {
      this.cookies.setSession(res, tokens);
      this.setCsrf(res, tokens.sessionId);
      return { ...session, tokens: null };
    }
    const { accessToken, refreshToken, refreshExpiresAt } = tokens;
    return {
      ...session,
      tokens: { accessToken, refreshToken, refreshTokenExpiresAt: iso(refreshExpiresAt) },
    };
  }

  signIn(req: Request, res: Response, step: SignInStep): SignInResult {
    switch (step.status) {
      case 'AUTHENTICATED':
        return { status: step.status, session: this.session(req, res, step.tokens) };
      case 'DEVICE_LIMIT':
        return {
          ...step,
          expiresAt: iso(step.expiresAt),
          sessions: step.sessions.map((session) => toSessionSummary(session, null)),
        };
      default:
        return { ...step, expiresAt: iso(step.expiresAt) };
    }
  }

  /** Returns the token for the body: only the apps get one. */
  guest(req: Request, res: Response, { session, token }: OpenedGuest): string | null {
    if (!this.usesCookies(req)) return token;
    this.cookies.setGuest(res, token, session.expiresAt);
    this.setCsrf(res, session.id);
    return null;
  }

  /** The browser goes back to being a guest, with a CSRF token that fits. */
  async clear(req: Request, res: Response): Promise<void> {
    this.cookies.clearSession(res);
    const guest = await this.resolver.guestOfCookie(req);
    if (guest) this.setCsrf(res, guest.id);
  }

  clearGuest(res: Response): void {
    this.cookies.clearGuest(res);
  }

  /** A browser that lost only its CSRF cookie could not change anything any more. */
  async repairCsrf(req: Request, res: Response): Promise<void> {
    const ids = await this.resolver.cookieBindings(req);
    const token = cookieOf(req, COOKIES.csrfToken);
    if (ids[0] && !(token && ids.some((id) => this.csrf.verify(token, id)))) this.setCsrf(res, ids[0]);
  }

  refreshTokenOf(req: Request, sent: string | undefined): string | null {
    return sent ?? cookieOf(req, COOKIES.refreshToken);
  }

  /** The session of the sent credentials, also when they have expired. */
  async sessionIdOf(req: Request): Promise<string | null> {
    const access = bearerToken(req) ?? cookieOf(req, COOKIES.accessToken);
    const token = access === null ? null : this.accessTokens.inspect(access);
    if (token && token.state !== 'INVALID') return token.claims.sid;
    const refresh = cookieOf(req, COOKIES.refreshToken);
    return refresh === null ? null : this.sessions.sessionIdOfRefreshToken(refresh);
  }

  private setCsrf(res: Response, sessionId: string): void {
    this.cookies.setCsrf(res, this.csrf.issue(sessionId), this.clock.now());
  }

  private usesCookies(req: Request): boolean {
    return this.cookies.usesCookies(req, this.context.get().platform);
  }
}
