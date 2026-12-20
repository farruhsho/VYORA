// @vitest-environment node
import { BRAND } from '@platform/contracts/dist/brand';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import robots from '@/app/robots';
import sitemap from '@/app/sitemap';
import { localeFromSegment, LOCALES, splitLocale } from '@/i18n/locales';
import { catalogMetadata, locationOf } from './catalogPage';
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
    { url: 'https://media.example.com/p.webp', width: 720, height: 1280, alt: 'The letter' },
  ]);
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
    allow: '/',
    disallow: expect.arrayContaining(['/studio', '/admin', '/api/']),
  });
  expect(map).toBe('https://www.example.com/sitemap.xml');
});

it('the sitemap lists every language of the public pages and no other page', async () => {
  const urls = (await sitemap()).map(({ url }) => url);
  const paths = new Set(urls.map((url) => splitLocale(new URL(url).pathname).path));
  expect([...paths]).toEqual(['/discover', '/discover/trending', '/discover/explore']);
  expect(urls).toHaveLength(LOCALES.length * paths.size);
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
