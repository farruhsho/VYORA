import {
  PERMISSION_NAMES,
  routeList,
  type PermissionName,
  type RouteBody,
  type RouteDef,
  type RouteParams,
  type RouteQuery,
} from '@platform/contracts';
import {
  HttpCode,
  Redirect,
  RequestMapping,
  RequestMethod,
  SetMetadata,
  Sse,
  applyDecorators,
  createParamDecorator,
  type ExecutionContext,
} from '@nestjs/common';
import type { Request } from 'express';

export const ROUTE_METADATA = 'platform:route';
export const INTERNAL_ROUTE_METADATA = 'platform:internal-route';

/**
 * Where the service of an idempotent route stores the `Idempotency-Key`, in the transaction of the effect
 * (ARCHITECTURE section 4.3). Naming it is required, so that no route asks for a key and then forgets it.
 */
export type KeyStore =
  | 'coin_operations'
  | 'rewarded_unlocks'
  | 'checkout_sessions'
  | 'generation_jobs'
  | 'render_jobs'
  /** `StaffOperationsService.once`: staff actions whose table has no column for a key. */
  | 'staff_operations'
  /** No key is needed: the locked row already shows the result, and a repeat answers with it or with a 409. */
  | 'row-state';
type RouteOptions<R extends RouteDef> = R extends { readonly idempotent: true }
  ? [options: { readonly keyStore: KeyStore }]
  : [];
const ROUTE_INPUT = Symbol('route-input');

/** Paths that only staff may use. Such a route must name a permission. */
const STAFF_PATH = /^\/(admin|studio)(\/|$)/;
const KNOWN_PERMISSIONS: ReadonlySet<string> = new Set(PERMISSION_NAMES);

const METHODS = {
  GET: RequestMethod.GET,
  POST: RequestMethod.POST,
  PUT: RequestMethod.PUT,
  PATCH: RequestMethod.PATCH,
  DELETE: RequestMethod.DELETE,
} as const;

/** Why a route may not be registered, or null. Deny by default (NFR-SEC-01). */
export function routeProblem(route: RouteDef): string | null {
  const { auth } = route;
  if (auth === undefined || auth === null) return 'it says nothing about who may call it';
  if (typeof auth === 'string') {
    if (!['public', 'guest', 'user'].includes(auth)) return `unknown auth level "${String(auth)}"`;
    return STAFF_PATH.test(route.path) ? 'a staff path needs a permission' : null;
  }
  const names = requiredPermissions(route);
  if (names.length === 0) return 'its permission list is empty';
  const unknown = names.find((name) => !KNOWN_PERMISSIONS.has(name));
  return unknown === undefined ? null : `unknown permission "${unknown}"`;
}

/** Permissions of which the caller needs one. Empty for public, guest and user routes. */
export function requiredPermissions(route: RouteDef): readonly PermissionName[] {
  if (typeof route.auth === 'string') return [];
  const { permission } = route.auth;
  return typeof permission === 'string' ? [permission] : (permission ?? []);
}

/**
 * Binds a controller method to a route of the contract: path, method, success status, guards, validation, rate limit.
 * A route that does not say who may call it is refused when the file is loaded.
 */
export function Route<R extends RouteDef>(route: R, ...options: RouteOptions<R>): MethodDecorator {
  const problem =
    routeProblem(route) ??
    (route.idempotent && options.length === 0 ? 'it does not say where its idempotency key is stored' : null);
  if (problem) throw new Error(`Route ${route.id ?? route.path} cannot be registered: ${problem}`);
  const decorators: MethodDecorator[] = [SetMetadata(ROUTE_METADATA, route)];
  if (route.format === 'sse') {
    decorators.push(Sse(route.path));
  } else {
    decorators.push(RequestMapping({ path: route.path, method: METHODS[route.method] }));
    decorators.push(HttpCode(route.status ?? 200));
  }
  // The handler returns `{ url }`.
  if (route.format === 'redirect') decorators.push(Redirect('', 302));
  return applyDecorators(...decorators);
}

/** Health checks and the media gate only. Everything else is a route of the contract. */
export function InternalRoute(): MethodDecorator {
  return SetMetadata(INTERNAL_ROUTE_METADATA, true);
}

export interface RouteInput<R extends RouteDef> {
  readonly params: RouteParams<R>;
  readonly query: RouteQuery<R>;
  readonly body: RouteBody<R>;
  /** Only for rawBody routes. Undefined on upload routes: their controller reads the request as a stream. */
  readonly rawBody: Buffer | undefined;
}

type WithInput = Request & { [ROUTE_INPUT]?: RouteInput<RouteDef> };

export function setRouteInput(req: Request, input: RouteInput<RouteDef>): void {
  (req as WithInput)[ROUTE_INPUT] = input;
}

export function getRouteInput(req: Request): RouteInput<RouteDef> {
  const input = (req as WithInput)[ROUTE_INPUT];
  if (!input) throw new Error('The input of this route was not validated');
  return input;
}

/** Validated params, query and body of the contract route. */
export const Input = createParamDecorator((_: unknown, context: ExecutionContext) =>
  getRouteInput(context.switchToHttp().getRequest<Request>()),
);

/** The contract route of a request, found by method and path. For body parsers, which run before the router. */
export class RouteMatcher {
  private readonly patterns: readonly { method: string; pattern: RegExp; route: RouteDef }[];

  constructor(prefix: string, filter: (route: RouteDef) => boolean) {
    this.patterns = (routeList as readonly RouteDef[]).filter(filter).map((route) => ({
      method: route.method,
      pattern: new RegExp(`^${prefix}${route.path.replace(/:[A-Za-z]+/g, '[^/]+')}/?$`),
      route,
    }));
  }

  match(method: string | undefined, url: string | undefined): RouteDef | null {
    const path = (url ?? '').split('?', 1)[0]!;
    return this.patterns.find((entry) => entry.method === method && entry.pattern.test(path))?.route ?? null;
  }
}
