'use client';

import { usersRoutes } from '@platform/contracts/dist/routes/users.routes';
import { useQuery } from '@tanstack/react-query';
import { ErrorState } from '@/components/ui/ErrorState';
import { Sheet } from '@/components/ui/Sheet';
import { LoadingRegion, Skeleton } from '@/components/ui/Skeleton';
import { useI18n } from '@/i18n/provider';
import { apiFor } from '@/lib/api/client';
import { documentTitle, type LegalDocumentName } from './documents';
import { LegalText } from './LegalText';

const api = apiFor({ users: usersRoutes });

/** The text of a document over a form, so that reading it loses nothing that was typed (WCAG 3.3.7). */
export function LegalSheet({
  document,
  open,
  onClose,
}: {
  document: LegalDocumentName;
  open: boolean;
  onClose: () => void;
}) {
  const { t, locale } = useI18n();
  const text = useQuery({
    queryKey: ['legal', document, locale.code],
    queryFn: ({ signal }) =>
      api.users.getLegalDocument({ params: { document }, query: { locale: locale.code } }, { signal }),
    enabled: open,
    staleTime: 10 * 60_000,
  });
  return (
    <Sheet open={open} onClose={onClose} title={t(documentTitle(document))} height="full">
      {text.isError ? (
        <ErrorState error={text.error} onRetry={() => void text.refetch()} compact />
      ) : !text.data ? (
        <LoadingRegion className="grid gap-3 pt-2">
          {Array.from({ length: 8 }, (_, index) => (
            <Skeleton key={index} />
          ))}
        </LoadingRegion>
      ) : (
        <LegalText markdown={text.data.bodyMarkdown} lang={text.data.locale} />
      )}
    </Sheet>
  );
}
