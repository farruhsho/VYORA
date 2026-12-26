'use client';

import { authRoutes } from '@platform/contracts/dist/routes/auth.routes';
import { useMutation } from '@tanstack/react-query';
import { useRef, useState, type FormEvent } from 'react';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { FormField, focusFirstError } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { asForm } from '@/features/account/request';
import { useI18n } from '@/i18n/provider';
import { track } from '@/lib/analytics/track';
import { apiFor } from '@/lib/api/client';
import { ApiError } from '@/lib/api/errors';
import { authPaths } from './addresses';
import { isEmail } from './fields';
import { OAuthButtons } from './OAuthButtons';
import { StepError, StepTitle } from './parts';
import { reasonText, type Reason } from './reason';
import { SignInSteps, type StepProps } from './SignInSteps';

const api = apiFor({ auth: authRoutes });

/** V25. Sign-in with a password. */
export function LoginForm({ next, reason }: { next: string; reason?: Reason }) {
  return (
    <SignInSteps next={next} first={(props) => <PasswordStep {...props} next={next} reason={reason} />} />
  );
}

function PasswordStep({
  busy,
  notice,
  onResult,
  next,
  reason,
}: StepProps & { notice: string | undefined; next: string; reason: Reason | undefined }) {
  const { t, path } = useI18n();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [checked, setChecked] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const login = useMutation({
    mutationFn: () => api.auth.login({ body: { email: email.trim(), password } }),
    ...asForm,
    onSuccess: onResult,
    onError: (error) => track('login_failed', { code: error instanceof ApiError ? error.code : 'UNKNOWN' }),
  });
  const emailError = checked && !isEmail(email) ? t('auth.emailInvalid') : undefined;
  const passwordError = checked && !password ? t('auth.passwordMissing') : undefined;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setChecked(true);
    if (!isEmail(email) || !password) {
      focusFirstError(form.current);
      return;
    }
    if (!login.isPending && !busy) login.mutate();
  };
  return (
    <form ref={form} onSubmit={submit} noValidate className="grid gap-5">
      <StepTitle title={t(reason ? 'auth.signInAskedTitle' : 'auth.signInTitle')} body={reason ? reasonText(t, reason) : t('auth.signInBody')} />
      {notice && <Banner variant="warning" body={notice} />}
      <OAuthButtons next={next} />
      <StepError error={login.error} />
      <FormField label={t('auth.email')} error={emailError} required>
        <Input
          type="email"
          name="email"
          autoComplete="username"
          placeholder={t('auth.emailHint')}
          value={email}
          onChange={setEmail}
        />
      </FormField>
      <FormField label={t('auth.password')} error={passwordError} required>
        <Input
          type="password"
          name="password"
          autoComplete="current-password"
          value={password}
          onChange={setPassword}
        />
      </FormField>
      <div className="-my-3">
        <Button variant="link" label={t('auth.forgot')} href={path(authPaths.forgot)} />
      </div>
      <Button
        type="submit"
        variant="primary"
        size="lg"
        fullWidth
        label={t('auth.signIn')}
        loading={login.isPending || busy}
      />
      <p className="text-center text-body-md text-fg-muted">
        {t('auth.newHere')}{' '}
        <Button
          variant="link"
          label={t('auth.createAccount')}
          href={path(authPaths.register(next, reason))}
        />
      </p>
    </form>
  );
}
