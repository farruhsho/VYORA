import type { MessageValues } from '@/i18n/icu';
import type { MessageKey } from '@/i18n/messages';
import en from '@/i18n/messages/en/finance.json';
import ru from '@/i18n/messages/ru/finance.json';
import { createTranslator } from '@/i18n/translator';

export type FinanceKey = keyof typeof en;

export interface FinanceText {
  (key: FinanceKey, values?: MessageValues): string;
  has(key: string): key is FinanceKey;
}

const OWN: Readonly<Record<string, Partial<Record<FinanceKey, string>>>> = { ru };

/**
 * Text of the owner's finance screens (dashboard, revenue, costs, reconciliation, rates, approvals). Russian first; other
 * locales fall back to English. Self-contained like `economyText`, so no shared namespace file changes.
 */
export function financeText(locale: string): FinanceText {
  const own = OWN[locale] ?? {};
  const messages = Object.fromEntries(
    Object.entries(en).map(([key, source]) => [
      `finance.${key}`,
      Object.hasOwn(own, key) ? (own[key as FinanceKey] ?? source) : source,
    ]),
  );
  const t = createTranslator(locale, messages);
  return Object.assign((key: FinanceKey, values?: MessageValues) => t(`finance.${key}` as MessageKey, values), {
    has: (key: string): key is FinanceKey => Object.hasOwn(en, key),
  });
}

/** A value of the API in words; an unknown value (a newer API) stays as it is. */
export const financeWord = (f: FinanceText, prefix: string, value: string): string => {
  const key = `${prefix}${value}`;
  return f.has(key) ? f(key) : value;
};
