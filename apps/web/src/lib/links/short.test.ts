// @vitest-environment node
import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { installNetwork, json, stubApi } from '../../../test/network';
import { clipLabel, clipLink, shortIdOf } from './short';

vi.mock('next/server', async (load) => ({
  ...(await load<typeof import('next/server')>()),
  connection: async () => {},
}));

// Pages and routes of the server are tested without a browser, and never against a real API.
installNetwork();

describe('a link for a clip', () => {
  it('is short, names the title by its id and says where it was posted', () => {
    expect(shortIdOf('ранг-пепел-4bf3rz')).toBe('4bf3rz');
    expect(shortIdOf('4bf3rz')).toBe('4bf3rz');
    // No i, l, o and u: people confuse them.
    expect(shortIdOf('ранг-пепел')).toBeNull();
    const link = { origin: 'https://x.example', shortId: '4bf3rz', episode: 2, place: 'tiktok' } as const;
    expect(clipLink({ ...link, clip: ' Клип №1: Лестница! ' })).toBe(
      `https://x.example/s/4bf3rz/2?utm_source=tiktok&utm_medium=clip&utm_campaign=${encodeURIComponent('клип-1-лестница')}`,
    );
    expect(clipLink({ ...link, clip: '' })).toBe(
      'https://x.example/s/4bf3rz/2?utm_source=tiktok&utm_medium=clip',
    );
    expect(clipLabel('a'.repeat(100))).toHaveLength(64);
  });
});

describe('/s/{id}/{episode}', () => {
  const slugs: Record<string, string> = { 'en-US': 'rank-ash-4bf3rz', ru: 'ранг-пепел-4bf3rz' };
  let asked: (string | null)[];
  beforeEach(() => {
    asked = [];
    stubApi(({ route }) => {
      const url = new URL(route.split(' ')[1]!);
      const locale = url.searchParams.get('locale')!;
      asked.push(locale);
      if (!url.pathname.endsWith('/series/4bf3rz'))
        return json({ error: { code: 'NOT_FOUND', message: 'x' } }, 404);
      return json({ slug: slugs[locale] ?? slugs['en-US'], originalLanguage: 'ru' });
    });
  });
  const open = async (path: string, headers: Record<string, string> = {}) => {
    const { GET } = await import('@/app/s/[code]/[[...number]]/route');
    const [, , code, ...number] = path.split('?')[0]!.split('/');
    const response = await GET(new NextRequest(`http://localhost:3000${path}`, { headers }), {
      params: Promise.resolve({ code: code!, number }),
    });
    expect(response.status).toBe(307);
    return response.headers.get('location');
  };
  const ru = `/ru/series/${encodeURIComponent('ранг-пепел')}-4bf3rz`;

  it('opens the episode in the language of the visitor and keeps the labels', async () => {
    const labels = '?utm_source=tiktok&utm_medium=clip&utm_campaign=clip-1';
    expect(await open(`/s/4bf3rz/2${labels}`, { 'accept-language': 'ru-RU,ru;q=0.9' })).toBe(
      `${ru}/ep/2${labels}`,
    );
    expect(await open('/s/4bf3rz/2', { 'accept-language': 'en' })).toBe('/en/series/rank-ash-4bf3rz/ep/2');
    // The language chosen on the site wins.
    expect(await open('/s/4bf3rz/2', { 'accept-language': 'en', cookie: 'app_locale=ru' })).toBe(
      `${ru}/ep/2`,
    );
    expect(asked).toEqual(['ru', 'en-US', 'ru']);
  });
  it('shows a messenger the original language', async () => {
    expect(await open('/s/4bf3rz/1')).toBe(`${ru}/ep/1`);
  });
  it('opens the first episode without a number', async () => {
    expect(await open('/s/4bf3rz', { 'accept-language': 'ru' })).toBe(`${ru}/ep/1`);
    expect(await open('/s/4bf3rz/x', { 'accept-language': 'ru' })).toBe(`${ru}/ep/1`);
  });
  it('leads to the page that explains it when nobody knows the title, and never off this site', async () => {
    expect(await open('/s/zzzzzz/3', { 'accept-language': 'ru' })).toBe('/ru/series/zzzzzz/ep/3');
    expect(await open('/s/%2F%2Fevil.example/3', { 'accept-language': 'ru' })).toMatch(/^\/ru\/series\/%/);
  });
});
