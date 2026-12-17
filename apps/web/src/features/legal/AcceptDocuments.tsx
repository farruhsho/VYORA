'use client';

import type { LegalVersionRef, Me } from '@platform/contracts';
import { usersRoutes } from '@platform/contracts/dist/routes/users.routes';
import { useMutation } from '@tanstack/react-query';
import { CircleAlert } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { focusFirstError } from '@/components/ui/FormField';
import { StepError, StepTitle } from '@/features/auth/parts';
import { asForm } from '@/features/account/request';
import { useI18n } from '@/i18n/provider';
import { apiFor } from '@/lib/api/client';
import { useSession } from '@/lib/session/provider';
import { DocumentConsents } from './DocumentConsents';

const api = apiFor({ users: usersRoutes });

/** New terms. Who does not agree keeps the two ways out that BR-1412 promises: a copy of the data and the deletion. */
export function AcceptDocuments({ documents, next }: { documents: Me['pendingDocuments']; next: string }) {
  const { t, locale, path } = useI18n();
  const { signOut } = useSession();
  const form = useRef<HTMLFormElement>(null);
  const [accepted, setAccepted] = useState<ReadonlySet<LegalVersionRef['docType']>>(new Set());
  const [checked, setChecked] = useState(false);
  const errorId = useId();
  const missing = documents.filter(({ docType }) => !accepted.has(docType)).length;
  // The red box alone does not say it: colour is never the only sign of an error.
  const error = checked && missing > 0 ? t('account.acceptMissing', { n: missing }) : undefined;
  const accept = useMutation({
    mutationFn: () =>
      api.users.acceptLegalDocuments({
        body: {
          documents: documents.map(({ docType, version }) => ({ docType, version })),
          locale: locale.code,
        },
      }),
    ...asForm,
    // A full load, because what the account may do has changed.
    onSuccess: () => window.location.assign(next),
  });
  return (
    <form
      ref={form}
      noValidate
      className="mx-auto grid max-w-120 gap-6"
      onSubmit={(event) => {
        event.preventDefault();
        setChecked(true);
        if (missing > 0) focusFirstError(form.current);
        else if (!accept.isPending) accept.mutate();
      }}
    >
      <StepTitle title={t('account.acceptTitle')} body={t('account.acceptBody')} />
      <StepError error={accept.error} />
      <div role="group" aria-describedby={error ? errorId : undefined}>
        <DocumentConsents
          documents={documents}
          accepted={accepted}
          onChange={setAccepted}
          showErrors={checked}
        />
        {error && (
          <p id={errorId} role="alert" className="mt-2 flex items-start gap-1.5 text-body-sm text-danger">
            <CircleAlert size={16} strokeWidth={1.75} className="mt-0.5 shrink-0" aria-hidden />
            {error}
          </p>
        )}
      </div>
      <Button
        type="submit"
        variant="primary"
        size="lg"
        fullWidth
        label={t('account.acceptSubmit')}
        loading={accept.isPending || accept.isSuccess}
      />
      <div className="border-t border-line-subtle pt-4 text-body-sm text-fg-muted">
        <p>{t('account.acceptElse')}</p>
        <div className="mt-1 flex flex-wrap gap-x-6">
          <Button variant="link" label={t('account.exportTitle')} href={path('/settings/privacy')} />
          <Button variant="link" label={t('account.deleteTitle')} href={path('/settings/delete-account')} />
          <Button variant="link" label={t('nav.signOut')} onClick={() => void signOut()} />
        </div>
      </div>
    </form>
  );
}
