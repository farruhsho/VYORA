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
  // `economy`: the owner's money and platform screens. `content`: the content screens of the admin. `account`: the fresh
  // confirmation (G-REAUTH) of their changes. `legalAdmin`: the legal texts and the tester list.
  // `staffRoles`: staff, roles and the permission matrix.
  staff: [
    'common',
    'errors',
    'nav',
    'staff',
    'player',
    'access',
    'auth',
    'account',
    'economy',
    'content',
    'legalAdmin',
    'staffRoles',
    // `people`: users and guests.
    'people',
    // `trust`: moderation, support tickets, copyright notices and refund requests.
    'trust',
    // `insights`: the reports (A01, A05, A20, A21, A30).
    'insights',
    // `studio`, `studioScreens`, `studioActors`, `studioShoot`: the Video Studio (generator, board, actors, queue, models,
    // an episode shot scene after scene).
    'studio',
    'studioScreens',
    'studioActors',
    // `studioCaptions`: the subtitles of a film.
    'studioCaptions',
    'studioShoot',
  ],
} as const satisfies Record<string, readonly Namespace[]>;
