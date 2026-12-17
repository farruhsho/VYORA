import { API_PREFIX, type RouteDef } from '@platform/contracts';
import { Injectable, NotFoundException, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { AppError } from '../../../common/errors/app-error';
import { ANONYMOUS } from '../../context/actor';
import { ContextService } from '../../context/request-context';
import { ACTOR_RESOLVER, PortsService, type ActorResolver } from '../../ports/ports';
import { INTERNAL_ROUTE_METADATA, ROUTE_METADATA } from '../route.decorator';

/** The contract route of a handler, null for an internal one. A handler with neither decorator is refused. */
export function routeOf(reflector: Reflector, context: ExecutionContext): RouteDef | null {
  const handler = context.getHandler();
  const route = reflector.get<RouteDef | undefined>(ROUTE_METADATA, handler);
  if (route) return route;
  if (reflector.get<boolean | undefined>(INTERNAL_ROUTE_METADATA, handler)) return null;
  throw new NotFoundException(`${API_PREFIX} has no such route`);
}

/** Guard 1: finds out who is asking. A bad credential on a `public` route gives an anonymous caller. */
@Injectable()
export class ActorGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly context: ContextService,
    private readonly ports: PortsService,
  ) {}

  async canActivate(execution: ExecutionContext): Promise<boolean> {
    const route = routeOf(this.reflector, execution);
    if (!route) return true;
    this.context.update({ routeId: route.id });
    const req = execution.switchToHttp().getRequest<Request>();
    const fresh = typeof route.auth === 'object' || route.reauth !== undefined || route.rateLimit === 'money';
    try {
      const actor = await this.ports.require<ActorResolver>(ACTOR_RESOLVER).resolve(req, { fresh });
      this.context.update({ actor });
    } catch (error) {
      if (!(error instanceof AppError) || route.auth !== 'public') throw error;
      this.context.update({ actor: ANONYMOUS });
    }
    return true;
  }
}
