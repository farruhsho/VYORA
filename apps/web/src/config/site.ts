import { BRAND } from '@platform/contracts/dist/brand';

/** The public name and tagline. Only the contract defines them (D-019). */
export const SITE = { name: BRAND.name, tagline: BRAND.tagline } as const;

let warned = false;

/** Public origin for canonical URLs, hreflang and sitemaps. Server only. */
export function siteOrigin(): string {
  const value = process.env.PUBLIC_WEB_URL;
  if (!value) {
    if (!warned && process.env.NODE_ENV === 'production' && process.env.APP_KIT_BUILD !== '1') {
      warned = true;
      console.warn('[config] PUBLIC_WEB_URL is not set: canonical URLs point to localhost');
    }
    return 'http://localhost:3000';
  }
  return new URL(value).origin;
}
