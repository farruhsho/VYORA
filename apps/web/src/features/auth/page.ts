import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { routes } from '@/config/routes';
import { localeFromSegment, localizePath, type Locale } from '@/i18n/locales';
import { getI18n } from '@/i18n/server';
import type { MessageKey } from '@/i18n/messages';
import { pageMetadata } from '@/lib/seo/metadata';
import { safeNext } from '@/lib/session/next-path';
import { readSession } from '@/lib/session/server';

/** What the pages of this area do before they draw anything. Server only. */
export async function pageLocale(params: Promise<{ locale: string }>): Promise<Locale> {
  const locale = localeFromSegment((await params).locale);
  if (!locale) notFound();
  return locale;
}

/** None of these pages belongs in a search engine. */
export async function privateMetadata(
  params: Promise<{ locale: string }>,
  path: string,
  title: MessageKey,
): Promise<Metadata> {
  const locale = await pageLocale(params);
  return pageMetadata({ locale, path, title: getI18n(locale).t(title), index: false });
}

/** Where a person goes after signing in. */
export const nextOf = (value: string | string[] | undefined, locale: Locale): string =>
  safeNext(value, localizePath(routes.discover, locale));

/** G-ANON: somebody who is signed in has nothing to do on this page. */
export async function onlyForGuests(next: string): Promise<void> {
  if ((await readSession()).status === 'user') redirect(next);
}
