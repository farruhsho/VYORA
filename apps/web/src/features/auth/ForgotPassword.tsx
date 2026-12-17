'use client';

import { authRoutes } from '@platform/contracts/dist/routes/auth.routes';
import { useMutation } from '@tanstack/react-query';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/Button';
import { FormField, focusFirstError } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { asForm } from '@/features/account/request';
import { useI18n } from '@/i18n/provider';
import { apiFor } from '@/lib/api/client';
import { authPaths } from './addresses';
import { isEmail } from './fields';
import { StepError, StepTitle } from './parts';

const api = apiFor({ auth: authRoutes });
const RESEND_AFTER_S = 60;

/** V27. The answer is the same for every address, so nobody learns who has an account. */
export function ForgotPassword() {
  const { t, path } = useI18n();
  const form = useRef<HTMLFormElement>(null);
  const [email, setEmail] = useState('');
  const [checked, setChecked] = useState(false);
  const [sent, setSent] = useState(false);
  const send = useMutation({
    mutationFn: () => api.auth.forgotPassword({ body: { email: email.trim() } }),
    ...asForm,
    onSuccess: () => setSent(true),
  });

  if (sent) return <Sent error={send.error} pending={send.isPending} onResend={() => send.mutate()} />;
  return (
    <form
      ref={form}
      noValidate
      className="grid gap-5"
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        setChecked(true);
        if (!isEmail(email)) focusFirstError(form.current);
        else if (!send.isPending) send.mutate();
      }}
    >
      <StepTitle title={t('auth.forgotTitle')} body={t('auth.forgotBody')} />
      <StepError error={send.error} />
      <FormField
        label={t('auth.email')}
        error={checked && !isEmail(email) ? t('auth.emailInvalid') : undefined}
        required
      >
        <Input
          type="email"
          name="email"
          autoComplete="username"
          placeholder={t('auth.emailHint')}
          value={email}
          onChange={setEmail}
        />
      </FormField>
      <Button
        type="submit"
        variant="primary"
        size="lg"
        fullWidth
        label={t('auth.sendLink')}
        loading={send.isPending}
      />
      <Button variant="link" label={t('auth.backToSignIn')} href={path(authPaths.login())} />
    </form>
  );
}

function Sent({ error, pending, onResend }: { error: unknown; pending: boolean; onResend: () => void }) {
  const { t, path } = useI18n();
  const id = useId();
  const [left, setLeft] = useState(RESEND_AFTER_S);
  const waiting = left > 0;
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => setLeft((seconds) => seconds - 1), 1000);
    return () => clearInterval(timer);
  }, [waiting]);
  return (
    <div className="grid gap-5">
      <StepTitle title={t('auth.sentTitle')} body={t('auth.sentBody')} announce />
      <StepError error={error} />
      <div className="grid gap-2">
        <Button
          size="lg"
          fullWidth
          label={t('auth.sendAgain')}
          disabled={waiting}
          describedBy={waiting ? id : undefined}
          loading={pending}
          onClick={() => {
            setLeft(RESEND_AFTER_S);
            onResend();
          }}
        />
        {waiting && (
          <p id={id} className="text-center text-body-sm text-fg-muted tabular-nums">
            {t('auth.sendAgainIn', { time: t('common.seconds', { n: left }) })}
          </p>
        )}
      </div>
      <Button variant="link" label={t('auth.backToSignIn')} href={path(authPaths.login())} />
    </div>
  );
}
