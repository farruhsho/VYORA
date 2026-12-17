'use client';

import { PASSWORD_POLICY } from '@platform/contracts/dist/auth';
import { authRoutes } from '@platform/contracts/dist/routes/auth.routes';
import { useMutation } from '@tanstack/react-query';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { FormField, focusFirstError } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { asForm } from '@/features/account/request';
import { useI18n } from '@/i18n/provider';
import { track } from '@/lib/analytics/track';
import { apiFor } from '@/lib/api/client';
import { authPaths } from './addresses';
import { isCode, newPasswordError, passwordRefusal } from './fields';
import { StepError, StepTitle } from './parts';
import { SignInSteps, type StepProps } from './SignInSteps';

const api = apiFor({ auth: authRoutes });

/** The page behind the link in the reset mail. A new password signs in here and signs out everywhere else. */
export function ResetPassword({ token, next }: { token: string | undefined; next: string }) {
  const { t } = useI18n();
  const [changed, setChanged] = useState(false);
  useEffect(() => {
    // The secret must not stay in the address bar, the history or a screenshot.
    if (token) window.history.replaceState(null, '', window.location.pathname);
  }, [token]);
  if (!token) return <LinkEnded />;
  return (
    <SignInSteps
      next={next}
      summary={{ title: t('auth.resetDoneTitle'), body: t('auth.resetDoneBody') }}
      first={(props) =>
        // Somebody who starts over at the code step has the new password already, and the link is used up.
        changed ? (
          <PasswordChanged next={next} />
        ) : (
          <NewPassword
            {...props}
            token={token}
            onResult={(result) => {
              setChanged(true);
              props.onResult(result);
            }}
          />
        )
      }
    />
  );
}

function NewPassword({
  token,
  busy,
  notice,
  onResult,
}: StepProps & { notice: string | undefined; token: string }) {
  const { t } = useI18n();
  const form = useRef<HTMLFormElement>(null);
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [checked, setChecked] = useState(false);
  const reset = useMutation({
    mutationFn: () => api.auth.resetPassword({ body: { token, newPassword: password } }),
    ...asForm,
    onSuccess: onResult,
    onError: () => focusFirstError(form.current),
  });
  const refusal = passwordRefusal(t, reset.error);
  const passwordError = newPasswordError(t, password, PASSWORD_POLICY);
  const repeatError = password === repeat ? undefined : t('auth.repeatDifferent');

  if (isCode(reset.error, 'LINK_INVALID')) return <LinkEnded />;
  return (
    <form
      ref={form}
      noValidate
      className="grid gap-5"
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        setChecked(true);
        if (passwordError || repeatError) focusFirstError(form.current);
        else if (!reset.isPending && !busy) reset.mutate();
      }}
    >
      <StepTitle title={t('auth.resetTitle')} body={t('auth.resetBody')} />
      {notice && <Banner variant="warning" body={notice} />}
      {!refusal && <StepError error={reset.error} />}
      <FormField
        label={t('auth.newPassword')}
        helper={t('auth.passwordRule', { n: PASSWORD_POLICY.minLength })}
        error={refusal ?? (checked ? passwordError : undefined)}
        required
      >
        <Input
          type="password"
          name="new-password"
          autoComplete="new-password"
          value={password}
          onChange={(value) => {
            setPassword(value);
            if (refusal) reset.reset();
          }}
        />
      </FormField>
      <FormField label={t('auth.repeatPassword')} error={checked ? repeatError : undefined} required>
        <Input
          type="password"
          name="repeat-password"
          autoComplete="new-password"
          value={repeat}
          onChange={setRepeat}
        />
      </FormField>
      <Button
        type="submit"
        variant="primary"
        size="lg"
        fullWidth
        label={t('auth.resetSubmit')}
        loading={reset.isPending || busy}
      />
    </form>
  );
}

function LinkEnded() {
  const { t, path } = useI18n();
  useEffect(() => track('reset_link_invalid', {}), []);
  return (
    <div className="grid gap-6">
      <StepTitle title={t('auth.linkEndedTitle')} body={t('auth.resetEndedBody')} announce />
      <Button
        variant="primary"
        size="lg"
        fullWidth
        label={t('auth.sendNewLink')}
        href={path(authPaths.forgot)}
      />
    </div>
  );
}

function PasswordChanged({ next }: { next: string }) {
  const { t, path } = useI18n();
  return (
    <div className="grid gap-6">
      <StepTitle title={t('auth.resetDoneTitle')} body={t('auth.resetSignIn')} announce />
      <Button
        variant="primary"
        size="lg"
        fullWidth
        label={t('auth.signIn')}
        href={path(authPaths.login(next))}
      />
    </div>
  );
}
