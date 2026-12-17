import { notFound } from 'next/navigation';
import { localeFromSegment } from './locales';
import { getI18n, type I18n } from './server';

/** Language of a page from its `params`. Anything that is not one of our languages does not exist. */
export async function pageI18n(params: Promise<{ locale: string }>): Promise<I18n> {
  const locale = localeFromSegment((await params).locale);
  if (!locale) notFound();
  return getI18n(locale);
}
