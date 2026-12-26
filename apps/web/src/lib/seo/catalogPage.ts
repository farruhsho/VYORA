import type { CatalogImage } from '@platform/contracts';
import type { Metadata } from 'next';
import { notFound, permanentRedirect } from 'next/navigation';
import { localizePath, type Locale } from '@/i18n/locales';
import { siteOrigin } from '@/config/site';
import { ApiError } from '@/lib/api/errors';
import { pageMetadata } from './metadata';

/** Runs a public catalog call. An address nobody has, or a title that was taken down, is a "not found" page. */
export async function orNotFound<T>(load: Promise<T>): Promise<T> {
  try {
    return await load;
  } catch (error) {
    // 400: the address cannot belong to anything, for example a slug with a forbidden sign.
    if (error instanceof ApiError && [400, 404, 410, 422].includes(error.status)) notFound();
    throw error;
  }
}

export type SearchParams = Record<string, string | string[] | undefined>;

/**
 * One address per page: an old slug leads to the current one for good (NAVIGATION 5.1). The query goes along: it holds
 * the labels of the link (`utm_source` ...), and without them nobody knows which clip brought the visitor.
 */
export function requireSlug(
  asked: string,
  current: string,
  locale: Locale,
  path: string,
  query: SearchParams = {},
): void {
  if (safeDecode(asked) !== current)
    permanentRedirect(locationOf(localizePath(path, locale)) + queryString(query));
}

function queryString(query: SearchParams): string {
  const params = new URLSearchParams(
    Object.entries(query).flatMap(([name, value]) =>
      [value ?? []].flat().map((item): [string, string] => [name, item]),
    ),
  );
  return params.size > 0 ? `?${params}` : '';
}

/**
 * A path for a redirect. Slugs of titles can be Cyrillic or another script, and the Location header takes only ASCII:
 * an unencoded slug made `/ru/series/<latin slug>` answer 500 (ERR_INVALID_CHAR) instead of leading to the Russian one.
 */
export function locationOf(path: string): string {
  return encodeURI(safeDecodeUri(path));
}
const safeDecodeUri = (value: string): string => {
  try {
    return decodeURI(value);
  } catch {
    return value;
  }
};
const safeDecode = (value: string): string => {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
};

const LINE_LENGTH = 160;
const CARD_WIDTH = 1200;

/** Messengers show one or two lines under the title. The cut is between words. */
export function previewLine(text: string | null | undefined): string | undefined {
  const line = text?.replace(/\s+/g, ' ').trim();
  if (!line || line.length <= LINE_LENGTH) return line || undefined;
  const cut = line.slice(0, LINE_LENGTH);
  return `${cut.slice(0, cut.lastIndexOf(' ') > 80 ? cut.lastIndexOf(' ') : LINE_LENGTH).replace(/[\s.,;:–—-]+$/, '')}…`;
}

/**
 * Picture of the preview card. Cards are wide, so a wide picture wins over a tall one, which every messenger crops in its
 * own way. The address goes through the image server of this site: whoever does not ask for WebP gets a JPEG there, and
 * not every messenger shows WebP.
 */
export function previewPicture(...pictures: readonly (CatalogImage | null | undefined)[]) {
  const usable = pictures.flatMap((picture) =>
    picture?.width && picture.height
      ? [{ url: picture.url, width: picture.width, height: picture.height }]
      : [],
  );
  const picture = usable.find(({ width, height }) => width > height) ?? usable[0];
  if (!picture) return undefined;
  // One of the widths Next.js serves. It never makes a picture larger than it is.
  const width = Math.min(picture.width, CARD_WIDTH);
  return {
    url: `${siteOrigin()}/_next/image?url=${encodeURIComponent(picture.url)}&w=${CARD_WIDTH}&q=75`,
    width,
    height: Math.round((picture.height * width) / picture.width),
  };
}

/**
 * Metadata of a catalog page: series, episode, genre, collection, language. Such a page may only be indexed after the
 * index gate has passed it (UR-10: published, reviewed by a person in this language, not thin). The gate is
 * `seo.getPublicPage` of plan W5-3 and not bound yet, so every catalog page stays `noindex,follow` until W5-3 connects
 * it here: an unchecked page must never be found by accident.
 */
export function catalogMetadata({
  locale,
  path,
  title,
  description,
  image,
  type,
}: {
  locale: Locale;
  path: string;
  title: string;
  description?: string | null;
  /** The first wide one is on the preview card, else the first one. */
  image?: CatalogImage | null | readonly (CatalogImage | null | undefined)[];
  type?: 'website' | 'video.episode' | 'video.tv_show';
}): Metadata {
  const picture = previewPicture(...[image].flat());
  return pageMetadata({
    locale,
    path,
    title,
    description: previewLine(description),
    index: false,
    locales: [locale],
    image: picture && { ...picture, alt: title },
    type,
  });
}
