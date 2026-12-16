import { connection, type NextRequest } from 'next/server';
import { apiOrigin } from '@/lib/api/server';

/**
 * Same-origin door to the API (ARCHITECTURE 23). The cookies of the API are first-party this way, and the browser needs
 * no CORS. Bodies are streamed in both directions, so uploads and server-sent events pass without buffering.
 *
 * A rewrite in next.config would fix the address of the API at build time, and proxy.ts buffers request bodies.
 */
const HOP_BY_HOP = [
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
];

function forwardedHeaders(request: NextRequest): Headers {
  const headers = new Headers(request.headers);
  for (const name of [...HOP_BY_HOP, 'host', 'content-length', 'expect']) headers.delete(name);
  // Our own page state, of no interest to the API.
  for (const name of [...headers.keys()]) if (name.startsWith('x-middleware-')) headers.delete(name);
  const host = request.headers.get('host');
  if (host && !headers.has('x-forwarded-host')) headers.set('x-forwarded-host', host);
  if (!headers.has('x-forwarded-proto')) {
    headers.set('x-forwarded-proto', request.nextUrl.protocol.replace(':', ''));
  }
  return headers;
}

async function forward(request: NextRequest): Promise<Response> {
  await connection();
  const { pathname, search } = request.nextUrl;
  // `pathname` stays encoded, so `%2F` inside an id cannot become another route.
  const target = `${apiOrigin()}${pathname}${search}`;
  const hasBody = request.method !== 'GET' && request.method !== 'HEAD';
  try {
    const answer = await fetch(target, {
      method: request.method,
      headers: forwardedHeaders(request),
      body: hasBody ? request.body : undefined,
      redirect: 'manual',
      cache: 'no-store',
      signal: request.signal,
      // Node needs this to send a stream.
      duplex: 'half',
    } as RequestInit);
    const headers = new Headers(answer.headers);
    // fetch has already decoded the body, so its old size and encoding would be wrong.
    for (const name of [...HOP_BY_HOP, 'content-encoding', 'content-length']) headers.delete(name);
    return new Response(answer.body, { status: answer.status, headers });
  } catch (error) {
    if (request.signal.aborted) return new Response(null, { status: 499 });
    console.error(`[api] ${request.method} ${pathname}: ${describe(error)}`);
    return Response.json(
      { error: { code: 'SERVICE_UNAVAILABLE', message: 'The service is temporarily unavailable' } },
      { status: 503, headers: { 'Cache-Control': 'no-store', 'Retry-After': '5' } },
    );
  }
}

function describe(error: unknown): string {
  const cause = error instanceof Error ? (error.cause as { code?: string } | undefined) : undefined;
  return cause?.code ?? (error instanceof Error ? error.message : 'unknown failure');
}

export { forward as DELETE, forward as GET, forward as PATCH, forward as POST, forward as PUT };
