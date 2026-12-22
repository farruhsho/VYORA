import { existsSync } from 'node:fs';
import path from 'node:path';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { SkipLink } from '@/components/shell/SkipLink';
import { localeFromSegment } from '@/i18n/locales';
import { getI18n } from '@/i18n/server';
import { resolveMessages } from '@/i18n/resolve';
import { I18nProvider } from '@/i18n/provider';
import { Kit } from './_kit/Kit';
import { kitText } from './_kit/strings';

export const metadata: Metadata = { title: 'Component kit', robots: { index: false, follow: false } };

/**
 * Every shared component in its states. The file is named `*.dev.tsx`, so it is a route in `next dev` and in
 * `npm run build:kit` only: `next build` does not know it (next.config.ts).
 */
export default async function KitPage({ params }: { params: Promise<{ locale: string }> }) {
  const locale = localeFromSegment((await params).locale);
  if (!locale) notFound();
  const text = kitText(locale.segment);
  return (
    // The kit shows components of all shells, so it needs the strings of all shells.
    <I18nProvider
      locale={locale}
      messages={resolveMessages(locale.code, [
        'common',
        'errors',
        'nav',
        'access',
        'player',
        'viewer',
        'staff',
        'studio',
      ])}
    >
      <SkipLink label={getI18n(locale).t('common.skipToContent')} />
      <Kit text={text} hasMedia={existsSync(path.join(process.cwd(), '.kit-media', 'episode-1'))} />
    </I18nProvider>
  );
}
