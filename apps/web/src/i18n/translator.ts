import { BRAND } from '@platform/contracts/dist/brand';
import { formatMessage, formatRich, type MessageValues } from './icu';
import type { MessageKey } from './messages';

/** One flat table: `{ 'common.save': 'Save' }`. */
export type Messages = Readonly<Record<string, string>>;

export interface Translator {
  (key: MessageKey, values?: MessageValues): string;
  /** With markup: `t.rich('x.y', { name }, { b: (children) => <b>{children}</b> })`. */
  rich<T>(
    key: MessageKey,
    values: MessageValues,
    tags: Readonly<Record<string, (children: (string | T)[], index: number) => T>>,
  ): (string | T)[];
  has(key: string): boolean;
}

/** `{brand}` is available in every message, so the public name is never typed into a translation. */
const ALWAYS: MessageValues = { brand: BRAND.name };

export function createTranslator(locale: string, messages: Messages): Translator {
  const lookup = (key: string): string => {
    const message = messages[key];
    if (message === undefined) {
      throw new Error(
        `Message "${key}" was not sent to this page. Add its namespace to the I18nProvider of the layout.`,
      );
    }
    return message;
  };
  const t = (key: MessageKey, values?: MessageValues) =>
    formatMessage(lookup(key), locale, { ...ALWAYS, ...values });
  return Object.assign(t, {
    rich: <T>(
      key: MessageKey,
      values: MessageValues,
      tags: Readonly<Record<string, (children: (string | T)[], index: number) => T>>,
    ) => formatRich<T>(lookup(key), locale, { ...ALWAYS, ...values }, tags),
    has: (key: string) => key in messages,
  });
}
