import type { LaunchLocale } from '@platform/contracts/dist/common';
import { localeFromCode } from './locales';
import { CATALOGS, type Namespace } from './messages';
import type { Messages } from './translator';

const SOURCE = CATALOGS['en-US'];
export const NAMESPACES = Object.keys(SOURCE) as Namespace[];

export interface Coverage {
  locale: LaunchLocale;
  total: number;
  missing: string[];
  /** Keys that English does not have: a typo or a leftover. */
  unknown: string[];
}

/** British English shares every message with the source unless it overrides one. That is not a gap. */
const inheritsSource = (locale: LaunchLocale): boolean => locale.startsWith('en-');

export function coverageOf(locale: LaunchLocale): Coverage {
  const own = (CATALOGS[locale] ?? {}) as Record<string, Record<string, string> | undefined>;
  const missing: string[] = [];
  let total = 0;
  for (const namespace of NAMESPACES) {
    for (const key of Object.keys(SOURCE[namespace])) {
      total += 1;
      if (!inheritsSource(locale) && own[namespace]?.[key] === undefined) missing.push(`${namespace}.${key}`);
    }
  }
  const unknown = Object.entries(own).flatMap(([namespace, messages]) =>
    Object.keys(messages ?? {})
      .filter((key) => !(key in ((SOURCE as Record<string, object>)[namespace] ?? {})))
      .map((key) => `${namespace}.${key}`),
  );
  return { locale, total, missing, unknown };
}

const reported = new Set<LaunchLocale>();

/**
 * English inside a right-to-left page: the isolate marks keep its full stop at the end of the sentence (U+2068, U+2069).
 */
const fallback = (locale: LaunchLocale, source: string): string =>
  localeFromCode(locale)?.dir === 'rtl' ? `\u2068${source}\u2069` : source;

/** Messages of the namespaces in one language, with English where the translation does not exist yet. */
export function resolveMessages(locale: LaunchLocale, namespaces: readonly Namespace[]): Messages {
  if (!reported.has(locale)) {
    reported.add(locale);
    const { missing, total } = coverageOf(locale);
    if (missing.length > 0) {
      console.warn(`[i18n] ${locale}: ${missing.length} of ${total} messages are shown in English`);
    }
  }
  const own = (CATALOGS[locale] ?? {}) as Record<string, Record<string, string> | undefined>;
  return Object.fromEntries(
    namespaces.flatMap((namespace) =>
      Object.entries(SOURCE[namespace]).map(([key, source]) => [
        `${namespace}.${key}`,
        own[namespace]?.[key] ?? fallback(locale, source),
      ]),
    ),
  );
}
