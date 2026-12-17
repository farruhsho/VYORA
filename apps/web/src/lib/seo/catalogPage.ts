import type { CatalogImage } from '@platform/contracts';
import type { Metadata } from 'next';
import { notFound, permanentRedirect } from 'next/navigation';
import { localizePath, type Locale } from '@/i18n/locales';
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

/** One address per page: an old slug leads to the current one for good (NAVIGATION 5.1). */
export function requireSlug(asked: string, current: string, locale: Locale, path: string): void {
  if (safeDecode(asked) !== current) permanentRedirect(localizePath(path, locale));
}
const safeDecode = (value: string): string => {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
};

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
  image?: CatalogImage | null;
  type?: 'website' | 'video.episode' | 'video.tv_show';
}): Metadata {
  return pageMetadata({
    locale,
    path,
    title,
    description: description ?? undefined,
    index: false,
    locales: [locale],
    image:
      image?.width && image.height
        ? { url: image.url, width: image.width, height: image.height, alt: title }
        : undefined,
    type,
  });
}
