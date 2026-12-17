import {
  COOKIES,
  HEADERS,
  buildUrl,
  type ErrorCode,
  type RouteBodyInput,
  type RouteDef,
  type RouteParamsInput,
  type RouteQueryInput,
  type RouteResponse,
} from '@platform/contracts';
import { randomInt, randomUUID } from 'node:crypto';

export interface ClientOptions {
  /** WEB uses cookies and CSRF like a browser, the others bearer tokens like the apps. */
  platform?: 'WEB' | 'ANDROID' | 'IOS';
  countryCode?: string;
  locale?: string;
  /** Every client has its own address by default, so rate limits of one test do not touch another. */
  ip?: string;
  installId?: string;
}
type Empty = Record<never, never>;
// A part is required when its schema has a required property.
type Part<K extends string, V> = [V] extends [undefined]
  ? unknown
  : Empty extends V
    ? { readonly [P in K]?: V }
    : { readonly [P in K]: V };
export type RequestInput<R extends RouteDef> = Part<'params', RouteParamsInput<R>> &
  Part<'query', RouteQueryInput<R>> &
  Part<'body', RouteBodyInput<R>> & {
    rawBody?: string | Buffer;
    headers?: Record<string, string | undefined>;
    /** Default on idempotent routes: a new key. Null: no key. */
    idempotencyKey?: string | null;
  };
type Args<R extends RouteDef> =
  Empty extends RequestInput<R> ? [input?: RequestInput<R>] : [input: RequestInput<R>];
interface LooseInput {
  params?: unknown;
  query?: unknown;
  body?: unknown;
  rawBody?: string | Buffer;
  headers?: Record<string, string | undefined>;
  idempotencyKey?: string | null;
}
export interface TestResponse {
  status: number;
  headers: Headers;
  body: unknown;
}
export interface TestError {
  status: number;
  code: ErrorCode;
  details: unknown;
  requestId: string;
}

/** A browser or an app that calls the contract routes over real HTTP. */
export class TestClient {
  readonly platform: NonNullable<ClientOptions['platform']>;
  readonly ip: string;
  readonly installId: string;
  readonly cookies = new Map<string, string>();
  bearer: string | null = null;
  guestToken: string | null = null;
  countryCode: string | undefined;
  locale: string;

  constructor(
    private readonly baseUrl: string,
    options: ClientOptions = {},
  ) {
    this.platform = options.platform ?? 'ANDROID';
    this.ip = options.ip ?? `10.${randomInt(256)}.${randomInt(256)}.${randomInt(1, 255)}`;
    this.installId = options.installId ?? randomUUID();
    this.countryCode = options.countryCode;
    this.locale = options.locale ?? 'en-US';
  }

  /** The parsed success body. Throws when the route answers with an error. */
  async call<R extends RouteDef>(route: R, ...args: Args<R>): Promise<RouteResponse<R>> {
    const { status, body } = await this.send(route, ...args);
    if (status !== (route.status ?? 200))
      throw new Error(`${route.id} answered ${status}: ${JSON.stringify(body)}`);
    return (status === 204 ? undefined : route.response.parse(body)) as RouteResponse<R>;
  }

  /** The error of a refused call. Throws when the route accepts it. */
  async fail<R extends RouteDef>(route: R, ...args: Args<R>): Promise<TestError> {
    const { status, body } = await this.send(route, ...args);
    const error = (body as { error?: Omit<TestError, 'status'> } | null)?.error;
    if (!error)
      throw new Error(`${route.id} answered ${status} and was expected to fail: ${JSON.stringify(body)}`);
    return { status, code: error.code, details: error.details, requestId: error.requestId };
  }

  async send<R extends RouteDef>(route: R, ...[given]: Args<R>): Promise<TestResponse> {
    const input: LooseInput = given ?? {};
    const url = buildUrl(route, { params: input.params, query: input.query } as never, this.baseUrl);
    const key = input.idempotencyKey === undefined ? randomUUID() : input.idempotencyKey;
    return this.request(route.method, url, {
      headers: {
        ...(route.idempotent && key !== null ? { [HEADERS.idempotencyKey]: key } : {}),
        ...(input.rawBody === undefined ? {} : { 'Content-Type': 'application/octet-stream' }),
        ...input.headers,
      },
      ...(input.rawBody === undefined
        ? input.body === undefined
          ? {}
          : { json: input.body }
        : { raw: input.rawBody }),
    });
  }

  /** Any URL, for what the contract does not describe. */
  async request(
    method: string,
    path: string,
    {
      headers = {},
      json,
      raw,
    }: { headers?: Record<string, string | undefined>; json?: unknown; raw?: string | Buffer } = {},
  ): Promise<TestResponse> {
    const all: Record<string, string | undefined> = {
      'X-Forwarded-For': this.ip,
      'Accept-Language': this.locale,
      'x-test-country': this.countryCode,
      [HEADERS.clientPlatform]: this.platform,
      [HEADERS.installId]: this.installId,
      ...(json === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(this.platform === 'WEB' ? this.browserHeaders(method) : {}),
      ...(this.bearer ? { Authorization: `Bearer ${this.bearer}` } : {}),
      ...(this.guestToken ? { [HEADERS.guestToken]: this.guestToken } : {}),
      ...headers,
    };
    const response = await fetch(path.startsWith('http') ? path : `${this.baseUrl}${path}`, {
      method,
      headers: Object.fromEntries(
        Object.entries(all).filter((entry): entry is [string, string] => entry[1] !== undefined),
      ),
      body: json === undefined ? (raw as string | undefined) : JSON.stringify(json),
      redirect: 'manual',
    });
    if (this.platform === 'WEB') this.keepCookies(response.headers.getSetCookie());
    const text = await response.text();
    const isJson = response.headers.get('content-type')?.includes('json') ?? false;
    return {
      status: response.status,
      headers: response.headers,
      body: isJson && text ? JSON.parse(text) : text || null,
    };
  }

  private browserHeaders(method: string): Record<string, string | undefined> {
    return {
      Cookie: [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; ') || undefined,
      ...(method === 'GET'
        ? {}
        : { Origin: 'http://web.test', [HEADERS.csrfToken]: this.cookies.get(COOKIES.csrfToken) }),
    };
  }

  private keepCookies(lines: readonly string[]): void {
    for (const line of lines) {
      const [pair = '', ...attributes] = line.split(';');
      const at = pair.indexOf('=');
      const [name, value] = [pair.slice(0, at), decodeURIComponent(pair.slice(at + 1))];
      const expires = attributes
        .find((item) => item.trim().toLowerCase().startsWith('expires='))
        ?.split('=')[1];
      if (value === '' || (expires && Date.parse(expires) <= 0)) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
  }
}
