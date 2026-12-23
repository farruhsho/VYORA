'use client';

/**
 * The `studioActors` message namespace: the page «Актёры», its dialog and the picker of the composer. Like the namespaces of
 * the other studio screens it falls back to its own catalog while a page does not send it, so the picker works on any page.
 */
import { useMemo } from 'react';
import en from '@/i18n/messages/en/studioActors.json';
import ru from '@/i18n/messages/ru/studioActors.json';
import { formatMessage, type MessageValues } from '@/i18n/icu';
import type { MessageKey } from '@/i18n/messages';
import { useI18n } from '@/i18n/provider';

export type ActorsKey = keyof typeof en;

/** Compile-time check: every English key has a Russian message. */
const RU_COMPLETE: { readonly [K in ActorsKey]: string } = ru;

export function useActorsI18n() {
  const { t, locale } = useI18n();
  return useMemo(() => {
    const own = locale.code === 'ru' ? RU_COMPLETE : en;
    /** A message of the namespace by its short key: `a('new')`. */
    const a = (key: ActorsKey, values?: MessageValues): string => {
      const full = `studioActors.${key}`;
      return t.has(full) ? t(full as MessageKey, values) : formatMessage(own[key], locale.code, values);
    };
    return { a, t };
  }, [t, locale]);
}

export type ActorsText = ReturnType<typeof useActorsI18n>['a'];
