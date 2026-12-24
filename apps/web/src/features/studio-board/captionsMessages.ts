'use client';

/** The `studioCaptions` message namespace: the subtitles of a film. It falls back to its own catalog like `messages.ts`. */
import { useMemo } from 'react';
import en from '@/i18n/messages/en/studioCaptions.json';
import ru from '@/i18n/messages/ru/studioCaptions.json';
import { formatMessage, type MessageValues } from '@/i18n/icu';
import type { MessageKey } from '@/i18n/messages';
import { useI18n } from '@/i18n/provider';

export type CaptionsKey = keyof typeof en;

/** Compile-time check: every English key has a Russian message. */
const RU_COMPLETE: { readonly [K in CaptionsKey]: string } = ru;

export function useCaptionsI18n() {
  const { t, locale } = useI18n();
  return useMemo(() => {
    const own = locale.code === 'ru' ? RU_COMPLETE : en;
    /** A message of the namespace by its short key: `c('done')`. */
    const c = (key: CaptionsKey, values?: MessageValues): string => {
      const full = `studioCaptions.${key}`;
      return t.has(full) ? t(full as MessageKey, values) : formatMessage(own[key], locale.code, values);
    };
    return { c, t, locale };
  }, [t, locale]);
}
