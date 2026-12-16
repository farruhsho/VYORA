'use client';

import { useEffect, useSyncExternalStore } from 'react';
import { DEFAULT_LOCALE, splitLocale } from '@/i18n/locales';
import en from '@/i18n/messages/en/common.json';
import ru from '@/i18n/messages/ru/common.json';
import './fonts';
import './globals.css';

const TEXT: Record<string, Pick<typeof en, 'unexpectedTitle' | 'unexpectedBody' | 'retry' | 'goHome'>> = {
  en,
  ru,
};

/** The root layout itself failed, so nothing of the app is there: no providers, no shell, two languages. */
export default function GlobalError({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  const locale = useSyncExternalStore(
    () => () => {},
    () => splitLocale(window.location.pathname).locale ?? DEFAULT_LOCALE,
    () => DEFAULT_LOCALE,
  );
  const known = TEXT[locale.segment];
  const text = known ?? en;
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <html lang={known ? locale.code : DEFAULT_LOCALE.code} data-theme="dark">
      <body>
        <main className="mx-auto grid min-h-dvh max-w-reading content-center gap-4 px-4">
          <h1 className="type-display-md">{text.unexpectedTitle}</h1>
          <p className="text-body-lg text-fg-muted">{text.unexpectedBody}</p>
          {error.digest && <p className="type-mono-md text-fg-subtle">{error.digest}</p>}
          <p className="mt-4 flex gap-6">
            <button
              type="button"
              onClick={retry}
              className="min-h-11 text-label-lg text-link hover:underline"
            >
              {text.retry}
            </button>
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- a full load: the running app is broken */}
            <a href="/" className="inline-flex min-h-11 items-center text-label-lg text-link hover:underline">
              {text.goHome}
            </a>
          </p>
        </main>
      </body>
    </html>
  );
}
