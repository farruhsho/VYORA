import type { CatalogGenre, CatalogLanguageCount, SeoEntityType } from '@platform/contracts';
import { catalogRoutes } from '@platform/contracts/dist/routes/catalog.routes';
import { cache } from 'react';
import { cached, publicApi } from '@/lib/api/server';
import { loadSeoPage } from '@/lib/seo/catalogPage';
import type { FilterName } from './filters';
import type { IntroText } from './links';

/** The query of a page as Next.js hands it over. */
type Query = Record<string, string | string[] | undefined>;
export const from = (query: Query) => (name: FilterName) => query[name];

export const catalog = async () => (await publicApi({ catalog: catalogRoutes })).catalog;

/** Filters are an extra: a list without them is still a list. */
export const loadGenres = cache(async (locale: string): Promise<CatalogGenre[]> => {
  try {
    return (await (await catalog()).listGenres({ query: { locale } }, cached())).items;
  } catch {
    return [];
  }
});
export const loadLanguages = cache(async (): Promise<CatalogLanguageCount[]> => {
  try {
    return (await (await catalog()).listLanguages(undefined, cached())).items;
  } catch {
    return [];
  }
});

/** What an editor wrote for this page. Null = nothing yet. */
export async function loadIntro(type: SeoEntityType, key: string, locale: string): Promise<IntroText | null> {
  const seo = await loadSeoPage(type, key, locale);
  return seo?.introText
    ? { text: seo.introText, language: seo.textLanguage, isMachineTranslated: seo.isMachineTranslated }
    : null;
}
