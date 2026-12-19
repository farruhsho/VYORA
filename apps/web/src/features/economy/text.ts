import type { MessageValues } from '@/i18n/icu';
import type { MessageKey } from '@/i18n/messages';
import en from '@/i18n/messages/en/economy.json';
import ru from '@/i18n/messages/ru/economy.json';
import { createTranslator } from '@/i18n/translator';

export type EconomyKey = keyof typeof en;

export interface EconomyText {
  (key: EconomyKey, values?: MessageValues): string;
  has(key: string): key is EconomyKey;
}

const OWN: Readonly<Record<string, Partial<Record<EconomyKey, string>>>> = { ru };

/**
 * Text of the owner's money and platform screens (A18-A21, A31, A32), typed by the keys of `economy.json`. The
 * `economy` namespace is registered and sent by the staff layout; this helper also serves server pages and tests that
 * need the text without a provider.
 */
export function economyText(locale: string): EconomyText {
  const own = OWN[locale] ?? {};
  const messages = Object.fromEntries(
    // `Object.hasOwn`: a key such as `valueOf` would otherwise find the method of every object.
    Object.entries(en).map(([key, source]) => [
      `economy.${key}`,
      Object.hasOwn(own, key) ? (own[key as EconomyKey] ?? source) : source,
    ]),
  );
  const t = createTranslator(locale, messages);
  return Object.assign(
    (key: EconomyKey, values?: MessageValues) => t(`economy.${key}` as MessageKey, values),
    {
      has: (key: string): key is EconomyKey => Object.hasOwn(en, key),
    },
  );
}
