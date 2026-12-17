/**
 * Route table types. A route is data: the backend binds a controller method to it (path, guards, validation, rate
 * limit), the client calls it, and tests iterate over it. See README.md for the conventions.
 */
import type { z } from 'zod';
import type { ErrorCode } from './errors';
import type { PermissionName } from './permissions';

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

/**
 * Who may call a route. The backend resolves the actor first, then compares:
 *   public      anyone; an actor is still attached when credentials are present
 *   guest       a guest session or an account (G-GUEST)
 *   user        an account in state ACTIVE (G-ACCOUNT + G-ACTIVE)
 *   permission  a staff session with MFA that holds the permission, or one of the listed permissions (G-STAFF + G-PERM).
 *               For ownable permissions the service also checks ownership unless the caller holds `:any`.
 */
export type RouteAuth =
  'public' | 'guest' | 'user' | { readonly permission: PermissionName | readonly PermissionName[] };

/**
 * Request limits per class (NFR-SEC-08), counted per route. On top of them one limit over all routes applies: per person
 * or guest, per address only for callers nobody knows, and not to the class `webhook`. These are engineering defaults;
 * product limits such as AUTH-002, BR-510 or BR-1315 are enforced by their service.
 *
 * A mobile network puts thousands of viewers behind one address. So a class with `keyBy: 'ip'` only stops floods, and the
 * service behind it limits what counts: wrong passwords per account, mails per recipient.
 */
export const RATE_LIMITS = {
  /** Reads and ordinary writes. */
  default: { limit: 300, windowSeconds: 60, keyBy: 'actor' },
  /** New guest sessions: one per device that opens the app for the first time. */
  guest: { limit: 2000, windowSeconds: 900, keyBy: 'ip' },
  /** Sign-in, registration, token and recovery routes. Each route has its own counter: sign-ins never use up registrations. */
  auth: { limit: 300, windowSeconds: 900, keyBy: 'ip' },
  /** Routes that send an email or a message to somebody. */
  outbound: { limit: 60, windowSeconds: 3600, keyBy: 'ip' },
  /** Public forms without an account: reports, tickets, copyright notices. */
  form: { limit: 10, windowSeconds: 3600, keyBy: 'ip' },
  /** Coins, purchases, unlocks and reward claims. */
  money: { limit: 30, windowSeconds: 60, keyBy: 'actor' },
  /** Playback tokens, heartbeats, progress and event batches. */
  telemetry: { limit: 600, windowSeconds: 60, keyBy: 'actor' },
  /** AI estimates and jobs, renders, benchmarks. Cost limits are separate (BR-1200). */
  generation: { limit: 60, windowSeconds: 60, keyBy: 'actor' },
  /** Exports, bulk operations and other heavy staff actions. */
  heavy: { limit: 10, windowSeconds: 60, keyBy: 'actor' },
  upload: { limit: 600, windowSeconds: 60, keyBy: 'actor' },
  /** Verified server-to-server callbacks. */
  webhook: { limit: 3000, windowSeconds: 60, keyBy: 'ip' },
} as const satisfies Record<string, { limit: number; windowSeconds: number; keyBy: 'ip' | 'actor' }>;
export type RateLimitClass = keyof typeof RATE_LIMITS;

/** What a route author writes. Omitted flags mean "no". */
export interface RouteSpec {
  readonly method: HttpMethod;
  /** Relative to /api/v1, with `:name` parameters: `/me/sessions/:sessionId`. */
  readonly path: `/${string}`;
  readonly auth: RouteAuth;
  readonly description: string;
  /** Required exactly when the path has parameters, with the same names. */
  readonly params?: z.ZodType;
  readonly query?: z.ZodType;
  /** JSON body. Objects must be strict (`z.strictObject`), so unknown fields are refused (BR-355). */
  readonly body?: z.ZodType;
  /**
   * Schema of the success body; `NoContentSchema` with `status: 204`. With `format: 'sse'` it is the schema of one
   * event's data. With `redirect` or `binary` use `NoContentSchema`.
   */
  readonly response: z.ZodType;
  /** Success status. Default 200. */
  readonly status?: 200 | 201 | 202 | 204 | 302;
  /** Default `json`. The generated client only calls `json` routes; use `buildUrl` for the others. */
  readonly format?: 'json' | 'sse' | 'redirect' | 'binary';
  /** The request body is raw bytes, not JSON (uploads, signed webhooks). Excludes `body`. */
  readonly rawBody?: true;
  /** Requires an Idempotency-Key header. Set it on everything that moves money, coins or rewards or starts a paid job. */
  readonly idempotent?: true;
  /** Default `default`. */
  readonly rateLimit?: RateLimitClass;
  /** Writes an audit record (BR-850). */
  readonly audited?: true;
  /**
   * Needs a sign-in or re-authentication younger than `auth.reauth_max_age_min` (G-REAUTH), else REAUTH_REQUIRED. 'report'
   * uses the longer `auth.reauth_report_max_age_min`: reading the owner's financial reports.
   */
  readonly reauth?: true | 'report';
  /** Refused with LEGAL_ACCEPTANCE_REQUIRED while a major legal version is pending (BR-1411). Purchases, rewards, unlocks. */
  readonly legalGate?: true;
  /** Also open to suspended and pending-deletion accounts (AUTH-008, BR-1430). */
  readonly allowRestricted?: true;
  /** Codes a caller should handle, beyond the generic ones (auth, validation, rate limit, not found). */
  readonly errors?: readonly ErrorCode[];
}

/** A route in the table: its spec plus a stable id such as `auth.login`. */
export type RouteDef<S extends RouteSpec = RouteSpec, Id extends string = string> = S & { readonly id: Id };

export type RouteTable<D extends string, T extends Record<string, RouteSpec>> = {
  readonly [K in keyof T & string]: RouteDef<T[K], `${D}.${K}`>;
};

// ---- compile-time checks -----------------------------------------------------------------------

/** Parameter names of a path: `/a/:x/b/:y` -> 'x' | 'y'. */
export type PathParamNames<P extends string> = P extends `${string}/:${infer Rest}`
  ? Rest extends `${infer Name}/${infer Tail}`
    ? Name | PathParamNames<`/${Tail}`>
    : Rest
  : never;

type CheckParams<S> = S extends { readonly path: infer P extends string }
  ? [PathParamNames<P>] extends [never]
    ? S extends { readonly params: z.ZodType }
      ? { readonly params: 'Error: the path has no :parameters' }
      : unknown
    : S extends { readonly params: infer Q extends z.ZodType }
      ? [PathParamNames<P>, keyof z.output<Q>] extends [keyof z.output<Q>, PathParamNames<P>]
        ? unknown
        : { readonly params: 'Error: params must have exactly the names used in the path' }
      : { readonly params: 'Error: the path has :parameters, add params: idParams(...)' }
  : unknown;

type CheckBody<S> = S extends { readonly body: z.ZodType }
  ? S extends { readonly method: 'GET' } | { readonly rawBody: true }
    ? { readonly body: 'Error: GET and rawBody routes have no JSON body' }
    : unknown
  : unknown;

/**
 * Declares the routes of one domain. The key becomes the method name on the client and, with the domain, the route id.
 * Types are inferred from the schemas; a mismatch between `path` and `params` is a compile error.
 */
export function defineRoutes<const D extends string, const T extends Record<string, RouteSpec>>(
  domain: D,
  table: T & { readonly [K in keyof T]: CheckParams<T[K]> & CheckBody<T[K]> },
): RouteTable<D, T> {
  return Object.fromEntries(
    Object.entries<RouteSpec>(table).map(([name, spec]) => [
      name,
      Object.freeze({ ...spec, id: `${domain}.${name}` }),
    ]),
  ) as unknown as RouteTable<D, T>;
}

// ---- inference helpers -------------------------------------------------------------------------

type OutputOf<R, K extends string> = R extends { readonly [P in K]: infer S extends z.ZodType }
  ? z.output<S>
  : undefined;
type InputOf<R, K extends string> = R extends { readonly [P in K]: infer S extends z.ZodType }
  ? z.input<S>
  : undefined;

/** Parsed values, as a controller receives them. */
export type RouteParams<R extends RouteSpec> = OutputOf<R, 'params'>;
export type RouteQuery<R extends RouteSpec> = OutputOf<R, 'query'>;
export type RouteBody<R extends RouteSpec> = OutputOf<R, 'body'>;
/** Values a caller sends (defaults are optional). */
export type RouteParamsInput<R extends RouteSpec> = InputOf<R, 'params'>;
export type RouteQueryInput<R extends RouteSpec> = InputOf<R, 'query'>;
export type RouteBodyInput<R extends RouteSpec> = InputOf<R, 'body'>;
/** Success body, for both the controller's return value and the caller. */
export type RouteResponse<R extends RouteSpec> = z.output<R['response']>;
