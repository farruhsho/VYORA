import { Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { Readable } from 'node:stream';
import { Agent, request as undiciRequest, type Dispatcher } from 'undici';
import { MetricsService } from '../metrics/metrics.service';
import { SecurityEventsService } from '../security-events/security-events.service';
import { StorageService, type ObjectRef } from '../storage/storage.service';
import { isPublicAddress } from './address';

export interface SafeRequestOptions {
  method?: string;
  headers?: Record<string, string>;
  body?: string | Buffer;
  /** Exact host names, or `*.example.com` for every name below a domain. */
  allowedHosts: readonly string[];
  timeoutMs: number;
  signal?: AbortSignal;
  /** The largest answer `request` accepts. Default 5 MB. The whole answer is held in memory. */
  maxBytes?: number;
}
export interface SafeResponse {
  status: number;
  headers: Record<string, string>;
  /** At most `maxBytes`. Content for storage goes through `download`. */
  body: Buffer;
}

export class UnsafeUrlError extends Error {
  constructor(readonly reason: string) {
    super(`This address is not allowed: ${reason}`);
    this.name = 'UnsafeUrlError';
  }
}

interface Target {
  url: URL;
  address: string;
  family: 4 | 6;
}

const MAX_REDIRECTS = 3;
const MAX_BODY_BYTES = 5 * 1024 * 1024;
/** Sent to the first host only. */
const SECRET_HEADER =
  /^(authorization|cookie|proxy-authorization|x-api-key|api-key|.*(token|secret|signature).*)$/i;

/**
 * The only way to call an address that did not come from our own configuration (ARCHITECTURE section 20.3). It checks
 * every address of the host, connects to exactly the address it checked, and follows at most 3 checked redirects.
 */
@Injectable()
export class SafeHttpClient {
  constructor(
    private readonly storage: StorageService,
    private readonly security: SecurityEventsService,
    private readonly metrics: MetricsService,
  ) {}

  async request(url: string, opts: SafeRequestOptions): Promise<SafeResponse> {
    const { response, agent } = await this.open(url, opts);
    try {
      const chunks: Buffer[] = [];
      for await (const chunk of limited(response.body, opts.maxBytes ?? MAX_BODY_BYTES)) chunks.push(chunk);
      return {
        status: response.statusCode,
        headers: plainHeaders(response.headers),
        body: Buffer.concat(chunks),
      };
    } finally {
      await agent.destroy();
    }
  }

  /** Streams a file into storage without holding it in memory. */
  async download(
    url: string,
    to: ObjectRef,
    opts: SafeRequestOptions & { maxBytes: number; contentTypes: readonly string[] },
  ): Promise<{ sha256: string; sizeBytes: number; contentType: string }> {
    const { response, agent } = await this.open(url, opts);
    try {
      if (response.statusCode !== 200) throw new Error(`The download answered ${response.statusCode}`);
      const headers = plainHeaders(response.headers);
      const contentType = (headers['content-type'] ?? '').split(';')[0]!.trim().toLowerCase();
      if (!opts.contentTypes.includes(contentType))
        throw new Error(`The content type "${contentType}" is not allowed`);
      if (Number(headers['content-length'] ?? 0) > opts.maxBytes) throw new Error('The file is too large');
      const hash = createHash('sha256');
      let sizeBytes = 0;
      const body = limited(response.body, opts.maxBytes, (chunk) => {
        hash.update(chunk);
        sizeBytes += chunk.length;
      });
      await this.storage.put(to, Readable.from(body), { contentType });
      return { sha256: hash.digest('hex'), sizeBytes, contentType };
    } finally {
      await agent.destroy();
    }
  }

  private async open(
    url: string,
    opts: SafeRequestOptions,
  ): Promise<{ response: Dispatcher.ResponseData; agent: Agent }> {
    const signal = AbortSignal.any([
      AbortSignal.timeout(opts.timeoutMs),
      ...(opts.signal ? [opts.signal] : []),
    ]);
    let current = url;
    let headers = opts.headers ?? {};
    let { method = 'GET', body } = opts;
    for (let hop = 0; ; hop++) {
      const target = await this.check(current, opts.allowedHosts);
      const agent = new Agent({
        connect: {
          // No second DNS question: a name that changes its answer cannot lead us to another machine.
          lookup: (_host, options, callback) =>
            options.all
              ? callback(null, [{ address: target.address, family: target.family }])
              : callback(null, target.address, target.family),
        },
      });
      let response: Dispatcher.ResponseData;
      try {
        response = await undiciRequest(target.url, {
          dispatcher: agent,
          method: method as Dispatcher.HttpMethod,
          headers,
          body,
          signal,
          headersTimeout: opts.timeoutMs,
          bodyTimeout: opts.timeoutMs,
        });
      } catch (error) {
        await agent.destroy();
        throw error;
      }
      const { location } = plainHeaders(response.headers);
      if (![301, 302, 303, 307, 308].includes(response.statusCode) || !location) return { response, agent };
      await agent.destroy();
      if (hop >= MAX_REDIRECTS) throw this.refuse('too many redirects', current);
      const next = new URL(location, target.url);
      if (next.host !== target.url.host) {
        headers = Object.fromEntries(Object.entries(headers).filter(([name]) => !SECRET_HEADER.test(name)));
      }
      if (
        response.statusCode === 303 ||
        (response.statusCode < 303 && method !== 'GET' && method !== 'HEAD')
      ) {
        method = 'GET';
        body = undefined;
      }
      current = next.toString();
    }
  }

  private async check(raw: string, allowedHosts: readonly string[]): Promise<Target> {
    let url: URL;
    try {
      url = new URL(raw);
    } catch {
      throw this.refuse('not a URL', raw);
    }
    if (url.protocol !== 'https:') throw this.refuse('only https', raw);
    if (url.username || url.password) throw this.refuse('credentials in the address', raw);
    if (url.port !== '') throw this.refuse('only port 443', raw);
    const host = url.hostname.toLowerCase();
    if (isIP(host.replace(/^\[|\]$/g, ''))) throw this.refuse('an IP address instead of a name', raw);
    const allowed = allowedHosts.some((entry) =>
      entry.startsWith('*.') ? host.endsWith(entry.slice(1).toLowerCase()) : host === entry.toLowerCase(),
    );
    if (!allowed) throw this.refuse('the host is not on the list', raw);
    const addresses = await lookup(host, { all: true });
    if (addresses.length === 0 || addresses.some(({ address }) => !isPublicAddress(address))) {
      throw this.refuse('the name leads into a private network', raw);
    }
    const [first] = addresses;
    return { url, address: first!.address, family: first!.family as 4 | 6 };
  }

  private refuse(reason: string, url: string): UnsafeUrlError {
    let host = 'invalid';
    try {
      host = new URL(url).hostname.slice(0, 200);
    } catch {
      // Keeps "invalid".
    }
    this.metrics.count('outbound.blocked', { reason });
    this.security.record({ type: 'SSRF_BLOCKED', severity: 'HIGH', signals: { reason, host } });
    return new UnsafeUrlError(reason);
  }
}

async function* limited(
  body: Readable,
  maxBytes: number,
  onChunk: (chunk: Buffer) => void = () => undefined,
): AsyncGenerator<Buffer> {
  let total = 0;
  for await (const chunk of body as AsyncIterable<Buffer>) {
    total += chunk.length;
    if (total > maxBytes) throw new Error('The answer is too large');
    onChunk(chunk);
    yield chunk;
  }
}

function plainHeaders(headers: Record<string, string | string[] | undefined>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(headers).flatMap(([name, value]) =>
      value === undefined ? [] : [[name.toLowerCase(), Array.isArray(value) ? value.join(', ') : value]],
    ),
  );
}
