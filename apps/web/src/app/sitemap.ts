import type { MetadataRoute } from 'next';
import { connection } from 'next/server';
import { routes } from '@/config/routes';
import { siteOrigin } from '@/config/site';
import { LOCALES, localizePath } from '@/i18n/locales';
import { languageAlternates } from '@/lib/seo/metadata';

/**
 * Pages that always exist. Series, episodes, genres and collections get their own files under `sitemaps/`, filled from
 * the catalog through the index gate (NAVIGATION 5.2), as soon as the gate answers (plan W5-3).
 */
const STATIC_PATHS = [routes.discover, routes.trending, routes.explore];

/** Pages written in Russian and English only (the store listings link to them). */
const TWO_LANGUAGE_PATHS = ['/account-deletion', '/support'];
const TWO_LANGUAGES = LOCALES.filter(({ code }) => code === 'ru' || code === 'en-US');

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  await connection();
  const entries = (paths: readonly string[], locales: typeof LOCALES) =>
    paths.flatMap((path) =>
      locales.map((locale) => ({
        url: `${siteOrigin()}${localizePath(path, locale)}`,
        alternates: { languages: languageAlternates(path, locales) },
      })),
    );
  return [...entries(STATIC_PATHS, LOCALES), ...entries(TWO_LANGUAGE_PATHS, TWO_LANGUAGES)];
}
