'use client';

import { createContext, use, useMemo, type ReactNode } from 'react';
import { createFormatter, type Formatter } from './format';
import { localizePath, type Locale } from './locales';
import { createTranslator, type Messages, type Translator } from './translator';

interface I18nValue {
  locale: Locale;
  t: Translator;
  format: Formatter;
  /** `/discover` -> `/ru/discover`. */
  path: (path: string) => string;
}

const I18nContext = createContext<I18nValue | null>(null);

export function I18nProvider({
  locale,
  messages,
  children,
}: {
  locale: Locale;
  messages: Messages;
  children: ReactNode;
}) {
  const value = useMemo<I18nValue>(
    () => ({
      locale,
      t: createTranslator(locale.code, messages),
      format: createFormatter(locale.code),
      path: (path) => localizePath(path, locale),
    }),
    [locale, messages],
  );
  return <I18nContext value={value}>{children}</I18nContext>;
}

export function useI18n(): I18nValue {
  const value = use(I18nContext);
  if (!value) throw new Error('useI18n needs an I18nProvider');
  return value;
}
