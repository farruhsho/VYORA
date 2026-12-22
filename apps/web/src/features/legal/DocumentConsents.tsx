'use client';

import type { LegalVersionRef } from '@platform/contracts';
import { useState, type ReactNode } from 'react';
import { Checkbox } from '@/components/ui/Choice';
import { useI18n } from '@/i18n/provider';
import { documentName, documentTitle, type LegalDocumentName } from './documents';
import { LegalSheet } from './LegalSheet';

const SENTENCE = { PRIVACY: 'account.docRead' } as const;

/**
 * A tick belongs to the version that was on the page. When a newer one is published while the form is open, the box is
 * empty again: nobody accepts a text without having seen it (BR-1410).
 */
export const isAccepted = (
  accepted: readonly LegalVersionRef[],
  { docType, version }: LegalVersionRef,
): boolean => accepted.some((entry) => entry.docType === docType && entry.version === version);

/** One box per document, none ticked in advance (BR-410, BR-1410). The name of the document opens its text. */
export function DocumentConsents({
  documents,
  accepted,
  onChange,
  showErrors,
}: {
  documents: readonly LegalVersionRef[];
  accepted: readonly LegalVersionRef[];
  onChange: (accepted: readonly LegalVersionRef[]) => void;
  showErrors: boolean;
}) {
  const { t } = useI18n();
  const [shown, setShown] = useState<LegalDocumentName>('terms');
  const [open, setOpen] = useState(false);

  return (
    <div>
      {documents.map((document) => {
        const { docType, version } = document;
        const isTicked = isAccepted(accepted, document);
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
            checked={isTicked}
            invalid={showErrors && !isTicked}
            onChange={(on) => {
              const others = accepted.filter((entry) => entry.docType !== docType);
              onChange(on ? [...others, { docType, version }] : others);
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
