import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { json, stubApi, type Call } from '../../../test/network';
import { forgetConsent } from './sender';
import { flushEvents, openAnalytics, resetAnalytics, track } from './track';

const ID = '0b9f7a4e-3c1d-4b52-9a41-6f2f4a1c9d10';
const consents = (cmpRequired: boolean, granted?: boolean) => ({
  cmpRequired,
  personalizedAds: 'NO_CONSENT',
  consents:
    granted === undefined ? [] : [{ purpose: 'ANALYTICS', granted, updatedAt: '2026-12-17T08:00:00.000Z' }],
});
const serve = (state: object) =>
  stubApi(({ route }) =>
    route.endsWith('/me/consents') ? json(state) : json({ accepted: 1, rejected: [] }, 202),
  );
const sent = (calls: Call[]) => calls.filter(({ route }) => route.endsWith('/events'));

beforeEach(() => {
  document.documentElement.lang = 'ru';
  resetAnalytics();
  forgetConsent();
  openAnalytics();
});
afterEach(() => vi.useRealTimers());

describe('optional events', () => {
  it('are not sent after a refusal', async () => {
    const calls = serve(consents(false, false));
    track('series_view', { seriesId: ID, source: 'home' });
    await flushEvents();
    expect(sent(calls)).toHaveLength(0);
  });
  it('wait for a decision where the region asks for one', async () => {
    const calls = serve(consents(true));
    track('series_view', { seriesId: ID, source: 'home' });
    await flushEvents();
    expect(sent(calls)).toHaveLength(0);
  });
  it('are not sent when the decision cannot be read', async () => {
    const calls = stubApi(({ route }) => (route.endsWith('/events') ? json({}, 202) : undefined));
    track('series_view', { seriesId: ID, source: 'home' });
    await flushEvents();
    expect(sent(calls)).toHaveLength(0);
  });
  it('go out together, with the language of the page, once they are allowed', async () => {
    vi.useFakeTimers();
    const calls = serve(consents(true, true));
    track('series_view', { seriesId: ID, source: 'home' });
    track('playback_pause', { episodeId: ID, positionS: 12 });
    await vi.advanceTimersByTimeAsync(5000);
    expect(sent(calls)).toHaveLength(1);
    expect(sent(calls)[0]!.body).toMatchObject({
      locale: 'ru',
      events: [
        { name: 'series_view', version: 1, properties: { seriesId: ID, source: 'home' } },
        { name: 'playback_pause', properties: { episodeId: ID, positionS: 12 } },
      ],
    });
  });
  it('wait until the session exists', async () => {
    resetAnalytics();
    const calls = serve(consents(false));
    track('series_view', { seriesId: ID, source: 'home' });
    await flushEvents();
    expect(calls).toHaveLength(0);
    openAnalytics();
    await flushEvents();
    expect(sent(calls)).toHaveLength(1);
  });
});
