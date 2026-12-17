import type { TranslationReviewState } from '@prisma/client';

interface Translation {
  languageCode: string;
  reviewState: TranslationReviewState;
  isMachineTranslated: boolean;
}
const VISIBLE: ReadonlySet<TranslationReviewState> = new Set(['APPROVED', 'PUBLISHED']);
const language = (code: string) => code.split('-')[0]!;

/**
 * The text a viewer reads: the wanted locale, another variant of that language, the original, then en-US (NFR-I18N-05).
 * A translation is shown after a person approved it. The original is always shown, because the release approved it.
 */
export function pickText<T extends Translation>(
  translations: readonly T[],
  originalLanguageCode: string,
  locale: string | undefined,
): T | null {
  const shown = translations.filter(
    ({ languageCode, reviewState }) => languageCode === originalLanguageCode || VISIBLE.has(reviewState),
  );
  const exact = (code: string | undefined) => shown.find(({ languageCode }) => languageCode === code);
  return (exact(locale) ??
    (locale && shown.find(({ languageCode }) => language(languageCode) === language(locale))) ??
    exact(originalLanguageCode) ??
    exact('en-US') ??
    shown[0] ??
    null) as T | null;
}

/** Names that have no review, such as those of genres. */
export function pickName<T extends { languageCode: string }>(
  names: readonly T[],
  locale: string | undefined,
): T | null {
  const exact = (code: string | undefined) => names.find(({ languageCode }) => languageCode === code);
  return (
    exact(locale) ??
    (locale ? names.find(({ languageCode }) => language(languageCode) === language(locale)) : undefined) ??
    exact('en-US') ??
    names[0] ??
    null
  );
}
