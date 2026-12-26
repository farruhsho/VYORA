// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { POST, GET } from '@/app/api/oauth/callback/route';
import { authorizationUrl, readCallback } from './oauth';

class MemoryStorage {
  private values = new Map<string, string>();
  getItem = (key: string) => this.values.get(key) ?? null;
  setItem = (key: string, value: string) => void this.values.set(key, value);
  removeItem = (key: string) => void this.values.delete(key);
}
const storageOf = () => new MemoryStorage() as unknown as Storage;
const ORIGIN = 'https://example.test';

describe('web sign-in with Google and Apple', () => {
  it('asks Google for an identity token with a nonce and a state of this tab', () => {
    const storage = storageOf();
    const url = new URL(authorizationUrl('google', 'web-client', '/en/discover', ORIGIN, storage, 1000));
    expect(url.origin + url.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(url.searchParams.get('response_type')).toBe('id_token');
    expect(url.searchParams.get('redirect_uri')).toBe(`${ORIGIN}/api/oauth/callback`);
    expect(url.searchParams.get('nonce')!.length).toBeGreaterThanOrEqual(40);
    const hash = new URLSearchParams({ id_token: 'a.b.c', state: url.searchParams.get('state')! });
    expect(readCallback(`#${hash}`, storage, 2000)).toEqual({
      ok: true,
      provider: 'google',
      next: '/en/discover',
      name: null,
      credential: { idToken: 'a.b.c', nonce: url.searchParams.get('nonce') },
    });
    // Once only.
    expect(readCallback(`#${hash}`, storage, 2000)).toEqual({ ok: false, reason: 'EXPIRED' });
  });

  it('asks Apple for a form post and keeps the code and the name of the first sign-in', () => {
    const storage = storageOf();
    const url = new URL(authorizationUrl('apple', 'com.dastovia.web', '/ru/discover', ORIGIN, storage, 0));
    expect(url.searchParams.get('response_mode')).toBe('form_post');
    const hash = new URLSearchParams({
      id_token: 'a.b.c',
      code: 'c0de',
      state: url.searchParams.get('state')!,
      user: JSON.stringify({ name: { firstName: 'Aida', lastName: 'K' }, email: 'x@privaterelay.appleid.com' }),
    });
    const result = readCallback(`#${hash}`, storage, 1);
    expect(result).toMatchObject({ ok: true, provider: 'apple', name: 'Aida K' });
    expect(result.ok && result.credential.authorizationCode).toBe('c0de');
  });

  it('refuses another state, a late answer and a cancelled one', () => {
    const storage = storageOf();
    authorizationUrl('google', 'web-client', '/en', ORIGIN, storage, 0);
    expect(readCallback('#id_token=a.b.c&state=forged', storage, 1)).toEqual({ ok: false, reason: 'INVALID' });
    const url = new URL(authorizationUrl('google', 'web-client', '/en', ORIGIN, storage, 0));
    const state = url.searchParams.get('state')!;
    expect(readCallback(`#id_token=a.b.c&state=${state}`, storage, 11 * 60_000)).toEqual({
      ok: false,
      reason: 'EXPIRED',
    });
    authorizationUrl('apple', 'id', '/en', ORIGIN, storage, 0);
    expect(readCallback('#error=user_cancelled_authorize', storage, 1)).toEqual({ ok: false, reason: 'CANCELLED' });
  });

  it('moves the answer into the fragment of the page and never keeps it', async () => {
    const body = new URLSearchParams({ id_token: 'a.b.c', code: 'x', state: 's', ignored: 'y' });
    const request = new Request(`${ORIGIN}/api/oauth/callback`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body,
    });
    const response = await POST(request as never);
    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe('/oauth-callback#id_token=a.b.c&code=x&state=s');
    const get = GET({ nextUrl: new URL(`${ORIGIN}/api/oauth/callback`) } as never);
    expect(get.headers.get('location')).toBe('/oauth-callback');
  });
});
