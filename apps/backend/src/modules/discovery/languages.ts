import type { CatalogLanguage, CatalogLanguageCount } from '@platform/contracts';
import type { LanguageView, SeriesView } from '../catalog/catalog.types';
import { speaksOneOf } from './audience';

export const languageOf = ({ code, nativeName, englishName, direction }: LanguageView): CatalogLanguage => ({
  code,
  nativeName,
  englishName,
  direction,
});

/** How many of these titles can be heard or read in each language. Languages without any are left out. */
export const countLanguages = (
  languages: readonly LanguageView[],
  series: readonly SeriesView[],
): CatalogLanguageCount[] =>
  languages
    .map((language) => ({
      ...languageOf(language),
      isUiLanguage: language.isUiLanguage,
      audioSeriesCount: series.filter((view) => speaksOneOf(view.audioLanguages, [language.code])).length,
      subtitleSeriesCount: series.filter((view) => speaksOneOf(view.subtitleLanguages, [language.code]))
        .length,
    }))
    .filter(({ audioSeriesCount, subtitleSeriesCount }) => audioSeriesCount + subtitleSeriesCount > 0);
