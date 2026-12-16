// @vitest-environment node
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { NextRequest } from 'next/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { GET, POST } from '@/app/api/[...path]/route';

vi.mock('next/server', async (original) => ({
  ...(await original<typeof import('next/server')>()),
  connection: async () => {},
}));

let server: Server;
let origin: string;
let seen: { url?: string; method?: string; headers: IncomingMessage['headers']; bytes: number };

beforeAll(async () => {
  server = createServer(async (request, response) => {
    let bytes = 0;
    for await (const chunk of request) bytes += (chunk as Buffer).length;
    seen = { url: request.url, method: request.method, headers: request.headers, bytes };
    if (request.url?.startsWith('/api/v1/redirect')) {
      response.writeHead(302, { Location: 'https://other.example/x' }).end();
      return;
    }
    response.writeHead(201, {
      'Content-Type': 'application/json',
      'Set-Cookie': ['a=1; HttpOnly; Path=/', 'b=2; Path=/'],
      'X-Request-Id': 'r-1',
    });
    response.end('{"ok":true}');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise((resolve) => server.close(resolve)));

const request = (path: string, init?: ConstructorParameters<typeof NextRequest>[1]) =>
  new NextRequest(`http://localhost:3000${path}`, init);

describe('/api proxy', () => {
  it('passes path, query, cookies and every Set-Cookie', async () => {
    vi.stubEnv('API_INTERNAL_URL', origin);
    const response = await GET(
      request('/api/v1/series/a%2Fb?x=1&x=2', {
        headers: { cookie: 'app_at=t', host: 'localhost:3000', connection: 'keep-alive' },
      }),
    );
    expect(seen.url).toBe('/api/v1/series/a%2Fb?x=1&x=2');
    expect(seen.headers.cookie).toBe('app_at=t');
    expect(seen.headers['x-forwarded-host']).toBe('localhost:3000');
    expect(seen.headers['x-forwarded-proto']).toBe('http');
    expect(response.status).toBe(201);
    expect(response.headers.getSetCookie()).toHaveLength(2);
    expect(response.headers.get('x-request-id')).toBe('r-1');
    expect(await response.json()).toEqual({ ok: true });
  });
  it('streams a body that is larger than the buffer of proxy.ts', async () => {
    vi.stubEnv('API_INTERNAL_URL', origin);
    const size = 12 * 1024 * 1024;
    const response = await POST(request('/api/v1/upload', { method: 'POST', body: new Uint8Array(size) }));
    expect(response.status).toBe(201);
    expect(seen.bytes).toBe(size);
  });
  it('hands a redirect to the browser instead of following it', async () => {
    vi.stubEnv('API_INTERNAL_URL', origin);
    const response = await GET(request('/api/v1/redirect'));
    expect(response.status).toBe(302);
    expect(response.headers.get('location')).toBe('https://other.example/x');
  });
  it('answers in the error format of the API when the API is down', async () => {
    vi.stubEnv('API_INTERNAL_URL', 'http://127.0.0.1:9');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const response = await GET(request('/api/v1/me'));
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ error: { code: 'SERVICE_UNAVAILABLE' } });
  });
});
