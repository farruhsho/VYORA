import { routeList, type RouteDef } from '@platform/contracts';
import { Injectable, type OnModuleInit, RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { DiscoveryService, MetadataScanner } from '@nestjs/core';
import { INTERNAL_ROUTE_METADATA, ROUTE_METADATA, routeProblem } from './route.decorator';

export interface BoundRoute {
  readonly route: RouteDef;
  readonly handler: string;
}

const INTERNAL_PATHS = /^\/?(health|media)(\/|$)/;

/**
 * Checks every controller when the application starts: each handler is a route of the contract, bound once, or one of the
 * few internal routes. Anything else stops the start, so an unprotected handler cannot reach production.
 */
@Injectable()
export class RouteRegistry implements OnModuleInit {
  private bound: readonly BoundRoute[] = [];

  constructor(
    private readonly discovery: DiscoveryService,
    private readonly scanner: MetadataScanner,
  ) {}

  onModuleInit(): void {
    this.bound = this.collect();
  }

  list(): readonly BoundRoute[] {
    return this.bound;
  }

  /** Contract routes that no controller binds yet. */
  unbound(): RouteDef[] {
    const ids = new Set(this.bound.map(({ route }) => route.id));
    return (routeList as readonly RouteDef[]).filter((route) => !ids.has(route.id));
  }

  private collect(): BoundRoute[] {
    const contract = new Set<RouteDef>(routeList as readonly RouteDef[]);
    const byId = new Map<string, BoundRoute>();
    for (const wrapper of this.discovery.getControllers()) {
      const type = wrapper.metatype as { name: string; prototype: object } | null;
      if (!type?.prototype) continue;
      for (const name of this.scanner.getAllMethodNames(type.prototype)) {
        const method = (type.prototype as Record<string, unknown>)[name] as object;
        const handler = `${type.name}.${name}`;
        if (!Reflect.hasMetadata(PATH_METADATA, method)) continue;
        const route = Reflect.getMetadata(ROUTE_METADATA, method) as RouteDef | undefined;
        if (route === undefined) {
          this.checkInternal(handler, type, method);
          continue;
        }
        if (!contract.has(route))
          throw new Error(`${handler}: ${route.id ?? route.path} is not a route of the contract`);
        const problem = routeProblem(route);
        if (problem) throw new Error(`${handler}: ${problem}`);
        const other = byId.get(route.id);
        if (other) throw new Error(`Route ${route.id} is bound twice: ${other.handler} and ${handler}`);
        byId.set(route.id, { route, handler });
      }
    }
    return [...byId.values()];
  }

  private checkInternal(handler: string, type: object, method: object): void {
    if (!Reflect.getMetadata(INTERNAL_ROUTE_METADATA, method)) {
      throw new Error(`${handler} has neither @Route nor @InternalRoute`);
    }
    const base = String(Reflect.getMetadata(PATH_METADATA, type) ?? '');
    const own = String(Reflect.getMetadata(PATH_METADATA, method) ?? '');
    const path = `${base}/${own}`.replace(/\/+/g, '/');
    const verb = Reflect.getMetadata(METHOD_METADATA, method) as RequestMethod;
    if (!INTERNAL_PATHS.test(path) || (verb !== RequestMethod.GET && verb !== RequestMethod.HEAD)) {
      throw new Error(`${handler}: @InternalRoute is only for health checks and the media gate`);
    }
  }
}
