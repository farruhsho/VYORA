import { createFormatter, type Formatter } from './format';
import type { Locale } from './locales';
import type { Namespace } from './messages';
import { NAMESPACES, resolveMessages } from './resolve';
import { createTranslator, type Translator } from './translator';

export interface I18n {
  locale: Locale;
  t: Translator;
  format: Formatter;
}

const cache = new Map<string, I18n>();

/** For Server Components, route handlers and metadata. All namespaces are available, nothing reaches the browser. */
export function getI18n(locale: Locale): I18n {
  let found = cache.get(locale.code);
  if (!found) {
    found = {
      locale,
      t: createTranslator(locale.code, resolveMessages(locale.code, NAMESPACES)),
      format: createFormatter(locale.code),
    };
    cache.set(locale.code, found);
  }
  return found;
}

/** Namespaces sent to the browser, per shell. Add one here when a client component of that shell uses it. */
export const CLIENT_NAMESPACES = {
  viewer: ['common', 'errors', 'nav', 'access', 'player', 'viewer', 'auth', 'account'],
  // `economy`: the owner's money and platform screens. `account`: the fresh confirmation (G-REAUTH) of their changes.
  staff: ['common', 'errors', 'nav', 'staff', 'player', 'access', 'auth', 'account', 'economy', 'studio', 'studioScreens'],
} as const satisfies Record<string, readonly Namespace[]>;
