// @vitest-environment node
import type { CatalogImage } from '@platform/contracts';
import { BRAND } from '@platform/contracts/dist/brand';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import robots from '@/app/robots';
import sitemap from '@/app/sitemap';
import { localeFromSegment, LOCALES, splitLocale } from '@/i18n/locales';
import {
  catalogMetadata,
  locationOf,
  previewLine,
  previewPicture,
  requireSlug,
  type SearchParams,
} from './catalogPage';
import { serializeJsonLd } from './JsonLd';
import { pageMetadata, rootMetadata } from './metadata';

vi.mock('next/server', () => ({ connection: async () => {} }));
beforeEach(() => vi.stubEnv('PUBLIC_WEB_URL', 'https://www.example.com'));
const ru = localeFromSegment('ru')!;

describe('pageMetadata', () => {
  it('has a canonical address and every language version', () => {
    const {
      alternates,
      robots: rule,
      openGraph,
    } = pageMetadata({ locale: ru, path: '/discover', title: 'T', index: true });
    expect(alternates?.canonical).toBe('https://www.example.com/ru/discover');
    const languages = alternates!.languages as Record<string, string>;
    expect(Object.keys(languages)).toHaveLength(LOCALES.length + 1);
    expect(languages).toMatchObject({
      ru: 'https://www.example.com/ru/discover',
      'x-default': 'https://www.example.com/en/discover',
    });
    expect(rule).toMatchObject({ index: true });
    expect(openGraph).toMatchObject({ locale: 'ru', siteName: BRAND.name });
  });
  it('keeps a page that did not pass the index gate out of search', () => {
    const page = pageMetadata({ locale: ru, path: '/x', title: 'T', index: false });
    expect(page.robots).toEqual({ index: false, follow: true });
    expect(page.alternates?.languages).toBeUndefined();
  });
  it('adds the public name once', () => {
    expect(rootMetadata().title).toMatchObject({ template: `%s · ${BRAND.name}` });
  });
});

it('keeps catalog pages out of search until the index gate can pass them, with their own address', () => {
  const page = catalogMetadata({
    locale: ru,
    path: '/series/the-letter-ab12cd',
    title: 'The letter',
    description: null,
    image: { url: 'https://media.example.com/p.webp', width: 720, height: 1280, dominantColor: null },
  });
  expect(page.robots).toEqual({ index: false, follow: true });
  expect(page.alternates?.canonical).toBe('https://www.example.com/ru/series/the-letter-ab12cd');
  expect(page.openGraph?.images).toEqual([
    {
      url: 'https://www.example.com/_next/image?url=https%3A%2F%2Fmedia.example.com%2Fp.webp&w=1200&q=75',
      width: 720,
      height: 1280,
      alt: 'The letter',
    },
  ]);
});

describe('the preview card of a shared link', () => {
  const picture = (name: string, width: number | null, height: number | null) =>
    ({ url: `https://m.example/${name}.webp`, width, height, dominantColor: null }) as CatalogImage;
  it('prefers a wide picture and never promises a larger one than there is', () => {
    const tall = picture('frame', 720, 1280);
    const wide = picture('cover', 720, 405);
    expect(previewPicture(tall, wide, null)).toMatchObject({ width: 720, height: 405 });
    expect(previewPicture(tall, wide)?.url).toContain(encodeURIComponent('/cover.webp'));
    expect(previewPicture(picture('large', 1920, 1080))).toMatchObject({ width: 1200, height: 675 });
    expect(previewPicture(undefined, tall)).toMatchObject({ width: 720, height: 1280 });
    expect(previewPicture(null, picture('unknown', null, null))).toBeUndefined();
  });
  it('has one short line, cut between words', () => {
    expect(previewLine('  Она\nвернулась. ')).toBe('Она вернулась.');
    expect(previewLine(null)).toBeUndefined();
    const long = previewLine('Слово, '.repeat(60))!;
    expect(long.length).toBeLessThanOrEqual(160);
    expect(long).toMatch(/Слово…$/);
  });
});

it('an old address leads to the current one with the labels of the link', () => {
  const go = (asked: string, query?: SearchParams) => {
    try {
      requireSlug(asked, 'ранг-пепел-4bf3rz', ru, '/series/ранг-пепел-4bf3rz/ep/2', query);
      return null;
    } catch (error) {
      return (error as Error).message.replace('NEXT_REDIRECT ', '');
    }
  };
  const page = `/ru/series/${encodeURIComponent('ранг-пепел')}-4bf3rz/ep/2`;
  expect(go('4bf3rz', { utm_source: 'tiktok', utm_campaign: 'клип 1', a: ['1', '2'], b: undefined })).toBe(
    `${page}?utm_source=tiktok&utm_campaign=%D0%BA%D0%BB%D0%B8%D0%BF+1&a=1&a=2`,
  );
  expect(go('4bf3rz')).toBe(page);
  expect(go(encodeURIComponent('ранг-пепел-4bf3rz'), { utm_source: 'tiktok' })).toBeNull();
});

it('JSON-LD cannot leave its script block', () => {
  expect(serializeJsonLd({ '@type': 'TVSeries', name: '</script><script>alert(1)' })).not.toContain('<');
});

it('robots.txt opens the site in production only', async () => {
  vi.stubEnv('APP_ENV_LABEL', 'STAGING');
  expect(await robots()).toEqual({ rules: { userAgent: '*', disallow: '/' } });
  vi.stubEnv('APP_ENV_LABEL', 'PRODUCTION');
  const { rules, sitemap: map } = await robots();
  expect(rules).toMatchObject({
    allow: expect.arrayContaining(['/', '/*/account-deletion', '/*/support']),
    disallow: expect.arrayContaining(['/studio', '/admin', '/api/']),
  });
  expect(map).toBe('https://www.example.com/sitemap.xml');
});

it('the sitemap lists every language of the public pages and no other page', async () => {
  const urls = (await sitemap()).map(({ url }) => url);
  const paths = new Set(urls.map((url) => splitLocale(new URL(url).pathname).path));
  expect([...paths]).toEqual([
    '/discover',
    '/discover/trending',
    '/discover/explore',
    '/account-deletion',
    '/support',
  ]);
  // The two pages that the stores link to have a Russian and an English text only.
  expect(urls).toHaveLength(LOCALES.length * 3 + 2 * 2);
  expect(urls.filter((url) => /admin|studio|login|settings/.test(url))).toEqual([]);
});

describe('locationOf', () => {
  it('encodes a Cyrillic slug for the Location header and leaves an encoded one alone', () => {
    const path = '/ru/series/демо-имя-в-завещании-vaev5m';
    const encoded =
      '/ru/series/%D0%B4%D0%B5%D0%BC%D0%BE-%D0%B8%D0%BC%D1%8F-%D0%B2-%D0%B7%D0%B0%D0%B2%D0%B5%D1%89%D0%B0%D0%BD%D0%B8%D0%B8-vaev5m';
    expect(locationOf(path)).toBe(encoded);
    expect(locationOf(encoded)).toBe(encoded);
    expect(locationOf('/en/series/rank-ash/ep/2?from=feed')).toBe('/en/series/rank-ash/ep/2?from=feed');
    expect(() => new Headers({ location: locationOf(path) })).not.toThrow();
  });
});
