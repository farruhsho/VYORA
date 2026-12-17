import { COOKIES, RATE_LIMITS, WEB_SERVER_TOKEN_HEADER, type RouteDef } from '@platform/contracts';
import { Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { AppError } from '../../../common/errors/app-error';
import { AppConfig } from '../../../config/app-config.service';
import { actorKey } from '../../context/actor';
import { ContextService } from '../../context/request-context';
import { CryptoService } from '../../crypto/crypto.service';
import { MetricsService } from '../../metrics/metrics.service';
import { RateLimitStore } from '../../rate-limit/rate-limit.store';
import { SecurityEventsService } from '../../security-events/security-events.service';
import { cookieOf } from '../cookies';
import { routeOf } from './actor.guard';

/**
 * Guard 2: one limit over all routes, then the class of the route. A class counts per route, so a burst of one screen
 * does not block another one.
 *
 * The limit over all routes counts per person or guest, and per address only for callers nobody knows: a mobile network
 * puts thousands of viewers behind one address. Guests cannot be made without end, because their creation is limited by
 * address. Callbacks of providers have only the limit of their class: they arrive in bursts from a few addresses. Our own
 * web server has none for public pages: it renders them for all visitors, and the edge limits those.
 */
@Injectable()
export class RateLimitGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly context: ContextService,
    private readonly config: AppConfig,
    private readonly store: RateLimitStore,
    private readonly crypto: CryptoService,
    private readonly security: SecurityEventsService,
    private readonly metrics: MetricsService,
  ) {}

  async canActivate(execution: ExecutionContext): Promise<boolean> {
    const route = routeOf(this.reflector, execution);
    if (!route) return true;
    if (this.isPublicPage(route, execution.switchToHttp().getRequest<Request>())) return true;
    const { actor, ipHash } = this.context.get();
    const ip = `ip:${ipHash ?? 'unknown'}`;
    const ttlSeconds = Math.ceil(this.config.get('THROTTLE_TTL_MS') / 1000);
    const name = route.rateLimit ?? 'default';
    if (name !== 'webhook') {
      await this.check('global', actorKey(actor) ?? ip, this.config.get('THROTTLE_LIMIT'), ttlSeconds);
    }

    const { limit, windowSeconds, keyBy } = RATE_LIMITS[name];
    let who = keyBy === 'ip' ? ip : (actorKey(actor) ?? ip);
    if (route.id === 'auth.refresh')
      who = this.refreshKey(execution.switchToHttp().getRequest<Request>()) ?? ip;
    await this.check(`${name}:${route.id}`, who, limit, windowSeconds);
    return true;
  }

  private async check(scope: string, who: string, limit: number, windowSeconds: number): Promise<void> {
    const result = await this.store.hit(`${scope}:${who}`, limit, windowSeconds);
    if (result.allowed) return;
    this.metrics.count('http.rate_limited', { scope: scope.split(':')[0]! });
    this.security.record({
      type: 'RATE_LIMITED',
      severity: 'WARNING',
      signals: { scope, limit, windowSeconds },
    });
    throw new AppError('RATE_LIMITED', { retryAfterSeconds: result.retryAfterSeconds });
  }

  private isPublicPage(route: RouteDef, req: Request): boolean {
    const expected = this.config.get('WEB_SERVER_TOKEN');
    if (expected === undefined || route.auth !== 'public' || route.method !== 'GET') return false;
    const sent = req.headers[WEB_SERVER_TOKEN_HEADER.toLowerCase()];
    return typeof sent === 'string' && this.crypto.safeEqual(sent, expected);
  }

  /**
   * Every client refreshes four times an hour, and a mobile network puts thousands of them behind one address. So a
   * refresh counts per token. Guessing a token of 256 bits is hopeless, and the global limit still holds.
   */
  private refreshKey(req: Request): string | null {
    const body = req.body as { refreshToken?: unknown } | undefined;
    const token = cookieOf(req, COOKIES.refreshToken) ?? body?.refreshToken;
    return typeof token === 'string' ? `token:${this.crypto.hashToken(token)}` : null;
  }
}
