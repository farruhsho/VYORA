import type { Metadata } from 'next';
import { SITE, siteOrigin } from '@/config/site';
import { DEFAULT_LOCALE, LOCALES, localizePath, type Locale } from '@/i18n/locales';

export interface PageSeo {
  locale: Locale;
  /** Path without the locale: `/series/x-ab12cd`. */
  path: string;
  title: string;
  description?: string;
  /**
   * False keeps the page out of search engines but lets them follow its links. Pass the answer of the index gate for
   * catalog pages (UR-10): published, reviewed by a person in this language, and not thin.
   */
  index: boolean;
  /** Locales that have this page. Only indexable versions may be listed. Default: all. */
  locales?: readonly Locale[];
  /** Absolute address and size of the picture for shared links. */
  image?: { url: string; width: number; height: number; alt: string };
  type?: 'website' | 'video.episode' | 'video.tv_show';
}

/** hreflang map. `x-default` is English (NAVIGATION 5.1). */
export function languageAlternates(
  path: string,
  locales: readonly Locale[] = LOCALES,
): Record<string, string> {
  const origin = siteOrigin();
  const entries = locales.map((locale) => [locale.code as string, `${origin}${localizePath(path, locale)}`]);
  const fallback = locales.find((locale) => locale.code === DEFAULT_LOCALE.code);
  if (fallback) entries.push(['x-default', `${origin}${localizePath(path, fallback)}`]);
  return Object.fromEntries(entries);
}

/** Metadata of one public page. Every page calls it, so none forgets the canonical address or the robots rule. */
export function pageMetadata({
  locale,
  path,
  title,
  description,
  index,
  locales,
  image,
  type = 'website',
}: PageSeo): Metadata {
  const canonical = `${siteOrigin()}${localizePath(path, locale)}`;
  return {
    title,
    description,
    alternates: { canonical, languages: index ? languageAlternates(path, locales) : undefined },
    robots: index
      ? { index: true, follow: true, googleBot: { 'max-image-preview': 'large', 'max-video-preview': -1 } }
      : { index: false, follow: true },
    openGraph: {
      type,
      title,
      description,
      url: canonical,
      siteName: SITE.name,
      locale: locale.code.replace('-', '_'),
      images: image ? [image] : undefined,
    },
    twitter: { card: image ? 'summary_large_image' : 'summary', title, description },
  };
}

/** Defaults of a root layout: "Discover · NAME". */
export function rootMetadata(): Metadata {
  return {
    metadataBase: new URL(siteOrigin()),
    applicationName: SITE.name,
    title: { default: `${SITE.name}: ${SITE.tagline}`, template: `%s · ${SITE.name}` },
    formatDetection: { telephone: false, email: false, address: false },
    appleWebApp: { title: SITE.name, statusBarStyle: 'black-translucent' },
  };
}
