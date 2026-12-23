import { COOKIES } from '@platform/contracts/dist/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiError, json, stubApi } from '../../../test/network';
import { readSession } from './server';

/** What a browser really sends with a page: the refresh cookie belongs to `/api/v1/auth` and is never in it. */
const sent = new Map<string, { value: string }>();
vi.mock('next/headers', () => ({ cookies: async () => sent, headers: async () => new Headers() }));

describe('readSession', () => {
  beforeEach(() => sent.clear());

  it('is anonymous without a session, and asks the API nothing', async () => {
    const calls = stubApi(() => undefined);
    expect(await readSession()).toEqual({ status: 'anonymous' });
    expect(calls).toHaveLength(0);
  });

  it('is expired, not signed out, when the token ran out after a pause', async () => {
    sent.set(COOKIES.accessToken, { value: 'old' });
    stubApi(() => apiError('TOKEN_EXPIRED', 401));
    expect(await readSession()).toEqual({ status: 'expired' });
  });

  it('knows the person, and keeps an outage apart from a sign-out', async () => {
    sent.set(COOKIES.accessToken, { value: 'good' });
    stubApi(() => json({ id: 'u' }));
    expect(await readSession()).toMatchObject({ status: 'user' });
    stubApi(() => apiError('SERVICE_UNAVAILABLE', 503));
    expect(await readSession()).toMatchObject({ status: 'unavailable' });
  });
});
