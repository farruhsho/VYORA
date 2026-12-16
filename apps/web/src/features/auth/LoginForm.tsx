'use client';

import type { SignInResult } from '@platform/contracts';
import { authRoutes } from '@platform/contracts/dist/routes/auth.routes';
import { useMutation } from '@tanstack/react-query';
import { useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { RadioGroup } from '@/components/ui/Choice';
import { FormField, focusFirstError } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { deviceLabel } from '@/features/account/device';
import { useI18n } from '@/i18n/provider';
import { apiFor } from '@/lib/api/client';
import { ApiError, describeError } from '@/lib/api/errors';

const api = apiFor({ auth: authRoutes });

type Step = Exclude<SignInResult, { status: 'AUTHENTICATED' }>;

/** Sign-in with a password and everything that can follow: a code, or a choice of the device to sign out. */
export function LoginForm({ next }: { next: string }) {
  const { t } = useI18n();
  const [step, setStep] = useState<Step | null>(null);
  const [notice, setNotice] = useState<string>();
  const [done, setDone] = useState(false);

  const onResult = (result: SignInResult) => {
    setNotice(undefined);
    if (result.status === 'AUTHENTICATED') {
      setDone(true);
      // A full load: the new page starts with the new session and without any answer of the old one.
      window.location.assign(next);
    } else {
      setStep(result);
    }
  };
  const restart = (reason?: string) => {
    setStep(null);
    setNotice(reason);
  };

  if (step?.status === 'MFA_REQUIRED') {
    return (
      <CodeStep key={step.ticket} ticket={step.ticket} busy={done} onResult={onResult} onRestart={restart} />
    );
  }
  if (step?.status === 'DEVICE_LIMIT') {
    return <DeviceStep step={step} busy={done} onResult={onResult} onRestart={restart} />;
  }
  return (
    <PasswordStep
      busy={done}
      notice={step?.status === 'PROFILE_REQUIRED' ? t('auth.finishElsewhere') : notice}
      onResult={onResult}
    />
  );
}

interface StepProps {
  busy: boolean;
  onResult: (result: SignInResult) => void;
}

function PasswordStep({ busy, notice, onResult }: StepProps & { notice?: string }) {
  const { t } = useI18n();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [checked, setChecked] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const login = useMutation({
    mutationFn: () => api.auth.login({ body: { email: email.trim(), password } }),
    meta: { handlesError: true },
    onSuccess: onResult,
  });
  const emailError = checked && !/^\S+@\S+\.\S+$/.test(email.trim()) ? t('auth.emailInvalid') : undefined;
  const passwordError = checked && !password ? t('auth.passwordMissing') : undefined;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setChecked(true);
    if (!/^\S+@\S+\.\S+$/.test(email.trim()) || !password) {
      focusFirstError(form.current);
      return;
    }
    login.mutate();
  };
  return (
    <form ref={form} onSubmit={submit} noValidate className="grid gap-5">
      <StepTitle title={t('auth.signInTitle')} body={t('auth.signInBody')} />
      {notice && <Banner variant="warning" body={notice} />}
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
      <Button
        type="submit"
        variant="primary"
        size="lg"
        fullWidth
        label={t('auth.signIn')}
        loading={login.isPending || busy}
      />
    </form>
  );
}

function CodeStep({
  ticket,
  busy,
  onResult,
  onRestart,
}: StepProps & { ticket: string; onRestart: (reason?: string) => void }) {
  const { t } = useI18n();
  const [recovery, setRecovery] = useState(false);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string>();
  const verify = useMutation({
    mutationFn: (value: string) =>
      api.auth.mfaChallenge({
        body: { ticket, factor: { type: recovery ? 'RECOVERY_CODE' : 'TOTP', code: value } },
      }),
    meta: { handlesError: true },
    onSuccess: onResult,
    onError: (failure) => {
      if (ticketEnded(failure)) onRestart(describeError(t, failure).message);
      else setCode('');
    },
  });
  const submit = (value: string) => {
    const clean = value.replace(/\s/g, '');
    if (recovery ? !clean : !/^\d{6}$/.test(clean)) {
      setError(t(recovery ? 'auth.recoveryMissing' : 'auth.codeInvalid'));
      return;
    }
    setError(undefined);
    if (!verify.isPending) verify.mutate(clean);
  };
  return (
    <form
      noValidate
      className="grid gap-5"
      onSubmit={(event) => {
        event.preventDefault();
        submit(code);
      }}
    >
      <StepTitle title={t('auth.mfaTitle')} body={recovery ? undefined : t('auth.mfaBody')} />
      <StepError error={ticketEnded(verify.error) ? null : verify.error} />
      <FormField
        key={String(recovery)}
        label={t(recovery ? 'auth.recoveryCode' : 'auth.code')}
        error={error}
        required
      >
        <Input
          type={recovery ? 'text' : 'code'}
          name="code"
          autoComplete={recovery ? 'off' : 'one-time-code'}
          value={code}
          maxLength={recovery ? 32 : 6}
          onChange={(value) => {
            setCode(value);
            // The sixth digit sends the code.
            if (!recovery && /^\d{6}$/.test(value)) submit(value);
          }}
        />
      </FormField>
      <Button
        type="submit"
        variant="primary"
        size="lg"
        fullWidth
        label={t('auth.verify')}
        loading={verify.isPending || busy}
      />
      <div className="flex flex-wrap justify-between gap-2">
        <Button
          variant="link"
          label={t(recovery ? 'auth.useApp' : 'auth.useRecovery')}
          onClick={() => {
            setRecovery(!recovery);
            setCode('');
            setError(undefined);
            verify.reset();
          }}
        />
        <Button variant="link" label={t('auth.startOver')} onClick={() => onRestart()} />
      </div>
    </form>
  );
}

function DeviceStep({
  step,
  busy,
  onResult,
  onRestart,
}: StepProps & { step: Extract<Step, { status: 'DEVICE_LIMIT' }>; onRestart: (reason?: string) => void }) {
  const { t, format } = useI18n();
  const [sessionId, setSessionId] = useState(step.suggestedSessionId);
  const resolve = useMutation({
    mutationFn: () => api.auth.resolveDeviceLimit({ body: { ticket: step.ticket, sessionId } }),
    meta: { handlesError: true },
    onSuccess: onResult,
    onError: (failure) => {
      if (ticketEnded(failure)) onRestart(describeError(t, failure).message);
    },
  });
  return (
    <form
      className="grid gap-5"
      onSubmit={(event) => {
        event.preventDefault();
        resolve.mutate();
      }}
    >
      <StepTitle title={t('auth.deviceTitle')} body={t('auth.deviceBody')} />
      <StepError error={ticketEnded(resolve.error) ? null : resolve.error} />
      <RadioGroup
        label={t('account.devicesTitle')}
        hideLabel
        value={sessionId}
        onChange={setSessionId}
        options={step.sessions.map((session) => ({
          value: session.id,
          label: deviceLabel(t, session),
          description: t('account.lastSeen', { time: format.relative(session.lastSeenAt) }),
        }))}
      />
      <Button
        type="submit"
        variant="primary"
        size="lg"
        fullWidth
        label={t('auth.deviceSubmit')}
        loading={resolve.isPending || busy}
      />
      <Button variant="link" label={t('auth.startOver')} onClick={() => onRestart()} />
    </form>
  );
}

const ticketEnded = (error: unknown): boolean =>
  error instanceof ApiError && error.is('SIGN_IN_TICKET_INVALID');

function StepTitle({ title, body }: { title: string; body?: ReactNode }) {
  return (
    <header className="mb-3">
      <h1 className="type-display-md">{title}</h1>
      {body && <p className="mt-2 text-body-md text-fg-muted">{body}</p>}
    </header>
  );
}

function StepError({ error }: { error: unknown }) {
  const { t } = useI18n();
  if (!error) return null;
  const { message, reference } = describeError(t, error);
  return <Banner variant="danger" body={reference ? `${message} ${reference}` : message} />;
}
