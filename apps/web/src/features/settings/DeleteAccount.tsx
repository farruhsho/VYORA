'use client';

import { usersRoutes } from '@platform/contracts/dist/routes/users.routes';
import { useMutation } from '@tanstack/react-query';
import { useRef, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/Button';
import { Checkbox } from '@/components/ui/Choice';
import { focusFirstError } from '@/components/ui/FormField';
import { RestoreAccount } from '@/features/account/RestoreAccount';
import { asForm } from '@/features/account/request';
import { useReauth, visibleError } from '@/features/account/useReauth';
import { StepError } from '@/features/auth/parts';
import { useI18n } from '@/i18n/provider';
import { apiFor } from '@/lib/api/client';
import { useSession } from '@/lib/session/provider';
import { SettingsPage } from './SettingsPage';

const api = apiFor({ users: usersRoutes });

const CONSEQUENCES = [
  'account.deleteLoseData',
  'account.deleteLoseAccess',
  'account.deleteStores',
  'account.deleteRestore',
] as const;

/** V24 and J-20: says what is lost before it asks, and asks for the password before it happens. */
export function DeleteAccount() {
  const { t, path } = useI18n();
  const { me } = useSession();
  const { confirmed, dialog } = useReauth();
  const form = useRef<HTMLFormElement>(null);
  const [understood, setUnderstood] = useState(false);
  const [checked, setChecked] = useState(false);
  const request = useMutation({
    ...asForm,
    mutationFn: () => confirmed(() => api.users.requestDeletion({ body: { acknowledgeConsequences: true } })),
  });

  if (request.data) return <RestoreAccount scheduledFor={request.data.deletionScheduledFor} announce />;
  return (
    <SettingsPage current="account" title={t('account.deleteTitle')} body={t('account.deleteBody')}>
      <form
        ref={form}
        noValidate
        className="grid gap-6"
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          setChecked(true);
          if (!understood) focusFirstError(form.current);
          else if (!request.isPending) request.mutate();
        }}
      >
        <ul className="grid list-disc gap-3 ps-5 text-body-md marker:text-fg-subtle">
          {CONSEQUENCES.map((key) => (
            <li key={key}>{t(key)}</li>
          ))}
        </ul>
        <p className="text-body-md text-fg-muted">
          {t.rich(
            'account.deleteCopyFirst',
            {},
            {
              a: (children, key) => (
                <a
                  key={key}
                  href={path('/settings/privacy#export')}
                  className="text-link underline underline-offset-4"
                >
                  {children}
                </a>
              ),
            },
          )}
        </p>
        <StepError error={visibleError(request.error)} />
        <Checkbox
          checked={understood}
          invalid={checked && !understood}
          onChange={setUnderstood}
          label={t('account.deleteUnderstood')}
          description={me?.email ? t('account.deleteWhich', { email: me.email }) : undefined}
        />
        <div className="flex flex-wrap gap-3">
          <Button
            type="submit"
            variant="danger"
            label={t('account.deleteSubmit')}
            loading={request.isPending}
          />
          <Button variant="ghost" label={t('common.cancel')} href={path('/settings/account')} />
        </div>
      </form>
      {dialog}
    </SettingsPage>
  );
}
