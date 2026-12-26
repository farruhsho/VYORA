import type { MessageValues } from '@/i18n/icu';
import type { MessageKey } from '@/i18n/messages';
import en from '@/i18n/messages/en/system.json';
import ru from '@/i18n/messages/ru/system.json';
import { createTranslator } from '@/i18n/translator';

export type SystemKey = keyof typeof en;

export interface SystemText {
  (key: SystemKey, values?: MessageValues): string;
  has(key: string): key is SystemKey;
}

/** Russian is complete; every other language falls back to English. */
const OWN: Readonly<Record<string, Partial<Record<SystemKey, string>>>> = { ru };

/**
 * Text of the security center (A45) and system health (A46), also for page metadata. The catalog stays with these
 * screens, so the shared message index does not change for them.
 */
export function systemText(locale: string): SystemText {
  const own = OWN[locale] ?? {};
  const messages = Object.fromEntries(
    Object.entries(en).map(([key, source]) => [
      `system.${key}`,
      Object.hasOwn(own, key) ? (own[key as SystemKey] ?? source) : source,
    ]),
  );
  const t = createTranslator(locale, messages);
  return Object.assign((key: SystemKey, values?: MessageValues) => t(`system.${key}` as MessageKey, values), {
    has: (key: string): key is SystemKey => Object.hasOwn(en, key),
  });
}
