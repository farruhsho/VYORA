'use client';

/**
 * The `studioScreens` message namespace of the studio screens (spec 12): board, project page, generator, queue, models.
 *
 * Like the `studio` namespace of the shared kit, a page sends it through its I18nProvider once it is registered in
 * `i18n/messages/{en,ru}`. Until then the screens format their own catalog, so a missing registration never breaks a
 * screen. Russian must be complete: `RU_COMPLETE` fails to compile when a key of the English source is missing.
 */
import { useMemo } from 'react';
import en from '@/i18n/messages/en/studioScreens.json';
import ru from '@/i18n/messages/ru/studioScreens.json';
import { formatMessage, type MessageValues } from '@/i18n/icu';
import type { MessageKey } from '@/i18n/messages';
import type { Messages } from '@/i18n/translator';
import { useStudioI18n, type StudioI18n } from '@/features/video-studio/messages';

export type ScreensKey = keyof typeof en;

/** Compile-time check: every English key has a Russian message. */
const RU_COMPLETE: { readonly [K in ScreensKey]: string } = ru;

const CATALOG: Readonly<Record<'en' | 'ru', Readonly<Record<string, string>>>> = { en, ru: RU_COMPLETE };
const catalogOf = (code: string) => (code === 'ru' ? CATALOG.ru : CATALOG.en);

/** The namespace as a flat provider table: `{ 'studioScreens.board.addScene': '+ Scene' }`. For tests. */
export function screensMessages(localeCode: string): Messages {
  const own = catalogOf(localeCode);
  return Object.fromEntries(
    Object.keys(en).map((key) => [`studioScreens.${key}`, own[key] ?? CATALOG.en[key]!]),
  );
}

export const isScreensKey = (key: string): key is ScreensKey => key in en;

export interface ScreensI18n extends StudioI18n {
  /** A message of the `studioScreens` namespace by its short key: `x('board.addScene')`. */
  x: (key: ScreensKey, values?: MessageValues) => string;
  /**
   * A server message code of the story module: `CODE` or `CODE:argument` (README of studio/story). Unknown codes are
   * shown as they come, so a new code is never hidden.
   */
  story: (message: string) => string;
}

export function storyMessageKey(message: string): { key: ScreensKey | null; value: string | null } {
  const colon = message.indexOf(':');
  const code = colon === -1 ? message : message.slice(0, colon);
  const value = colon === -1 ? null : message.slice(colon + 1);
  const withArg = `storyMessages.${code}.arg`;
  if (value !== null && isScreensKey(withArg)) return { key: withArg, value };
  const plain = `storyMessages.${code}`;
  return { key: isScreensKey(plain) ? plain : null, value };
}

export function useScreensI18n(): ScreensI18n {
  const studio = useStudioI18n();
  const { t, locale } = studio;
  return useMemo(() => {
    const own = catalogOf(locale.code);
    const x = (key: ScreensKey, values?: MessageValues): string => {
      const full = `studioScreens.${key}`;
      if (t.has(full)) return t(full as MessageKey, values);
      return formatMessage(own[key] ?? CATALOG.en[key]!, locale.code, values);
    };
    const story = (message: string): string => {
      const { key, value } = storyMessageKey(message);
      return key ? x(key, { value: value ?? '' }) : message;
    };
    return { ...studio, x, story };
  }, [studio, t, locale]);
}
