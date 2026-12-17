import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiError, json, stubApi } from '../../../test/network';
import { usePlayback, type UsePlaybackOptions } from './usePlayback';

const START = Date.parse('2026-12-17T10:00:00.000Z');
const grant = (token: string, minutes: number) =>
  json({ playbackSessionId: 'p-1', token, expiresAt: new Date(Date.now() + minutes * 60_000).toISOString() });
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const start = (props: Partial<UsePlaybackOptions> = {}) =>
  renderHook((next: UsePlaybackOptions) => usePlayback(next), {
    initialProps: { episodeId: 'e-1', enabled: true, active: true, ...props },
  });

beforeEach(() => vi.useFakeTimers({ now: START }));
afterEach(() => vi.useRealTimers());

describe('usePlayback', () => {
  it('renews the same session a minute before the token ends and sends heartbeats', async () => {
    let n = 0;
    const calls = stubApi(({ route }) =>
      route.endsWith('/playback-token') ? grant(`t-${++n}`, 5) : json(null, 204),
    );
    const { result } = start();
    await pass(0);
    expect(result.current.grant?.token).toBe('t-1');
    await pass(4 * 60_000 - 1);
    expect(result.current.grant?.token).toBe('t-1');
    await pass(1);
    expect(result.current.grant?.token).toBe('t-2');
    const grants = calls.filter(({ route }) => route.endsWith('/playback-token'));
    expect(grants.map(({ body }) => (body as { playbackSessionId?: string }).playbackSessionId)).toEqual([
      undefined,
      'p-1',
    ]);
    expect(calls.filter(({ route }) => route.endsWith('/heartbeat'))).toHaveLength(8);
  });
  it('gives the reason when the episode is locked, and asks again after the unlock', async () => {
    let open = false;
    stubApi(() => (open ? grant('t', 5) : apiError('ENTITLEMENT_REQUIRED', 402)));
    const { result } = start();
    await pass(0);
    expect(result.current.grant).toBeNull();
    expect(result.current.error).toMatchObject({ code: 'ENTITLEMENT_REQUIRED' });
    open = true;
    act(() => result.current.retry());
    await pass(0);
    expect(result.current.grant?.token).toBe('t');
    expect(result.current.error).toBeNull();
  });
  it.each([
    ['503', () => apiError('SERVICE_UNAVAILABLE', 503)],
    ['429', () => apiError('RATE_LIMITED', 429)],
    ['no network', () => undefined],
  ])('keeps the video running through a short failure of the renewal: %s', async (_, failure) => {
    let up = true;
    let n = 0;
    stubApi(({ route }) =>
      !route.endsWith('/playback-token') ? json(null, 204) : up ? grant(`t-${++n}`, 2) : failure(),
    );
    const { result } = start();
    await pass(0);
    up = false;
    await pass(62_000);
    expect(result.current.grant?.token).toBe('t-1');
    expect(result.current.error).toBeNull();
    up = true;
    await pass(5000);
    expect(result.current.grant?.token).toBe('t-2');
  });
  it('stops when the renewal is refused for good', async () => {
    let open = true;
    stubApi(({ route }) =>
      !route.endsWith('/playback-token')
        ? json(null, 204)
        : open
          ? grant('t', 2)
          : apiError('ENTITLEMENT_REQUIRED', 403),
    );
    const { result } = start();
    await pass(0);
    open = false;
    await pass(62_000);
    expect(result.current.grant).toBeNull();
    expect(result.current.error).toMatchObject({ code: 'ENTITLEMENT_REQUIRED' });
  });
  it('sends the last position and ends the session when the person swipes away', async () => {
    const calls = stubApi(({ route }) =>
      route.endsWith('/playback-token')
        ? grant('t', 5)
        : json({ accepted: 1, rejected: [], autoUnlocks: [] }),
    );
    const { result, rerender } = start();
    await pass(0);
    act(() => result.current.report({ positionMs: 9000, watchedMs: 9000, final: false }));
    rerender({ episodeId: 'e-1', enabled: false, active: false });
    await pass(0);
    const last = calls.slice(1).map(({ route, init }) => [route.split('/').pop(), init.keepalive]);
    expect(last).toContainEqual(['end', true]);
    expect(last).toHaveLength(2);
    expect(result.current.grant).toBeNull();
  });
});
