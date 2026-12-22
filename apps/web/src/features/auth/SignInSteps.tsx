'use client';

import type { SignInResult } from '@platform/contracts';
import { authRoutes } from '@platform/contracts/dist/routes/auth.routes';
import { useMutation } from '@tanstack/react-query';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/Button';
import { RadioGroup } from '@/components/ui/Choice';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { deviceLabel } from '@/features/account/device';
import { asForm } from '@/features/account/request';
import { useI18n } from '@/i18n/provider';
import { apiFor } from '@/lib/api/client';
import { describeError } from '@/lib/api/errors';
import { AfterSignIn } from './AfterSignIn';
import { isCode } from './fields';
import { OAuthProfileStep } from './OAuthProfileStep';
import { StepError, StepTitle } from './parts';

const api = apiFor({ auth: authRoutes });

type Step = Exclude<SignInResult, { status: 'AUTHENTICATED' }>;

export interface StepProps {
  /** True while the next page loads. */
  busy: boolean;
  onResult: (result: SignInResult) => void;
}

/**
 * Everything that can follow the first step of a sign-in, whatever that step was (a password, a new password): a code,
 * a choice of the device to sign out, and then the questions that come before the page the person wanted.
 */
export function SignInSteps({
  next,
  summary,
  first,
  nameHint = null,
}: {
  next: string;
  /** A name the provider sent outside of the token (Apple, first sign-in only). */
  nameHint?: string | null;
  /** Says what happened and waits for a tap, instead of going on at once. */
  summary?: { title: string; body: string };
  first: (props: StepProps & { notice: string | undefined }) => ReactNode;
}) {
  const [step, setStep] = useState<Step | null>(null);
  const [notice, setNotice] = useState<string>();
  const [signedIn, setSignedIn] = useState(false);

  const onResult = (result: SignInResult) => {
    setNotice(undefined);
    if (result.status === 'AUTHENTICATED') setSignedIn(true);
    else setStep(result);
  };
  const restart = (reason?: string) => {
    setStep(null);
    setNotice(reason);
  };
  const props = { busy: signedIn, onResult };

  if (signedIn && summary) return <AfterSignIn next={next} summary={summary} />;
  return (
    <>
      {step?.status === 'MFA_REQUIRED' ? (
        <CodeStep key={step.ticket} {...props} ticket={step.ticket} onRestart={restart} />
      ) : step?.status === 'DEVICE_LIMIT' ? (
        <DeviceStep {...props} step={step} onRestart={restart} />
      ) : step?.status === 'PROFILE_REQUIRED' ? (
        <OAuthProfileStep {...props} step={step} nameHint={nameHint} onRestart={restart} />
      ) : (
        first({ ...props, notice })
      )}
      {signedIn && <AfterSignIn next={next} />}
    </>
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
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => field.current?.focus(), [recovery]);
  const verify = useMutation({
    mutationFn: (value: string) =>
      api.auth.mfaChallenge({
        body: { ticket, factor: { type: recovery ? 'RECOVERY_CODE' : 'TOTP', code: value } },
      }),
    ...asForm,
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
          ref={field}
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
    ...asForm,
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
      <StepTitle title={t('auth.deviceTitle')} body={t('auth.deviceBody')} announce />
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

const ticketEnded = (error: unknown): boolean => isCode(error, 'SIGN_IN_TICKET_INVALID');
