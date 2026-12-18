import { COOKIES, HEADERS } from '@platform/contracts/dist/common';
import { usersRoutes } from '@platform/contracts/dist/routes/users.routes';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createTranslator } from '@/i18n/translator';
import { resolveMessages } from '@/i18n/resolve';
import { onSessionEnd } from '@/lib/session/events';
import { apiError, json, stubApi } from '../../../test/network';
import { apiFor, installId } from './client';
import { ApiError, describeError, fieldErrors, isTransient } from './errors';

const api = apiFor({ users: usersRoutes });
const revoke = (sessionId: string) => api.users.revokeSession({ params: { sessionId } });

/** An API whose access cookie has run out. `refresh` answers the attempt to get a new one. */
function expiredSession(refresh: () => Response | undefined) {
  let valid = false;
  return stubApi(({ route }) => {
    if (!route.endsWith('/auth/refresh')) return valid ? json(null, 204) : apiError('TOKEN_EXPIRED', 401);
    const response = refresh();
    valid = response?.ok ?? false;
    return response;
  });
}

beforeEach(() => {
  localStorage.clear();
  document.cookie = `${COOKIES.csrfToken}=csrf%3D1; Path=/`;
});

describe('browser client', () => {
  it('refreshes once for several calls and repeats each of them', async () => {
    const calls = expiredSession(() => json({}));
    await Promise.all([revoke('a'), revoke('b'), revoke('c')]);
    expect(calls.filter(({ route }) => route.endsWith('/auth/refresh'))).toHaveLength(1);
    expect(calls).toHaveLength(7);
    expect(calls.at(-1)!.headers.get(HEADERS.csrfToken)).toBe('csrf=1');
    expect(calls.at(-1)!.headers.get(HEADERS.clientPlatform)).toBe('WEB');
  });
  it('names this browser with one install id on every call, also when the storage is cleared', async () => {
    const calls = stubApi(() => json(null, 204));
    await revoke('a');
    await revoke('b');
    const sent = calls.map(({ headers }) => headers.get(HEADERS.installId));
    expect(sent[0]).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(sent[1]).toBe(sent[0]);
    expect(localStorage.getItem('app_install_id')).toBe(sent[0]);
    localStorage.setItem('app_install_id', 'stored-in-another-tab');
    expect(installId()).toBe('stored-in-another-tab');
    localStorage.clear();
    expect(installId()).toBe(sent[0]);
  });
  it.each([
    ['503', () => apiError('SERVICE_UNAVAILABLE', 503), 503],
    ['429', () => apiError('RATE_LIMITED', 429), 429],
    ['no network', () => undefined, 0],
  ])('keeps the session when the refresh fails for a moment: %s', async (_, answer, status) => {
    const ended = vi.fn();
    const stop = onSessionEnd(ended);
    expiredSession(answer);
    // The caller gets the reason itself, so it knows that a later try can succeed.
    await expect(revoke('a')).rejects.toMatchObject({ status });
    expect(ended).not.toHaveBeenCalled();
    expiredSession(() => json({}));
    await expect(revoke('a')).resolves.toBeUndefined();
    stop();
  });
  it('ends the session when the refresh token is refused, and only then', async () => {
    const ended = vi.fn();
    const stop = onSessionEnd(ended);
    expiredSession(() => apiError('REFRESH_TOKEN_INVALID', 401));
    await expect(revoke('a')).rejects.toThrow(ApiError);
    expect(ended).toHaveBeenCalledTimes(1);
    stop();
  });
});

describe('error texts', () => {
  const t = createTranslator('en-US', resolveMessages('en-US', ['errors', 'common']));
  const error = (init: Partial<ConstructorParameters<typeof ApiError>[0]>) =>
    new ApiError({ status: 400, code: 'NOT_FOUND', message: 'developer text', routeId: 'x', ...init });

  it('never shows the developer text', () => {
    expect(describeError(t, error({})).message).toBe(t('errors.NOT_FOUND'));
    const unknown = describeError(t, error({ code: 'BRAND_NEW', requestId: 'r-9' }));
    expect(unknown).toEqual({ message: t('errors.UNKNOWN'), reference: 'Reference r-9' });
    expect(describeError(t, new TypeError('boom')).message).toBe(t('errors.UNKNOWN'));
  });
  it('says how long to wait', () => {
    expect(
      describeError(t, error({ code: 'RATE_LIMITED', status: 429, retryAfterSeconds: 120 })).message,
    ).toMatch(/in 2 minutes/);
  });
  it('maps validation details to fields', () => {
    const details = [{ path: 'address.city', code: 'too_small', message: 'x' }];
    expect(fieldErrors(error({ code: 'VALIDATION_FAILED', details }))).toEqual({
      'address.city': 'too_small',
    });
  });
  it('repeats only what can succeed', () => {
    expect(isTransient(error({ status: 503 }))).toBe(true);
    expect(isTransient(error({ status: 0, code: 'NETWORK_ERROR' }))).toBe(true);
    expect(isTransient(error({ status: 409 }))).toBe(false);
  });
});
