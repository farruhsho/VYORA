'use client';

/**
 * The `studio` message namespace of the shared video-studio kit (spec 12).
 *
 * The page sends the namespace through its I18nProvider once the namespace is registered in `i18n/messages/{en,ru}`. Until
 * then, and on a page that forgot it, the kit formats its own catalog, so a missing registration never breaks a screen.
 * Russian must be complete: `RU_COMPLETE` below fails to compile when a key of the English source is missing.
 */
import { useMemo } from 'react';
import en from '@/i18n/messages/en/studio.json';
import ru from '@/i18n/messages/ru/studio.json';
import { formatMessage, type MessageValues } from '@/i18n/icu';
import type { MessageKey } from '@/i18n/messages';
import { useI18n } from '@/i18n/provider';
import type { Messages } from '@/i18n/translator';

export type StudioKey = keyof typeof en;

/** Compile-time check: every English key has a Russian message. */
const RU_COMPLETE: { readonly [K in StudioKey]: string } = ru;

const CATALOG: Readonly<Record<'en' | 'ru', Readonly<Record<string, string>>>> = { en, ru: RU_COMPLETE };

const catalogOf = (code: string) => (code === 'ru' ? CATALOG.ru : CATALOG.en);

/** The namespace as a flat provider table: `{ 'studio.composer.mode': 'Mode' }`. For tests and the dev kit. */
export function studioMessages(localeCode: string): Messages {
  const own = catalogOf(localeCode);
  return Object.fromEntries(Object.keys(en).map((key) => [`studio.${key}`, own[key] ?? CATALOG.en[key]!]));
}

export function isStudioKey(key: string): key is StudioKey {
  return key in en;
}

export interface StudioI18n {
  /** A message of the `studio` namespace by its short key: `s('composer.mode')`. */
  s: (key: StudioKey, values?: MessageValues) => string;
  /** A full `studio.*` key that comes from data, such as a contract preset's `labelKey`. Unknown keys return themselves. */
  sKey: (fullKey: string, values?: MessageValues) => string;
  t: ReturnType<typeof useI18n>['t'];
  format: ReturnType<typeof useI18n>['format'];
  locale: ReturnType<typeof useI18n>['locale'];
}

export function useStudioI18n(): StudioI18n {
  const { t, format, locale } = useI18n();
  return useMemo(() => {
    const own = catalogOf(locale.code);
    const s = (key: StudioKey, values?: MessageValues): string => {
      const full = `studio.${key}`;
      if (t.has(full)) return t(full as MessageKey, values);
      return formatMessage(own[key] ?? CATALOG.en[key]!, locale.code, values);
    };
    const sKey = (fullKey: string, values?: MessageValues): string => {
      const short = fullKey.startsWith('studio.') ? fullKey.slice('studio.'.length) : fullKey;
      return isStudioKey(short) ? s(short, values) : fullKey;
    };
    return { s, sKey, t, format, locale };
  }, [t, format, locale]);
}
