import { LAUNCH_LOCALES, type LaunchLocale } from '@platform/contracts/dist/common';

export interface Locale {
  /** BCP-47 code as the API stores it: `uz-Latn`. */
  readonly code: LaunchLocale;
  /** First path segment: `/uz/...`. */
  readonly segment: string;
  readonly dir: 'ltr' | 'rtl';
  /** The name of the language in itself. Languages are always shown like this, never with a flag. */
  readonly endonym: string;
  readonly englishName: string;
}

const NAMES: Record<LaunchLocale, readonly [endonym: string, english: string]> = {
  'en-US': ['English', 'English'],
  'en-GB': ['English (UK)', 'English (UK)'],
  ru: ['Русский', 'Russian'],
  'uz-Latn': ['Oʻzbekcha', 'Uzbek'],
  hi: ['हिन्दी', 'Hindi'],
  'zh-Hans': ['简体中文', 'Simplified Chinese'],
  it: ['Italiano', 'Italian'],
  de: ['Deutsch', 'German'],
  es: ['Español', 'Spanish'],
  fr: ['Français', 'French'],
  ar: ['العربية', 'Arabic'],
  tr: ['Türkçe', 'Turkish'],
  kk: ['Қазақша', 'Kazakh'],
  ky: ['Кыргызча', 'Kyrgyz'],
  ja: ['日本語', 'Japanese'],
  ko: ['한국어', 'Korean'],
};

/** 16 locales in 15 languages. The list itself comes from the contract. */
export const LOCALES: readonly Locale[] = LAUNCH_LOCALES.map(({ code, urlSegment, direction }) => ({
  code,
  segment: urlSegment,
  dir: direction === 'RTL' ? 'rtl' : 'ltr',
  endonym: NAMES[code][0],
  englishName: NAMES[code][1],
}));

export const DEFAULT_LOCALE: Locale = LOCALES.find((locale) => locale.code === 'en-US')!;

/** Remembers the chosen interface language (NAVIGATION 5.1). Not a secret and readable by scripts. */
export const LOCALE_COOKIE = 'app_locale';

export const localeFromSegment = (segment: string | undefined): Locale | undefined =>
  LOCALES.find((locale) => locale.segment === segment);

export const localeFromCode = (code: string | undefined): Locale | undefined =>
  LOCALES.find((locale) => locale.code === code);

/** Splits `/ru/discover` into the locale and `/discover`. The path is returned as it is when it has no locale. */
export function splitLocale(pathname: string): { locale: Locale | undefined; path: string } {
  const [, first = '', ...rest] = pathname.split('/');
  const locale = localeFromSegment(first);
  return locale ? { locale, path: `/${rest.join('/')}` } : { locale: undefined, path: pathname };
}

/** `/discover` -> `/ru/discover`. Surfaces without a locale segment keep their path. */
export function localizePath(path: string, locale: Locale): string {
  if (/^\/(studio|admin|api|go)(\/|$)/.test(path)) return path;
  const { path: bare } = splitLocale(path);
  return bare === '/' ? `/${locale.segment}` : `/${locale.segment}${bare}`;
}

/** Best locale for an Accept-Language header. */
export function matchAcceptLanguage(header: string | null | undefined): Locale | undefined {
  if (!header) return undefined;
  const wanted = header
    .split(',')
    .map((part) => {
      const [tag = '', ...params] = part.trim().toLowerCase().split(';');
      const q = params.map((p) => p.trim()).find((p) => p.startsWith('q='));
      return { tag: tag.trim(), q: q ? Number(q.slice(2)) : 1 };
    })
    .filter(({ tag, q }) => tag !== '' && q > 0)
    .sort((a, b) => b.q - a.q);
  for (const { tag } of wanted) {
    const exact = LOCALES.find((l) => l.code.toLowerCase() === tag || l.segment === tag);
    if (exact) return exact;
    const language = tag.split('-')[0];
    const base = LOCALES.find((l) => l.code.toLowerCase().split('-')[0] === language);
    if (base) return base;
  }
  return undefined;
}
