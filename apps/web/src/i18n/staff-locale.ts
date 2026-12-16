import { cookies, headers } from 'next/headers';
import { cache } from 'react';
import {
  DEFAULT_LOCALE,
  LOCALE_COOKIE,
  localeFromSegment,
  matchAcceptLanguage,
  type Locale,
} from './locales';
import { COMPLETE_LOCALES } from './messages';

const complete = (locale: Locale | undefined): Locale | undefined =>
  locale && (COMPLETE_LOCALES as readonly string[]).includes(locale.code) ? locale : undefined;

/**
 * Language of Studio and Admin, which have none in the address (N-D2). The sign-in and the language menu keep the cookie
 * equal to the preference of the account. The staff screens exist in English and Russian; somebody who uses another
 * language gets English from the first to the last word, not a mixture.
 */
export const staffLocale = cache(
  async (): Promise<Locale> =>
    complete(localeFromSegment((await cookies()).get(LOCALE_COOKIE)?.value)) ??
    complete(matchAcceptLanguage((await headers()).get('accept-language'))) ??
    DEFAULT_LOCALE,
);
