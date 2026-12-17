'use client';

import type { LegalVersionRef } from '@platform/contracts';
import { useState, type ReactNode } from 'react';
import { Checkbox } from '@/components/ui/Choice';
import { useI18n } from '@/i18n/provider';
import { documentName, documentTitle, type LegalDocumentName } from './documents';
import { LegalSheet } from './LegalSheet';

const SENTENCE = { PRIVACY: 'account.docRead' } as const;

/** One box per document, none ticked in advance (BR-410, BR-1410). The name of the document opens its text. */
export function DocumentConsents({
  documents,
  accepted,
  onChange,
  showErrors,
}: {
  documents: readonly LegalVersionRef[];
  accepted: ReadonlySet<LegalVersionRef['docType']>;
  onChange: (accepted: ReadonlySet<LegalVersionRef['docType']>) => void;
  showErrors: boolean;
}) {
  const { t } = useI18n();
  const [shown, setShown] = useState<LegalDocumentName>('terms');
  const [open, setOpen] = useState(false);

  return (
    <div>
      {documents.map(({ docType }) => {
        const name = documentName(docType);
        const link = (children: ReactNode[], key: number) => (
          <button
            key={key}
            type="button"
            className="text-link underline underline-offset-4"
            onClick={(event) => {
              // The click belongs to the text, not to the box around it.
              event.preventDefault();
              setShown(name);
              setOpen(true);
            }}
          >
            {children}
          </button>
        );
        return (
          <Checkbox
            key={docType}
            checked={accepted.has(docType)}
            invalid={showErrors && !accepted.has(docType)}
            onChange={(on) => {
              const next = new Set(accepted);
              if (on) next.add(docType);
              else next.delete(docType);
              onChange(next);
            }}
            label={t.rich(
              docType in SENTENCE ? SENTENCE.PRIVACY : 'account.docAccept',
              { document: t(documentTitle(name)) },
              { a: link },
            )}
          />
        );
      })}
      <LegalSheet document={shown} open={open} onClose={() => setOpen(false)} />
    </div>
  );
}
