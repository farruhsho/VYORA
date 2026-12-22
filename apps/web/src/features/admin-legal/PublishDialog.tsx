'use client';

import type { AdminLegalDocument } from '@platform/contracts';
import { useState } from 'react';
import { Banner } from '@/components/ui/Banner';
import { Checkbox } from '@/components/ui/Choice';
import { Dialog } from '@/components/ui/Dialog';
import { Skeleton } from '@/components/ui/Skeleton';
import { useLanguageName } from '@/features/admin-content/parts';
import { Failure, useOwnerChange } from '@/features/economy/parts';
import { useI18n } from '@/i18n/provider';
import { api, keys } from './api';
import { LAUNCH_CODES, useDocTypeName, useVersionTexts } from './parts';

/** The launch languages that have no text of this version. */
export const missingLocales = (texts: readonly Pick<AdminLegalDocument, 'locale'>[]): string[] => {
  const present = new Set(texts.map(({ locale }) => locale));
  return LAUNCH_CODES.filter((code) => !present.has(code));
};

/**
 * Publishing a version puts all its languages live at once and cannot be undone. A major version asks every account to
 * accept the text again (BR-1411), so the dialog says what happens, names the languages, asks for the founder's sign-off
 * of the text and then a fresh confirmation of the staff member (G-REAUTH).
 */
export function PublishDialog({
  doc,
  onClose,
}: {
  doc: Pick<AdminLegalDocument, 'docType' | 'version' | 'isMajorChange'>;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const docName = useDocTypeName();
  const language = useLanguageName();
  const texts = useVersionTexts(doc);
  const [agreed, setAgreed] = useState(false);
  const change = useOwnerChange({
    run: () =>
      api.admin.publishLegalVersion({
        body: { docType: doc.docType, version: doc.version, confirmIrreversible: true },
      }),
    invalidate: keys.documents,
    done: (result) =>
      result.documents[0]?.isMajorChange
        ? t('legalAdmin.publishDoneMajor', { n: result.usersToAccept })
        : t('legalAdmin.publishDone'),
  });
  const list = (codes: readonly string[]) => codes.map(language).join(', ');
  const present = texts.data ?? [];
  const missing = missingLocales(present);
  return (
    <>
      <Dialog
        open
        onClose={onClose}
        dismissible={!change.mutation.isPending}
        size="md"
        title={t('legalAdmin.publishTitle', { document: docName(doc.docType), version: doc.version })}
        secondaryAction={{ label: t('common.cancel'), onClick: onClose, disabled: change.mutation.isPending }}
        primaryAction={{
          label: t('legalAdmin.publish'),
          disabled: !agreed || !texts.data,
          loading: change.mutation.isPending,
          onClick: () => change.mutation.mutate(undefined, { onSuccess: onClose }),
          testId: 'app-legal-publish-confirm',
        }}
        testId="app-legal-publish-dialog"
      >
        <div className="grid gap-3 text-body-sm">
          <Banner variant="warning" live={false} body={t('legalAdmin.publishSignoff')} />
          <p data-testid="app-legal-publish-impact">
            {t(doc.isMajorChange ? 'legalAdmin.publishMajor' : 'legalAdmin.publishMinor')}
          </p>
          {texts.isError ? (
            <Failure error={texts.error} />
          ) : !texts.data ? (
            <Skeleton shape="row" />
          ) : (
            <>
              <p>
                {t('legalAdmin.publishLanguages', {
                  n: present.length,
                  list: list(present.map(({ locale }) => locale)),
                })}
              </p>
              {missing.length > 0 && (
                <p className="text-fg-muted">{t('legalAdmin.publishMissing', { list: list(missing) })}</p>
              )}
            </>
          )}
          <p className="text-fg-muted">{t('legalAdmin.publishIrreversible')}</p>
          <Checkbox
            checked={agreed}
            onChange={setAgreed}
            label={t('legalAdmin.publishConfirm')}
            testId="app-legal-publish-agree"
          />
          <Failure error={change.failure} explain={{ INVALID_STATE: t('legalAdmin.publishErrState') }} />
        </div>
      </Dialog>
      {change.dialog}
    </>
  );
}
