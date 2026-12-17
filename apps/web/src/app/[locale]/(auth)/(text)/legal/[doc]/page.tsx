import { usersRoutes } from '@platform/contracts/dist/routes/users.routes';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { pageLocale } from '@/features/auth/page';
import { documentTitle, parseDocument, type LegalDocumentName } from '@/features/legal/documents';
import { LegalText } from '@/features/legal/LegalText';
import { getI18n } from '@/i18n/server';
import { ApiError } from '@/lib/api/errors';
import { cached, publicApi } from '@/lib/api/server';
import { pageMetadata } from '@/lib/seo/metadata';

type Props = PageProps<'/[locale]/legal/[doc]'>;

const load = cache(async (document: LegalDocumentName, locale: string) => {
  const api = await publicApi({ users: usersRoutes });
  try {
    return await api.users.getLegalDocument(
      { params: { document }, query: { locale: locale as never } },
      cached(),
    );
  } catch (error) {
    // Not published yet. Everything else is a fault of ours and belongs to the error page.
    if (error instanceof ApiError && error.status === 404) notFound();
    throw error;
  }
});

async function read(params: Props['params']) {
  const locale = await pageLocale(params);
  const name = parseDocument((await params).doc);
  if (!name) notFound();
  return { locale, name, document: await load(name, locale.code) };
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale, name, document } = await read(params);
  const { t } = getI18n(locale);
  return pageMetadata({
    locale,
    path: `/legal/${name}`,
    title: t(documentTitle(name)),
    // The English text under another address is a copy, not a translation.
    index: document.locale === locale.code,
    locales: [locale],
  });
}

/** Terms, privacy policy and the other texts, rendered on the server: readable without a script or a session. */
export default async function LegalPage({ params }: Props) {
  const { locale, name, document } = await read(params);
  const { t, format } = getI18n(locale);
  return (
    <article>
      <h1 className="type-display-md">{t(documentTitle(name))}</h1>
      <p className="mt-2 text-body-sm text-fg-muted">
        {t('account.docVersion', {
          version: document.version,
          date: format.date(document.effectiveAt, 'date', 'UTC'),
        })}
      </p>
      {document.locale !== locale.code && (
        <p className="mt-4 rounded-card bg-info-subtle p-4 text-body-sm">{t('account.docOtherLanguage')}</p>
      )}
      <div className="mt-8">
        <LegalText markdown={document.bodyMarkdown} lang={document.locale} />
      </div>
    </article>
  );
}
