'use client';

import { PASSWORD_POLICY } from '@platform/contracts/dist/auth';
import { authRoutes } from '@platform/contracts/dist/routes/auth.routes';
import { usersRoutes } from '@platform/contracts/dist/routes/users.routes';
import { useMutation } from '@tanstack/react-query';
import { useRef, useState, type FormEvent } from 'react';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { Switch } from '@/components/ui/Choice';
import { ConfirmDialog } from '@/components/ui/Dialog';
import { FormField, focusFirstError } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { LoadingRegion, Skeleton } from '@/components/ui/Skeleton';
import { QueryView } from '@/features/account/QueryView';
import { asAction, asForm } from '@/features/account/request';
import { useReauth, visibleError } from '@/features/account/useReauth';
import { isEmail, newPasswordError, passwordRefusal } from '@/features/auth/fields';
import { StepError } from '@/features/auth/parts';
import { hasAnswered, useConsents } from '@/features/legal/useConsents';
import { useI18n } from '@/i18n/provider';
import { apiFor } from '@/lib/api/client';
import { useSession } from '@/lib/session/provider';
import { forgetTabDrafts } from '@/lib/utils/storage';
import { Rows } from './Rows';
import { SettingsPage, SettingsSection } from './SettingsPage';

const api = apiFor({ auth: authRoutes, users: usersRoutes });

/** V24, account: address, password, marketing mail, sign out everywhere, deletion. */
export function AccountSettings() {
  const { t, path } = useI18n();
  return (
    <SettingsPage current="account" title={t('account.title')}>
      <EmailSection />
      <PasswordSection />
      <MarketingSection />
      <SignOutSection />
      <Rows
        rows={[
          {
            href: path('/settings/delete-account'),
            label: t('account.deleteTitle'),
            hint: t('account.deleteHint'),
          },
        ]}
      />
    </SettingsPage>
  );
}

function EmailSection() {
  const { t } = useI18n();
  const { me } = useSession();
  const { confirmed, dialog } = useReauth();
  const form = useRef<HTMLFormElement>(null);
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [checked, setChecked] = useState(false);
  const change = useMutation({
    ...asForm,
    mutationFn: (newEmail: string) => confirmed(() => api.users.requestEmailChange({ body: { newEmail } })),
    onSuccess: () => setOpen(false),
  });
  const same = email.trim().toLowerCase() === me?.email?.toLowerCase();
  const error = !isEmail(email) ? t('auth.emailInvalid') : same ? t('account.emailSame') : undefined;

  return (
    <SettingsSection
      title={t('account.emailTitle')}
      body={
        <span className="[overflow-wrap:anywhere]" dir="ltr">
          {me?.email}
        </span>
      }
    >
      {change.isSuccess && (
        <div className="mb-4">
          <Banner variant="success" body={t('account.emailSent', { email: change.variables })} />
        </div>
      )}
      {!open ? (
        <Button
          label={t('account.emailChange')}
          onClick={() => {
            setEmail('');
            setChecked(false);
            change.reset();
            setOpen(true);
          }}
        />
      ) : (
        <form
          ref={form}
          noValidate
          className="grid max-w-100 gap-4"
          onSubmit={(event: FormEvent) => {
            event.preventDefault();
            setChecked(true);
            if (error) focusFirstError(form.current);
            else if (!change.isPending) change.mutate(email.trim());
          }}
        >
          <StepError error={visibleError(change.error)} />
          <FormField
            label={t('account.emailNew')}
            helper={t('account.emailHelp')}
            error={checked ? error : undefined}
          >
            <Input type="email" name="email" autoComplete="email" value={email} onChange={setEmail} />
          </FormField>
          <div className="flex flex-wrap gap-3">
            <Button type="submit" variant="primary" label={t('auth.sendLink')} loading={change.isPending} />
            <Button variant="ghost" label={t('common.cancel')} onClick={() => setOpen(false)} />
          </div>
        </form>
      )}
      {dialog}
    </SettingsSection>
  );
}

function PasswordSection() {
  const { t } = useI18n();
  const { me } = useSession();
  const { confirmed, dialog } = useReauth();
  const form = useRef<HTMLFormElement>(null);
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [checked, setChecked] = useState(false);
  const change = useMutation({
    ...asForm,
    mutationFn: () => confirmed(() => api.users.changePassword({ body: { newPassword: password } })),
    onSuccess: () => {
      setOpen(false);
      setPassword('');
      setRepeat('');
    },
    onError: () => focusFirstError(form.current),
  });
  const refusal = passwordRefusal(t, change.error);
  const passwordError = newPasswordError(t, password, PASSWORD_POLICY);
  const repeatError = password === repeat ? undefined : t('auth.repeatDifferent');

  return (
    <SettingsSection id="password" title={t('auth.password')} body={t('account.passwordBody')}>
      {change.isSuccess && (
        <div className="mb-4">
          <Banner variant="success" body={t('account.passwordChanged')} />
        </div>
      )}
      {!open ? (
        <Button
          label={t('account.passwordChange')}
          onClick={() => {
            setChecked(false);
            change.reset();
            setOpen(true);
          }}
        />
      ) : (
        <form
          ref={form}
          noValidate
          className="grid max-w-100 gap-4"
          onSubmit={(event: FormEvent) => {
            event.preventDefault();
            setChecked(true);
            if (passwordError || repeatError) focusFirstError(form.current);
            else if (!change.isPending) change.mutate();
          }}
        >
          {!refusal && <StepError error={visibleError(change.error)} />}
          {/* Tells a password manager which entry it has to update. */}
          <input type="text" name="username" autoComplete="username" defaultValue={me?.email ?? ''} hidden />
          <FormField
            label={t('auth.newPassword')}
            helper={t('auth.passwordRule', { n: PASSWORD_POLICY.minLength })}
            error={refusal ?? (checked ? passwordError : undefined)}
          >
            <Input
              type="password"
              name="new-password"
              autoComplete="new-password"
              value={password}
              onChange={(value) => {
                setPassword(value);
                if (refusal) change.reset();
              }}
            />
          </FormField>
          <FormField label={t('auth.repeatPassword')} error={checked ? repeatError : undefined}>
            <Input
              type="password"
              name="repeat-password"
              autoComplete="new-password"
              value={repeat}
              onChange={setRepeat}
            />
          </FormField>
          <div className="flex flex-wrap gap-3">
            <Button
              type="submit"
              variant="primary"
              label={t('auth.resetSubmit')}
              loading={change.isPending}
            />
            <Button variant="ghost" label={t('common.cancel')} onClick={() => setOpen(false)} />
          </div>
        </form>
      )}
      {dialog}
    </SettingsSection>
  );
}

/** Consent to advertising mail. It was a separate box at the registration, and it ends as easily as it began. */
function MarketingSection() {
  const { t } = useI18n();
  const { query, record } = useConsents();
  return (
    <SettingsSection title={t('account.mailTitle')}>
      <QueryView
        query={query}
        compact
        skeleton={
          <LoadingRegion>
            <Skeleton shape="row" />
          </LoadingRegion>
        }
      >
        {(state) => {
          const granted =
            hasAnswered(state, 'MARKETING_EMAIL') &&
            state.consents.some(({ purpose, granted: on }) => purpose === 'MARKETING_EMAIL' && on);
          return (
            <Switch
              label={t('account.mailMarketing')}
              description={t('account.mailMarketingHelp')}
              checked={record.isPending ? record.variables.choices[0]!.granted : granted}
              onChange={(on) => record.mutate({ choices: [{ purpose: 'MARKETING_EMAIL', granted: on }] })}
            />
          );
        }}
      </QueryView>
    </SettingsSection>
  );
}

function SignOutSection() {
  const { t, path } = useI18n();
  const { signOut } = useSession();
  const [open, setOpen] = useState(false);
  const everywhere = useMutation({
    ...asAction,
    mutationFn: () => api.auth.logoutAll({ body: { keepCurrent: false } }),
    onSuccess: () => {
      forgetTabDrafts();
      window.location.assign(path('/'));
    },
  });
  return (
    <SettingsSection title={t('nav.signOut')}>
      <div className="flex flex-wrap gap-3">
        <Button label={t('account.signOutHere')} onClick={() => void signOut()} />
        <Button label={t('account.signOutEverywhere')} onClick={() => setOpen(true)} />
      </div>
      <ConfirmDialog
        open={open}
        onClose={() => setOpen(false)}
        title={t('account.signOutEverywhereTitle')}
        body={t('account.signOutEverywhereBody')}
        confirmLabel={t('account.signOutEverywhere')}
        loading={everywhere.isPending || everywhere.isSuccess}
        onConfirm={() => everywhere.mutate()}
      />
    </SettingsSection>
  );
}
