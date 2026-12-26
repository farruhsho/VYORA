'use client';

/**
 * The `studioShoot` message namespace: the page «Снять по очереди». Like the other studio screens it falls back to its own
 * catalog while a page does not send it.
 */
import { useMemo } from 'react';
import en from '@/i18n/messages/en/studioShoot.json';
import ru from '@/i18n/messages/ru/studioShoot.json';
import { formatMessage, type MessageValues } from '@/i18n/icu';
import type { MessageKey } from '@/i18n/messages';
import { useStudioI18n } from '@/features/video-studio/messages';

export type ShootKey = keyof typeof en;

/** Compile-time check: every English key has a Russian message. */
const RU_COMPLETE: { readonly [K in ShootKey]: string } = ru;

export function useShootI18n() {
  const studio = useStudioI18n();
  const { t, locale } = studio;
  return useMemo(() => {
    const own = locale.code === 'ru' ? RU_COMPLETE : en;
    /** A message of the namespace by its short key: `h('stop')`. */
    const h = (key: ShootKey, values?: MessageValues): string => {
      const full = `studioShoot.${key}`;
      return t.has(full) ? t(full as MessageKey, values) : formatMessage(own[key], locale.code, values);
    };
    /** «Инга и Марат». */
    const names = (list: readonly string[]) =>
      new Intl.ListFormat(locale.code, { type: 'conjunction' }).format(list);
    return { ...studio, h, names };
  }, [studio, t, locale]);
}
