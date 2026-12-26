/**
 * Calls to a paid seller (D-045). Every call goes through `SafeHttpClient`: https only, only the hosts that are given, and
 * the address that was checked. What matters most here is whether a request may have arrived: a submission that may have
 * arrived is never sent again, because it may already cost money.
 */
import { UnsafeUrlError, type SafeHttpClient } from '../../../../kernel/http-client/safe-http.client';
import { ProviderError } from '../adapter.types';

export type SellerClient = Pick<SafeHttpClient, 'request'>;

export interface SellerCall {
  method: 'GET' | 'POST' | 'PUT';
  url: string;
  /** The only host this call may reach. */
  host: string;
  headers: Record<string, string>;
  json?: unknown;
  timeoutMs: number;
}

export interface SellerAnswer {
  status: number;
  ok: boolean;
  /** Parsed body, or an empty object when the body is not a JSON object. */
  json: Record<string, unknown>;
}

/** Nothing was sent: no connection, no name, or no trust in the certificate. */
const NOT_SENT = new Set([
  'ECONNREFUSED',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'ENETDOWN',
  'EADDRNOTAVAIL',
  'UND_ERR_CONNECT_TIMEOUT',
  'DEPTH_ZERO_SELF_SIGNED_CERT',
  'SELF_SIGNED_CERT_IN_CHAIN',
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
  'UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
  'ERR_TLS_CERT_ALTNAME_INVALID',
  'CERT_HAS_EXPIRED',
  'CERT_NOT_YET_VALID',
]);

/** The reason `SafeHttpClient` gives before it connects. */
const PRIVATE_NETWORK = 'the name leads into a private network';

/**
 * One call. An HTTP answer of any status comes back; a call without an answer throws a `ProviderError`: TRANSIENT when
 * nothing was sent, UNKNOWN_STATE (`mayHaveBeenAccepted`) when it may have arrived.
 */
export async function callSeller(client: SellerClient, call: SellerCall): Promise<SellerAnswer> {
  let status: number;
  let text: string;
  try {
    const response = await client.request(call.url, {
      method: call.method,
      headers: {
        accept: 'application/json',
        ...(call.json === undefined ? {} : { 'content-type': 'application/json' }),
        ...call.headers,
      },
      ...(call.json === undefined ? {} : { body: JSON.stringify(call.json) }),
      allowedHosts: [call.host],
      timeoutMs: call.timeoutMs,
    });
    status = response.status;
    text = response.body.toString('utf8');
  } catch (error) {
    throw transportError(error, call.host);
  }
  return { status, ok: status >= 200 && status < 300, json: objectOf(text) };
}

export function transportError(error: unknown, host: string): ProviderError {
  // Our own address is always on the list, so any other refusal is about a redirect: the seller has the request by then.
  if (error instanceof UnsafeUrlError && error.reason !== PRIVATE_NETWORK) {
    return new ProviderError('UNKNOWN_STATE', `${host}: redirect refused (${error.reason})`, {
      mayHaveBeenAccepted: true,
    });
  }
  if (error instanceof UnsafeUrlError) {
    return new ProviderError('TRANSIENT', `${host}: ${error.message}`, {
      userText: 'Адрес продавца не прошёл проверку безопасности. Ничего не отправлено, деньги не списаны',
    });
  }
  const code = codeOf(error);
  if (code && NOT_SENT.has(code)) {
    return new ProviderError('TRANSIENT', `${host}: ${code}`, {
      userText: 'Нет связи с продавцом. Ничего не отправлено, деньги не списаны',
    });
  }
  const what = code ?? (error instanceof Error ? error.name : 'unknown error');
  return new ProviderError('UNKNOWN_STATE', `${host}: no answer (${what})`, { mayHaveBeenAccepted: true });
}

function codeOf(error: unknown): string | undefined {
  let current: unknown = error;
  for (let depth = 0; depth < 4 && current && typeof current === 'object'; depth++) {
    const { code, cause, errors } = current as { code?: unknown; cause?: unknown; errors?: unknown[] };
    if (typeof code === 'string') return code;
    current = cause ?? errors?.[0];
  }
  return undefined;
}

function objectOf(text: string): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(text);
    return value !== null && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

export const textOf = (value: unknown): string | null =>
  typeof value === 'string' && value !== '' ? value : null;
export const recordOf = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
/** Milliseconds of a number of seconds, or null. */
export const millisecondsOf = (seconds: unknown): number | null =>
  typeof seconds === 'number' && Number.isFinite(seconds) && seconds > 0 ? Math.round(seconds * 1000) : null;
