import { afterEach } from 'vitest';

export interface Call {
  /** `POST /api/v1/auth/login` */
  route: string;
  body: unknown;
  headers: Headers;
  init: RequestInit;
}
type Answer = Response | Promise<Response>;

export const json = (body: unknown, status = 200, headers?: HeadersInit): Response =>
  new Response(status === 204 ? null : JSON.stringify(body), { status, headers });
export const apiError = (code: string, status: number, extra: object = {}): Response =>
  json({ error: { code, message: 'developer text', ...extra } }, status);

let respond: ((call: Call) => Answer | undefined) | undefined;

/**
 * Answers the calls of the component under test. Returns the list of calls, which grows as they arrive. A call without
 * an answer fails like a lost connection.
 */
export function stubApi(handler: (call: Call) => Answer | undefined): Call[] {
  const calls: Call[] = [];
  respond = (call) => {
    calls.push(call);
    return handler(call);
  };
  return calls;
}

/** Called by setup.ts: the API client keeps the `fetch` it finds when its module is loaded. */
export function installNetwork(): void {
  globalThis.fetch = async (input, init = {}) => {
    const call: Call = {
      route: `${init.method ?? 'GET'} ${String(input)}`,
      body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined,
      headers: new Headers(init.headers),
      init,
    };
    const answer = await respond?.(call);
    if (!answer) throw new TypeError(`No answer for ${call.route}`);
    return answer;
  };
  afterEach(() => {
    respond = undefined;
  });
}
