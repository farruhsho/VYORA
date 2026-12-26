import { COOKIES, HEADERS } from '@platform/contracts';
import { Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { AppError } from '../../../common/errors/app-error';
import { AppConfig } from '../../../config/app-config.service';
import { CryptoService } from '../../crypto/crypto.service';
import { ACTOR_RESOLVER, PortsService, type ActorResolver } from '../../ports/ports';
import { SecurityEventsService } from '../../security-events/security-events.service';
import { cookieOf, credentialSource } from '../cookies';
import { CsrfService } from '../csrf.service';
import { routeOf } from './actor.guard';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Routes that start a new session from credentials. Whatever session cookies the browser still holds (an old sign-in,
 * a guest session, cookies from before a key change) say nothing about this request, so they must not block it: the
 * origin check alone guards these against login CSRF.
 */
const SIGN_IN_PATHS = new Set(['/auth/register', '/auth/login', '/auth/oauth/:provider']);

/**
 * Guard 3: a browser attaches cookies to requests of other sites, so an unsafe request with cookies must come from our own
 * origin and repeat the token of exactly this session.
 */
@Injectable()
export class CsrfGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly config: AppConfig,
    private readonly ports: PortsService,
    private readonly csrf: CsrfService,
    private readonly crypto: CryptoService,
    private readonly security: SecurityEventsService,
  ) {}

  async canActivate(execution: ExecutionContext): Promise<boolean> {
    const route = routeOf(this.reflector, execution);
    const req = execution.switchToHttp().getRequest<Request>();
    if (!route || SAFE_METHODS.has(req.method) || route.rateLimit === 'webhook') return true;
    if (credentialSource(req) === 'header') return true;

    const { origin } = req.headers;
    const originAllowed = origin !== undefined && this.config.get('CORS_ORIGINS').includes(origin);
    if (origin !== undefined && !originAllowed) return this.refuse('origin');
    if (credentialSource(req) === 'none') return true;

    const sessionIds = await this.ports.require<ActorResolver>(ACTOR_RESOLVER).cookieBindings(req);
    // Forged or foreign cookies prove nothing, so the request is anonymous, and they must not stop a sign-in.
    if (sessionIds.length === 0) return true;
    if (!originAllowed) return this.refuse('no-origin');
    if (route.auth === 'public' && SIGN_IN_PATHS.has(route.path)) return true;
    const header = req.headers[HEADERS.csrfToken.toLowerCase()];
    const cookie = cookieOf(req, COOKIES.csrfToken);
    if (typeof header !== 'string' || cookie === null || !this.crypto.safeEqual(header, cookie)) {
      return this.refuse('token');
    }
    if (!sessionIds.some((id) => this.csrf.verify(header, id))) return this.refuse('session');
    return true;
  }

  private refuse(reason: string): never {
    this.security.record({ type: 'CSRF_REJECTED', severity: 'WARNING', signals: { reason } });
    throw new AppError('CSRF_INVALID');
  }
}
