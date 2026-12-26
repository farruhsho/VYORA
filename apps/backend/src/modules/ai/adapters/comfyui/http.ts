/**
 * A small, patient HTTP client for the ComfyUI API (spec 9.6). Lessons of the lab (vyora-lab e01/work/dp_wan.py): ComfyUI
 * can take minutes to answer a status call while a sampling job pushes the host into swap, so status calls wait up to
 * 240 s; and a request that timed out after it was sent may have been accepted, so callers must never resend /prompt.
 *
 * Transport failures throw `HttpFailure`; any HTTP status comes back as a response (the caller maps it).
 */

export type HttpFailureKind =
  /** Nothing was sent: the connection was refused or the host is unknown. Safe to retry. */
  | 'refused'
  /** The deadline passed after the request may have been sent. */
  | 'timeout'
  /** Another transport error (reset, broken socket): the request may have been sent. */
  | 'network';

export class HttpFailure extends Error {
  constructor(
    readonly kind: HttpFailureKind,
    message: string,
    readonly code?: string,
  ) {
    super(message);
    this.name = 'HttpFailure';
  }

  /** True when the server may have received the request. */
  get maybeSent(): boolean {
    return this.kind !== 'refused';
  }
}

export interface HttpResponse {
  status: number;
  ok: boolean;
  text: string;
  /** Parsed JSON body, or undefined when the body is not JSON. */
  json: unknown;
}

export interface RequestOptions {
  method?: 'GET' | 'POST';
  json?: unknown;
  form?: FormData;
  timeoutMs: number;
}

const NOT_SENT = new Set([
  'ECONNREFUSED',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'EADDRNOTAVAIL',
]);

function causeCode(error: unknown): string | undefined {
  let e: unknown = error;
  for (let i = 0; i < 4 && e && typeof e === 'object'; i++) {
    const code = (e as { code?: unknown }).code;
    if (typeof code === 'string') return code;
    e = (e as { cause?: unknown }).cause;
  }
  return undefined;
}

export function classifyTransportError(error: unknown, url: string, timeoutMs: number): HttpFailure {
  const name = (error as { name?: string } | null)?.name;
  if (name === 'TimeoutError' || name === 'AbortError') {
    return new HttpFailure('timeout', `no answer from ${url} within ${Math.round(timeoutMs / 1000)} s`);
  }
  const code = causeCode(error);
  if (code === 'UND_ERR_HEADERS_TIMEOUT' || code === 'UND_ERR_BODY_TIMEOUT') {
    return new HttpFailure('timeout', `no answer from ${url} (${code})`, code);
  }
  if (code && NOT_SENT.has(code)) return new HttpFailure('refused', `${url}: ${code}`, code);
  const message = error instanceof Error ? error.message : String(error);
  return new HttpFailure('network', `${url}: ${code ?? message}`, code);
}

/** Joins the base URL (with or without a path or a trailing slash) and an API path. */
export function joinUrl(base: string, path: string): string {
  return `${base.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`;
}

export async function request(base: string, path: string, opts: RequestOptions): Promise<HttpResponse> {
  const url = joinUrl(base, path);
  const headers: Record<string, string> = {};
  let body: string | FormData | undefined;
  if (opts.json !== undefined) {
    headers['content-type'] = 'application/json';
    body = JSON.stringify(opts.json);
  } else if (opts.form) {
    body = opts.form;
  }
  let res: Response;
  let text: string;
  try {
    res = await fetch(url, {
      method: opts.method ?? (body === undefined ? 'GET' : 'POST'),
      headers,
      body,
      signal: AbortSignal.timeout(opts.timeoutMs),
      redirect: 'error',
    });
    text = await res.text();
  } catch (error) {
    throw classifyTransportError(error, url, opts.timeoutMs);
  }
  let json: unknown;
  try {
    json = text ? JSON.parse(text) : undefined;
  } catch {
    json = undefined;
  }
  return { status: res.status, ok: res.ok, text, json };
}
