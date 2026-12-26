import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  SafeHttpClient,
  type SafeRequestOptions,
  type SafeResponse,
} from '../../../../kernel/http-client/safe-http.client';
import type { MetricsService } from '../../../../kernel/metrics/metrics.service';
import type { SecurityEventsService } from '../../../../kernel/security-events/security-events.service';
import type { StorageService } from '../../../../kernel/storage/storage.service';
import type { SellerClient } from './seller-http';

export interface SellerRequest {
  method: string;
  /** The host our code asked for. The request itself only ever reaches 127.0.0.1. */
  host: string;
  path: string;
  headers: IncomingMessage['headers'];
  json: Record<string, unknown> | null;
}
export interface SellerReply {
  status?: number;
  json?: unknown;
  body?: Buffer | string;
  headers?: Record<string, string>;
}
/** `HANG`: the request arrived and nobody answers. `RESET`: the line breaks after it arrived. */
export type SellerAnswering = (request: SellerRequest) => SellerReply | 'HANG' | 'RESET';

/**
 * The two sellers as a real HTTP server on this machine. No test reaches the internet: `request` keeps the rules of
 * `SafeHttpClient` (a refused address goes to the real one, which refuses it before it asks for its name) and sends every
 * allowed address to 127.0.0.1.
 */
export class FakeSellers implements SellerClient {
  readonly requests: SellerRequest[] = [];
  answer: SellerAnswering = () => ({ status: 500, json: { detail: 'The test gave no answer' } });
  /** Ends the wait for an answer early, so a test of a timeout is short. */
  patienceMs = 5_000;
  /** Nobody listens: the connection is refused before anything is sent. */
  isDown = false;

  private readonly guard = new SafeHttpClient(
    {} as StorageService,
    { record: () => undefined } as unknown as SecurityEventsService,
    { count: () => undefined } as unknown as MetricsService,
  );

  private constructor(
    private readonly server: Server,
    private readonly port: number,
    private readonly deadPort: number,
  ) {}

  static async open(): Promise<FakeSellers> {
    const server = createServer();
    const fake = new FakeSellers(server, await listen(server), await unusedPort());
    server.on('request', (request, response) => {
      const chunks: Buffer[] = [];
      request.on('data', (chunk: Buffer) => chunks.push(chunk));
      request.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        const seen: SellerRequest = {
          method: request.method ?? '',
          host: String(request.headers['x-fake-host'] ?? ''),
          path: request.url ?? '',
          headers: request.headers,
          json: text ? (JSON.parse(text) as Record<string, unknown>) : null,
        };
        fake.requests.push(seen);
        const reply = fake.answer(seen);
        if (reply === 'HANG') return;
        if (reply === 'RESET') {
          request.socket.destroy();
          return;
        }
        const body = reply.body ?? JSON.stringify(reply.json ?? {});
        response.writeHead(reply.status ?? 200, {
          'content-type': reply.body === undefined ? 'application/json' : 'video/mp4',
          ...reply.headers,
        });
        response.end(body);
      });
    });
    return fake;
  }

  async close(): Promise<void> {
    this.server.closeAllConnections();
    await new Promise<void>((done) => this.server.close(() => done()));
  }

  /** Forgets what was asked so far. */
  reset(): void {
    this.requests.length = 0;
    this.patienceMs = 5_000;
    this.isDown = false;
  }

  /** Requests that would have started a generation. */
  submissions(): SellerRequest[] {
    return this.requests.filter(
      ({ method, path }) => method === 'POST' && !path.endsWith('/cancel') && !path.includes('/tasks/'),
    );
  }

  async request(url: string, opts: SafeRequestOptions): Promise<SafeResponse> {
    const target = new URL(url);
    if (target.protocol !== 'https:' || target.port !== '' || !opts.allowedHosts.includes(target.hostname)) {
      return this.guard.request(url, opts);
    }
    const response = await fetch(
      `http://127.0.0.1:${this.isDown ? this.deadPort : this.port}${target.pathname}${target.search}`,
      {
        method: opts.method ?? 'GET',
        headers: { ...opts.headers, 'x-fake-host': target.hostname },
        ...(opts.body === undefined ? {} : { body: opts.body as string }),
        redirect: 'manual',
        signal: AbortSignal.timeout(Math.min(opts.timeoutMs, this.patienceMs)),
      },
    );
    const location = response.headers.get('location');
    if (response.status >= 300 && response.status < 400 && location) {
      await response.body?.cancel();
      return this.request(new URL(location, url).toString(), { ...opts, method: 'GET', body: undefined });
    }
    const body = Buffer.from(await response.arrayBuffer());
    if (body.length > (opts.maxBytes ?? 5 * 1024 * 1024)) throw new Error('The answer is too large');
    return { status: response.status, headers: Object.fromEntries(response.headers.entries()), body };
  }
}

async function listen(server: Server): Promise<number> {
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  return (server.address() as AddressInfo).port;
}

/** A port that was free a moment ago. */
async function unusedPort(): Promise<number> {
  const server = createServer();
  const port = await listen(server);
  await new Promise<void>((done) => server.close(() => done()));
  return port;
}

/** Made up for the tests, and put together here so that no scanner takes them for a real key. */
export const FAKE_FAL_KEY = ['fake', 'fal', 'key', '0123456789'].join('-');
export const FAKE_ALIBABA_KEY = ['sk', 'fake0alibaba0key0123456789'].join('-');
