'use client';

import type { LegalVersionRef } from '@platform/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { CircleAlert } from 'lucide-react';
import { useId, type Dispatch, type SetStateAction } from 'react';
import { Checkbox } from '@/components/ui/Choice';
import { DocumentConsents, isAccepted } from '@/features/legal/DocumentConsents';
import { useI18n } from '@/i18n/provider';
import { fieldErrors } from '@/lib/api/errors';
import { BirthMonth, birthMonthOf, type Birth } from './BirthMonth';

export interface Terms {
  birth: Birth;
  accepted: readonly LegalVersionRef[];
  marketing: boolean;
}

/** Nothing is chosen and no box is ticked in advance (BR-1410). */
export const NO_TERMS: Terms = { birth: { month: '', year: '' }, accepted: [], marketing: false };

const isComplete = ({ accepted }: Terms, documents: readonly LegalVersionRef[]): boolean =>
  documents.every((document) => isAccepted(accepted, document));

/** The API wants the current version of every document, and this page still showed the one before. */
export const areDocumentsOld = (error: unknown): boolean => 'body.acceptedDocuments' in fieldErrors(error);

/**
 * For `onError` of a sign-up. New documents were published while the form was open: they are loaded and asked for again,
 * and everything else stays as it was typed.
 */
export function useAskAgain(setTerms: Dispatch<SetStateAction<Terms>>): (error: unknown) => void {
  const client = useQueryClient();
  return (error) => {
    if (!areDocumentsOld(error)) return;
    setTerms((now) => ({ ...now, accepted: NO_TERMS.accepted }));
    void client.invalidateQueries({ queryKey: ['auth', 'config'] });
  };
}

/** What the API asks of every new account, or undefined while something of it is missing. */
export function termsOf(terms: Terms, documents: readonly LegalVersionRef[]) {
  const birthMonth = birthMonthOf(terms.birth);
  if (!birthMonth || !isComplete(terms, documents)) return undefined;
  return { birthMonth, acceptedDocuments: [...documents], marketingEmailOptIn: terms.marketing };
}

/**
 * The part that every sign-up has, with a password as with Google or Apple: the age gate (BR-1401), one box per document
 * that has to be accepted (BR-1410), and the news as a choice of its own (J-04 step 4).
 */
export function SignUpTerms({
  documents,
  value,
  onChange,
  showErrors,
  documentsChanged = false,
}: {
  documents: readonly LegalVersionRef[];
  value: Terms;
  onChange: (value: Terms) => void;
  showErrors: boolean;
  /** The API refused the documents as old. A newer version that simply arrives while the form is open shows by itself. */
  documentsChanged?: boolean;
}) {
  const { t } = useI18n();
  const id = useId();
  const isReplaced = ({ docType, version }: LegalVersionRef) =>
    value.accepted.some((entry) => entry.docType === docType && entry.version !== version);
  const hasChanged = documentsChanged || documents.some(isReplaced);
  // A box that empties itself needs a word at once, also before the button was pressed.
  const missing = (showErrors || hasChanged) && !isComplete(value, documents);
  return (
    <>
      <div
        role="group"
        aria-label={t('auth.stepBirth')}
        aria-describedby={`${id}-birth`}
        className="grid gap-2"
      >
        <BirthMonth
          value={value.birth}
          onChange={(birth) => onChange({ ...value, birth })}
          showErrors={showErrors}
        />
        <p id={`${id}-birth`} className="text-body-sm text-(--vy-input-helper)">
          {t('auth.stepBirthBody')}
        </p>
      </div>
      <div>
        <div
          role="group"
          aria-label={t('auth.stepConsent')}
          aria-describedby={missing ? `${id}-missing` : undefined}
        >
          <DocumentConsents
            documents={documents}
            accepted={value.accepted}
            onChange={(accepted) => onChange({ ...value, accepted })}
            showErrors={showErrors || hasChanged}
          />
          {missing && (
            <p
              id={`${id}-missing`}
              role="alert"
              className="mb-2 flex items-start gap-1.5 text-body-sm text-(--vy-input-error)"
            >
              <CircleAlert size={16} strokeWidth={1.75} className="mt-0.5 shrink-0" aria-hidden />
              {t(hasChanged ? 'auth.consentChanged' : 'auth.consentMissing')}
            </p>
          )}
        </div>
        <Checkbox
          checked={value.marketing}
          onChange={(marketing) => onChange({ ...value, marketing })}
          label={t('auth.marketing')}
          description={t('auth.marketingHelp')}
        />
      </div>
    </>
  );
}
