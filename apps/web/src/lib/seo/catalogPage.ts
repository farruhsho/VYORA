import type { CatalogImage, SeoEntityType, SeoPublicPage } from '@platform/contracts';
import { seoRoutes } from '@platform/contracts/dist/routes/seo.routes';
import type { Metadata } from 'next';
import { notFound, permanentRedirect } from 'next/navigation';
import { cache } from 'react';
import { localeFromCode, localizePath, type Locale } from '@/i18n/locales';
import { ApiError } from '@/lib/api/errors';
import { cached, publicApi } from '@/lib/api/server';
import { pageMetadata } from './metadata';

/**
 * What the index gate says about a public page (UR-10). Null = the gate does not answer, and then the page stays out of
 * search engines: an unchecked page must never be indexed by accident.
 */
export const loadSeoPage = cache(
  async (entityType: SeoEntityType, entityKey: string, locale: string): Promise<SeoPublicPage | null> => {
    const api = await publicApi({ seo: seoRoutes });
    try {
      return await api.seo.getPublicPage({ params: { entityType, entityKey }, query: { locale } }, cached());
    } catch {
      return null;
    }
  },
);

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

export function catalogMetadata({
  locale,
  path,
  title,
  description,
  seo,
  index = true,
  image,
  type,
}: {
  locale: Locale;
  path: string;
  title: string;
  description?: string | null;
  seo: SeoPublicPage | null;
  /** False for a filtered or sorted version of a page. */
  index?: boolean;
  image?: CatalogImage | null;
  type?: 'website' | 'video.episode' | 'video.tv_show';
}): Metadata {
  const alternates = seo?.alternates.flatMap(({ hreflang }) => localeFromCode(hreflang) ?? []);
  return pageMetadata({
    locale,
    path,
    title: seo?.title ?? title,
    description: seo?.description ?? description ?? undefined,
    index: index && seo?.isIndexable === true,
    locales: alternates?.length ? alternates : [locale],
    image:
      image?.width && image.height
        ? { ...image, width: image.width, height: image.height, alt: title }
        : undefined,
    type,
  });
}
