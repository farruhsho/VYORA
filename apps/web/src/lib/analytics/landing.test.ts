import { beforeEach, describe, expect, it, vi } from 'vitest';
import { json, stubApi } from '../../../test/network';
import { landingOf, linkLanding, noteLanding, reportLanding, resetLanding } from './landing';

const PAGE = '/ru/series/rank-ash-4bf3rz/ep/1';
const at = (path: string) => new URL(path, 'https://site.example');

describe('where a visit came from', () => {
  it('is read from the link and the page before', () => {
    const link = at(`${PAGE}?utm_source=tiktok&utm_medium=clip&utm_campaign=clip-1&token=x`);
    expect(landingOf(link, 'https://www.tiktok.com/@somebody', 'navigate')).toEqual({
      landingPath: PAGE,
      referrerHost: 'www.tiktok.com',
      utmSource: 'tiktok',
      utmMedium: 'clip',
      utmCampaign: 'clip-1',
    });
    expect(landingOf(at('/ru'), '', undefined)).toEqual({ landingPath: '/ru' });
    expect(landingOf(at('/ru'), 'android-app://org.telegram.messenger/', 'navigate')).toMatchObject({
      referrerHost: 'org.telegram.messenger',
    });
  });
  it('is not a page of our own, a reload or "back"', () => {
    expect(landingOf(at('/ru'), 'https://site.example/ru/feed', 'navigate')).toBeNull();
    expect(landingOf(at(PAGE), '', 'reload')).toBeNull();
    expect(landingOf(at(PAGE), 'https://t.me/', 'back_forward')).toBeNull();
  });
  it('fits into the limits of the API', () => {
    const labels = landingOf(
      at(`/ru?utm_source=${'a'.repeat(100)}&utm_medium=%20`),
      'not an address',
      'navigate',
    );
    expect(labels!.utmSource).toHaveLength(64);
    expect(labels!.utmMedium).toBeUndefined();
    expect(labels!.referrerHost).toBeUndefined();
    expect(landingOf(at(`/${'a'.repeat(2000)}`), '', 'navigate')!.landingPath).toBe('/');
  });
});

describe('the report', () => {
  beforeEach(() => {
    resetLanding();
    window.history.replaceState(null, '', `${PAGE}?utm_source=tiktok`);
  });
  const landings = () => {
    const calls = stubApi(() => json(null, 204));
    return () => calls.filter(({ route }) => route === 'POST /api/v1/attribution/landings');
  };

  it('is sent once per page, with the first address, and leaves nothing in the browser', async () => {
    const sent = landings();
    noteLanding();
    window.history.replaceState(null, '', '/ru/feed');
    noteLanding();
    reportLanding();
    reportLanding();
    await vi.waitFor(() => expect(sent()).toHaveLength(1));
    const { visitId, ...visit } = sent()[0]!.body as Record<string, string>;
    expect(visit).toEqual({ landingPath: PAGE, utmSource: 'tiktok' });
    expect(visitId).toMatch(/^[0-9a-f-]{36}$/);
    const kept = JSON.stringify({ ...localStorage, ...sessionStorage }) + document.cookie;
    expect(kept).not.toContain('tiktok');
    expect(kept).not.toContain(visitId);
  });
  it('is sent once more after a yes, as the same visit, so that the server may tie it to the session', async () => {
    const sent = landings();
    noteLanding();
    reportLanding();
    await linkLanding();
    await linkLanding();
    expect(sent()).toHaveLength(2);
    expect(sent()[1]!.body).toEqual(sent()[0]!.body);
    // The next page load is another visit, and nothing connects the two.
    resetLanding();
    noteLanding();
    reportLanding();
    await vi.waitFor(() => expect(sent()).toHaveLength(3));
    const [first, , next] = sent().map(({ body }) => (body as { visitId: string }).visitId);
    expect(next).not.toBe(first);
  });
  it('disturbs nobody when it fails', async () => {
    stubApi(() => undefined);
    noteLanding();
    reportLanding();
    await expect(linkLanding()).resolves.toBeUndefined();
  });
});
