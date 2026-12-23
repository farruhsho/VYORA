// @vitest-environment node
import { COOKIES } from '@platform/contracts/dist/common';
import { NextRequest } from 'next/server';
import { describe, expect, it } from 'vitest';
import { config, proxy } from './proxy';

const call = (path: string, headers: Record<string, string> = {}) =>
  proxy(new NextRequest(`http://localhost:3000${path}`, { headers }));
const target = (response: Response) =>
  response.headers.get('location')?.replace('http://localhost:3000', '') ?? null;

describe('proxy', () => {
  it('adds the language once and keeps the query', () => {
    const response = call('/discover?x=1', { 'accept-language': 'ru' });
    expect(response.status).toBe(307);
    expect(target(response)).toBe('/ru/discover?x=1');
    expect(response.headers.get('vary')).toContain('Accept-Language');
    expect(target(call('/discover', { 'accept-language': 'ru', cookie: 'app_locale=ar' }))).toBe(
      '/ar/discover',
    );
  });
  it('never sends a localized address to another language', () => {
    expect(target(call('/en/discover', { 'accept-language': 'ru', cookie: 'app_locale=ar' }))).toBeNull();
  });
  it.each(['/admin/audit?result=DENIED', '/studio', '/ru/settings/security'])(
    'sends a visitor without a session from %s to the sign-in page',
    (path) => {
      const response = call(path, { cookie: 'app_locale=ru' });
      expect(target(response)).toBe(`/ru/login?next=${encodeURIComponent(path)}`);
      expect(target(call(path, { cookie: `${COOKIES.refreshToken}=x` }))).toBeNull();
    },
  );
  it('gives every document its own nonce, in the page and in the header', () => {
    const [a, b] = [call('/en'), call('/en')].map((r) => r.headers.get('content-security-policy')!);
    const nonce = /'nonce-([^']+)'/.exec(a!)![1]!;
    expect(atob(nonce)).toHaveLength(16);
    expect(b).not.toContain(nonce);
    expect(call('/en').headers.get('x-middleware-request-x-app-path')).toBe('/en');
  });
  it('sends the opener policy only where a browser obeys it: https and this computer', () => {
    const policy = (address: string, headers: Record<string, string> = {}) =>
      proxy(new NextRequest(`${address}/en`, { headers })).headers.get('cross-origin-opener-policy');
    const set = 'same-origin-allow-popups';
    expect(policy('https://dastovia.example')).toBe(set);
    expect(policy('http://10.0.0.5:3000', { 'x-forwarded-proto': 'https' })).toBe(set);
    for (const own of ['http://localhost:3000', 'http://127.0.0.1:3000', 'http://[::1]:3000'])
      expect(policy(own)).toBe(set);
    expect(policy('http://192.168.1.20:3000')).toBeNull();
    expect(policy('http://localhost.example.com')).toBeNull();
  });
  it('runs for documents only', () => {
    const pattern = new RegExp(`^${config.matcher[0]}$`);
    for (const path of ['/', '/ru', '/admin/audit', '/apiary', '/series/x-4bf3rz', '/ru/search'])
      expect(pattern.test(path)).toBe(true);
    for (const path of [
      '/api/v1/me',
      '/_next/static/x.js',
      '/icons/icon-192.png',
      '/go/abc',
      '/s/4bf3rz/1',
      '/.well-known/apple-app-site-association',
      '/app-ads.txt',
    ]) {
      expect(pattern.test(path)).toBe(false);
    }
  });
});
