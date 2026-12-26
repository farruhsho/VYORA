/**
 * Typed fetch client built from the route table. No dependencies; runs in browsers, in Node 22+ and in Next.js server
 * code. It sends no secrets on its own: the caller supplies tokens through the options.
 */
import type { z } from 'zod';
import { API_PREFIX, HEADERS } from './common';
import { errorCodeForStatus, type ErrorCode, type ErrorDetails } from './errors';
import type { RouteBodyInput, RouteDef, RouteParamsInput, RouteQueryInput, RouteResponse } from './route';
import type { UnboundRouteId } from './route-plan';

/** Failures that happen before a valid API answer exists. */
export type ClientErrorCode = 'NETWORK_ERROR' | 'TIMEOUT' | 'INVALID_RESPONSE';

interface ApiErrorInit {
  code: string;
  message: string;
  status: number;
  routeId: string;
  details?: unknown;
  requestId?: string;
  retryAfterSeconds?: number;
  cause?: unknown;
}

/** Every failed call rejects with this error. Branch on `code` or narrow with `is()`; never parse `message`. */
export class ApiError extends Error {
  override readonly name = 'ApiError';
  /** An `ErrorCode`, a `ClientErrorCode`, or a newer code this build does not know. */
  readonly code: ErrorCode | ClientErrorCode | (string & {});
  /** HTTP status, 0 when there was no response. */
  readonly status: number;
  readonly routeId: string;
  readonly details: unknown;
  /** Show it to the user as the support reference. */
  readonly requestId: string | undefined;
  readonly retryAfterSeconds: number | undefined;

  constructor(init: ApiErrorInit) {
    super(init.message, init.cause === undefined ? undefined : { cause: init.cause });
    this.code = init.code;
    this.status = init.status;
    this.routeId = init.routeId;
    this.details = init.details;
    this.requestId = init.requestId;
    this.retryAfterSeconds = init.retryAfterSeconds;
  }

  is<C extends ErrorCode>(
    code: C,
  ): this is ApiError & { readonly code: C; readonly details: ErrorDetails<C> } {
    return this.code === code;
  }
}

/** Bytes of an upload. Derived, because `BodyInit` is not a global type in Node. */
type RawBody = NonNullable<RequestInit['body']>;
type MaybePromise<T> = T | Promise<T>;

export interface ClientOptions {
  /** Origin of the API without the prefix, for example `https://api.example.com`. Empty string = same origin. */
  baseUrl: string;
  fetch?: typeof fetch;
  /** Extra headers for every call: client platform, app version, install id, accept-language, forwarded cookies. */
  headers?: () => MaybePromise<Record<string, string | undefined>>;
  /** Bearer token (mobile, server-to-server). The web app uses cookies and leaves this out. */
  accessToken?: () => MaybePromise<string | undefined>;
  /** Value of the CSRF cookie (web). Sent on every method except GET. */
  csrfToken?: () => MaybePromise<string | undefined>;
  /** Fetch credentials mode. Default `include`, which the cookie session needs. */
  credentials?: RequestInit['credentials'];
  /**
   * Called once when a call fails with UNAUTHORIZED or TOKEN_EXPIRED; parallel failures share one call. Refresh the
   * session and return true to repeat the request.
   */
  refreshSession?: () => Promise<boolean>;
  /** Default 30 s. 0 disables it. */
  timeoutMs?: number;
  /** Parse success bodies with the route schema. Use it in development and tests; it costs time on large pages. */
  validateResponses?: boolean;
}

export interface CallOptions {
  signal?: AbortSignal;
  headers?: Record<string, string | undefined>;
  timeoutMs?: number;
  /** Extra fetch options such as `cache`, `keepalive` or the Next.js `next` option. */
  init?: Omit<RequestInit, 'method' | 'headers' | 'body' | 'signal'>;
}

// A key is required only when the schema has at least one required property.
type Part<K extends string, V> = [V] extends [undefined]
  ? unknown
  : Record<never, never> extends V
    ? { readonly [P in K]?: V }
    : { readonly [P in K]: V };

/** Argument of a client call: `params`, `query`, `body`, `rawBody`, `idempotencyKey` as the route needs them. */
export type CallInput<R extends RouteDef> = Part<'params', RouteParamsInput<R>> &
  Part<'query', RouteQueryInput<R>> &
  Part<'body', RouteBodyInput<R>> &
  (R extends { readonly rawBody: true } ? { readonly rawBody: RawBody } : unknown) &
  (R extends { readonly idempotent: true }
    ? {
        /** One key per user action, created when the action starts and reused for every retry of it. */
        readonly idempotencyKey: string;
      }
    : unknown);

type CallArgs<R extends RouteDef> =
  Record<never, never> extends CallInput<R>
    ? [input?: CallInput<R>, options?: CallOptions]
    : [input: CallInput<R>, options?: CallOptions];

/** Domains by name. Mapped over T because `ApiRoutes` is an interface, which has no index signature. */
export type RouteRegistry<T> = { readonly [D in keyof T]: { readonly [name: string]: RouteDef } };

/** Routes with a JSON answer that are built. Calling one of route-plan.ts is a type error, not a 404 for a viewer. */
type CallableRoute<D, T> = {
  [K in keyof T]: T[K] extends { readonly format: 'sse' | 'redirect' | 'binary' }
    ? never
    : `${D & string}.${K & string}` extends UnboundRouteId
      ? never
      : K;
}[keyof T];

export type ApiClient<T> = {
  readonly [D in keyof T]: {
    readonly [K in CallableRoute<D, T[D]>]: T[D][K] extends RouteDef
      ? (...args: CallArgs<T[D][K]>) => Promise<RouteResponse<T[D][K]>>
      : never;
  };
};

interface LooseInput {
  params?: Record<string, unknown>;
  query?: Record<string, unknown>;
  body?: unknown;
  rawBody?: RawBody;
  idempotencyKey?: string;
}

/** Absolute URL of a route. Use it for SSE, redirects and downloads. */
export function buildUrl<R extends RouteDef>(
  route: R,
  input: Part<'params', RouteParamsInput<R>> & Part<'query', RouteQueryInput<R>>,
  baseUrl = '',
): string {
  const { params = {}, query = {} } = input as LooseInput;
  const path = route.path.replace(/:([A-Za-z0-9_]+)/g, (_, name: string) => {
    const value = params[name];
    if (value === undefined || value === null || value === '') {
      throw new TypeError(`${route.id}: missing path parameter "${name}"`);
    }
    return encodeURIComponent(String(value));
  });
  const search = Object.entries(query)
    .filter(
      ([, value]) => value !== undefined && value !== null && !(Array.isArray(value) && value.length === 0),
    )
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`)
    .join('&');
  return `${baseUrl.replace(/\/+$/, '')}${API_PREFIX}${path}${search ? `?${search}` : ''}`;
}

/**
 * New key for an idempotent call. Create it when the user starts the action, not on each retry. Browsers offer
 * `crypto.randomUUID` only on https and localhost, so a page on a plain home address makes the UUID from random bytes.
 */
export function newIdempotencyKey(): string {
  const { crypto } = globalThis;
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
}

/**
 * `const api = createClient(routes, { baseUrl })` -> `await api.auth.login({ body })`.
 * Pass only the domains a bundle needs: `createClient({ auth: authRoutes, users: usersRoutes }, options)`.
 */
export function createClient<T extends RouteRegistry<T>>(registry: T, options: ClientOptions): ApiClient<T> {
  const doFetch = options.fetch ?? globalThis.fetch.bind(globalThis);
  let refreshing: Promise<boolean> | undefined;

  const refreshOnce = (): Promise<boolean> => {
    refreshing ??= Promise.resolve(options.refreshSession?.() ?? false).finally(() => {
      refreshing = undefined;
    });
    return refreshing;
  };

  async function send(route: RouteDef, input: LooseInput, call: CallOptions): Promise<unknown> {
    const url = buildUrl(route, input as never, options.baseUrl);
    // A body whose fields are all optional may be left out by the caller; the API still expects an object.
    const json = input.body ?? (route.body ? {} : undefined);
    const [common, token, csrf] = await Promise.all([
      options.headers?.(),
      options.accessToken?.(),
      route.method === 'GET' ? undefined : options.csrfToken?.(),
    ]);
    const headers: Record<string, string> = { Accept: 'application/json' };
    const add = (extra: Record<string, string | undefined> | undefined): void => {
      for (const [name, value] of Object.entries(extra ?? {})) if (value !== undefined) headers[name] = value;
    };
    add(common);
    add({
      Authorization: token ? `Bearer ${token}` : undefined,
      [HEADERS.csrfToken]: csrf,
      [HEADERS.idempotencyKey]: input.idempotencyKey,
      'Content-Type': json === undefined ? undefined : 'application/json',
    });
    add(call.headers);

    const timeoutMs = call.timeoutMs ?? options.timeoutMs ?? 30_000;
    const timeout = timeoutMs > 0 ? AbortSignal.timeout(timeoutMs) : undefined;
    const signals = [call.signal, timeout].filter((s): s is AbortSignal => s !== undefined);

    let response: Response;
    let raw: string;
    try {
      response = await doFetch(url, {
        credentials: options.credentials ?? 'include',
        ...call.init,
        method: route.method,
        headers,
        body: input.rawBody ?? (json === undefined ? undefined : JSON.stringify(json)),
        signal: signals.length > 1 ? AbortSignal.any(signals) : signals[0],
      });
      raw = response.status === 204 ? '' : await response.text();
    } catch (cause) {
      if (call.signal?.aborted) throw cause; // the caller cancelled: keep the native AbortError
      const [code, message] = timeout?.aborted
        ? ['TIMEOUT', 'The request timed out']
        : ['NETWORK_ERROR', 'The server cannot be reached'];
      throw new ApiError({ code, message, status: 0, routeId: route.id, cause });
    }

    const requestId = response.headers.get(HEADERS.requestId) ?? undefined;
    if (!response.ok) throw toApiError(route, response, raw, requestId);
    if (raw === '') return undefined;
    const invalid = (cause: unknown) =>
      new ApiError({
        code: 'INVALID_RESPONSE',
        message: 'The server sent an unexpected answer',
        status: response.status,
        routeId: route.id,
        requestId,
        cause,
      });
    let data: unknown;
    try {
      data = JSON.parse(raw);
    } catch (cause) {
      throw invalid(cause);
    }
    if (!options.validateResponses) return data;
    const parsed = (route.response as z.ZodType).safeParse(data);
    if (!parsed.success) throw invalid(parsed.error);
    return parsed.data;
  }

  async function request(route: RouteDef, input: LooseInput = {}, call: CallOptions = {}): Promise<unknown> {
    try {
      return await send(route, input, call);
    } catch (error) {
      const expired = error instanceof ApiError && (error.is('UNAUTHORIZED') || error.is('TOKEN_EXPIRED'));
      // The refresh call itself must never wait for a refresh.
      if (!expired || !options.refreshSession || route.id === 'auth.refresh' || !(await refreshOnce()))
        throw error;
      return send(route, input, call);
    }
  }

  return Object.fromEntries(
    Object.entries<Record<string, RouteDef>>(registry).map(([domain, table]) => [
      domain,
      Object.fromEntries(
        Object.entries(table)
          .filter(([, route]) => (route.format ?? 'json') === 'json')
          .map(([name, route]) => [
            name,
            (input?: LooseInput, call?: CallOptions) => request(route, input, call),
          ]),
      ),
    ]),
  ) as unknown as ApiClient<T>;
}

function toApiError(
  route: RouteDef,
  response: Response,
  raw: string,
  requestId: string | undefined,
): ApiError {
  const { status } = response;
  let error: { code?: unknown; message?: unknown; details?: unknown; requestId?: unknown } = {};
  try {
    error = (JSON.parse(raw) as { error?: typeof error } | null)?.error ?? {};
  } catch {
    // A proxy or CDN answered with HTML or plain text: fall back to the status.
  }
  const details = error.details as { retryAfterSeconds?: unknown } | undefined;
  const headerSeconds = Number(response.headers.get(HEADERS.retryAfter) ?? Number.NaN);
  const retryAfterSeconds =
    typeof details?.retryAfterSeconds === 'number'
      ? details.retryAfterSeconds
      : Number.isFinite(headerSeconds)
        ? headerSeconds
        : undefined;
  return new ApiError({
    code: typeof error.code === 'string' ? error.code : errorCodeForStatus(status),
    message: typeof error.message === 'string' ? error.message : `HTTP ${status}`,
    status,
    routeId: route.id,
    details: error.details,
    requestId: typeof error.requestId === 'string' ? error.requestId : requestId,
    retryAfterSeconds,
  });
}
