/**
 * Serves routes of the contract from plain functions. The contract does the rest, as in the real API: addresses, who may
 * call, the input with its defaults, and a check of every answer. An answer that breaks the contract fails the tests.
 */
import type { RouteDef } from '@platform/contracts';
import type { IncomingMessage } from 'node:http';

type Output<T> = T extends { _output: infer O } ? O : unknown;
type InputOf<T> = T extends { _input: infer I } ? I : unknown;

export interface Caller {
  account: string | undefined;
  isGuest: boolean;
  /** What this person saved, liked and watched. Every browser context is another person. */
  key: string;
}
export interface Reply {
  status?: number;
  body?: unknown;
  cookies?: string[];
}
export interface Input<R extends RouteDef> {
  params: Output<R['params']> & Record<string, string | number>;
  query: Output<R['query']>;
  body: Output<R['body']>;
  caller: Caller;
}

/** Thrown by a handler: an error answer of the API. */
export class Refusal extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

interface Entry {
  route: RouteDef;
  pattern: RegExp;
  names: string[];
  handle: (input: never) => unknown;
}
const entries: Entry[] = [];

export function on<R extends RouteDef>(
  route: R,
  handle: (input: Input<R>) => InputOf<R['response']> | Promise<InputOf<R['response']>>,
): void {
  const names = [...route.path.matchAll(/:([A-Za-z]+)/g)].map((match) => match[1]!);
  const pattern = new RegExp(`^${route.path.replace(/:[A-Za-z]+/g, '([^/]+)')}$`);
  entries.push({ route, pattern, names, handle });
}

export async function answerRoute(
  request: IncomingMessage,
  url: URL,
  raw: Record<string, unknown>,
  caller: Caller,
): Promise<Reply | undefined> {
  const path = url.pathname.replace('/api/v1', '');
  const entry = entries.find(({ route, pattern }) => route.method === request.method && pattern.test(path));
  if (!entry) return undefined;
  const { route, names } = entry;
  if (route.auth === 'guest' && !caller.isGuest && !caller.account) throw new Refusal(401, 'UNAUTHORIZED');
  if (route.auth === 'user' && !caller.account) throw new Refusal(401, 'UNAUTHORIZED');

  const found = entry.pattern.exec(path)!;
  const params = Object.fromEntries(names.map((name, n) => [name, decodeURIComponent(found[n + 1]!)]));
  const parse = (schema: RouteDef['query'], value: unknown) => {
    const result = schema?.safeParse(value);
    if (result && !result.success) throw new Refusal(400, 'VALIDATION_FAILED');
    return result?.data;
  };
  const input = {
    params: parse(route.params, params),
    query: parse(route.query, Object.fromEntries(url.searchParams)),
    body: parse(route.body, raw),
    caller,
  };
  const result = await entry.handle(input as never);
  if (route.status === 204) return { status: 204 };
  const checked = route.response.safeParse(result);
  if (!checked.success) throw new Error(`${route.id} breaks the contract: ${checked.error.message}`);
  return { status: route.status, body: checked.data };
}
