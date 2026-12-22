'use client';

import type { AuthConfig } from '@platform/contracts';
import { authRoutes } from '@platform/contracts/dist/routes/auth.routes';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { FormField, focusFirstError } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { LoadingRegion, Skeleton } from '@/components/ui/Skeleton';
import { routes } from '@/config/routes';
import { asForm } from '@/features/account/request';
import { useI18n } from '@/i18n/provider';
import { track } from '@/lib/analytics/track';
import { apiFor } from '@/lib/api/client';
import { authPaths } from './addresses';
import { AfterSignIn } from './AfterSignIn';
import { isCode, isEmail, newPasswordError, passwordRefusal } from './fields';
import { OAuthButtons } from './OAuthButtons';
import { StepError, StepTitle } from './parts';
import { reasonText, type Reason } from './reason';
import { rememberRefusal, useRefused } from './refusal';
import { areDocumentsOld, NO_TERMS, SignUpTerms, termsOf, useAskAgain } from './SignUpTerms';

const api = apiFor({ auth: authRoutes });

/** V26. */
export function RegisterForm({ next, reason }: { next: string; reason?: Reason }) {
  const { t, path } = useI18n();
  const refused = useRefused();
  const config = useQuery({
    queryKey: ['auth', 'config'],
    queryFn: ({ signal }) => api.auth.config(undefined, { signal }),
    staleTime: 60_000,
    enabled: !refused,
  });

  if (refused) return <Refused />;
  if (!config.data) {
    // Only the first question. When a later one fails, the form stays with everything that was typed.
    if (config.isError) return <ErrorState error={config.error} onRetry={() => void config.refetch()} />;
    return (
      <LoadingRegion className="grid gap-5">
        <Skeleton shape="title" />
        {Array.from({ length: 4 }, (_, index) => (
          <Skeleton key={index} shape="row" />
        ))}
      </LoadingRegion>
    );
  }
  if (!config.data.registrationOpen) {
    return (
      <EmptyState
        variant="permission"
        level={1}
        title={t('auth.closedTitle')}
        body={t('auth.closedBody')}
        action={{ label: t('auth.signIn'), href: path(authPaths.login(next)) }}
      />
    );
  }
  return <Form config={config.data} next={next} reason={reason} />;
}

/** The same words for every refusal: the page does not say that it was the age (BR-1401). */
function Refused() {
  const { t, path } = useI18n();
  return (
    <div className="grid gap-6">
      <StepTitle title={t('auth.refusedTitle')} body={t('auth.refusedBody')} announce />
      <Button label={t('auth.backToCatalog')} size="lg" fullWidth href={path(routes.discover)} />
    </div>
  );
}

/** One screen for everything: address, password, month of birth and the required texts (V26). */
function Form({ config, next, reason }: { config: AuthConfig; next: string; reason: Reason | undefined }) {
  const { t, locale, path } = useI18n();
  const form = useRef<HTMLFormElement>(null);
  const send = useRef<HTMLDivElement>(null);
  useEffect(() => track('signup_view', { reason: reason ?? 'direct' }), [reason]);
  const [checked, setChecked] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [terms, setTerms] = useState(NO_TERMS);
  const askAgain = useAskAgain(setTerms);
  const documents = config.requiredDocuments;

  const register = useMutation({
    mutationFn: (answers: NonNullable<ReturnType<typeof termsOf>>) =>
      api.auth.register({ body: { email: email.trim(), password, ...answers, uiLocale: locale.code } }),
    ...asForm,
    onError: (error) => {
      if (isCode(error, 'REGISTRATION_REFUSED')) rememberRefusal();
      askAgain(error);
    },
  });

  const refusal = passwordRefusal(t, register.error);
  const documentsChanged = areDocumentsOld(register.error);
  // After the commit that marks the field.
  useEffect(() => {
    if (refusal || documentsChanged) focusFirstError(form.current);
  }, [refusal, documentsChanged]);
  const failure = !refusal && !documentsChanged && register.error;
  useEffect(() => {
    // The error stands above the button and pushes it down: on a phone both have to stay on the screen.
    if (failure) send.current?.scrollIntoView?.({ block: 'nearest' });
  }, [failure]);
  const emailError = isEmail(email) ? undefined : t('auth.emailInvalid');
  const passwordError = newPasswordError(t, password, config.password);
  const answers = termsOf(terms, documents);
  const isComplete = !emailError && !passwordError && answers !== undefined;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (register.isPending || register.isSuccess) return;
    setChecked(true);
    if (isComplete) register.mutate(answers);
    else focusFirstError(form.current);
  };
  /** "Next" on the keyboard of a phone: it goes to the next field and does not send a form that is half empty. */
  const onKeyDown = (event: KeyboardEvent<HTMLFormElement>) => {
    const field = event.target;
    if (event.key !== 'Enter' || checked || isComplete) return;
    if (!(field instanceof HTMLInputElement) || field.type === 'checkbox') return;
    const fields = [...event.currentTarget.querySelectorAll<HTMLElement>('input, select')];
    event.preventDefault();
    fields[fields.indexOf(field) + 1]?.focus();
  };

  if (register.data?.status === 'CHECK_EMAIL') return <CheckEmail email={email.trim()} next={next} />;
  return (
    <form ref={form} onSubmit={submit} onKeyDown={onKeyDown} noValidate className="grid gap-5">
      <StepTitle
        title={t('auth.registerTitle')}
        body={reason ? reasonText(t, reason) : t('auth.registerBody')}
      />
      <OAuthButtons next={next} />
      <FormField label={t('auth.email')} error={checked ? emailError : undefined} required="silent">
        <Input
          type="email"
          name="email"
          autoComplete="username"
          enterKeyHint="next"
          placeholder={t('auth.emailHint')}
          value={email}
          onChange={setEmail}
        />
      </FormField>
      <FormField
        label={t('auth.password')}
        // The error says the same, so one of the two is enough.
        helper={
          checked && passwordError ? undefined : t('auth.passwordRule', { n: config.password.minLength })
        }
        error={refusal ?? (checked ? passwordError : undefined)}
        required="silent"
      >
        <Input
          type="password"
          name="new-password"
          autoComplete="new-password"
          enterKeyHint="next"
          value={password}
          onChange={(value) => {
            setPassword(value);
            if (refusal) register.reset();
          }}
        />
      </FormField>
      <SignUpTerms
        documents={documents}
        value={terms}
        onChange={setTerms}
        showErrors={checked}
        documentsChanged={documentsChanged}
      />
      {/* Here and not at the top: on a phone the top of the form is out of sight when the button is pressed. */}
      {failure && <StepError error={failure} />}
      <div ref={send} className="grid gap-2">
        <Button
          type="submit"
          variant="primary"
          size="lg"
          fullWidth
          label={t('auth.createAccount')}
          loading={register.isPending || register.isSuccess}
        />
        <p className="text-center text-body-sm text-fg-muted">{t('auth.confirmLater')}</p>
      </div>
      <p className="text-center text-body-md text-fg-muted">
        {t('auth.haveAccount')}{' '}
        <Button variant="link" label={t('auth.signIn')} href={path(authPaths.login(next, reason))} />
      </p>
      {/* Straight back to the episode. Only the question about the progress of this device comes in between (BR-750). */}
      {register.data?.status === 'AUTHENTICATED' && <AfterSignIn next={next} />}
    </form>
  );
}

/** The address may belong to somebody. The page says the same in every case and leaves the answer to the mail. */
function CheckEmail({ email, next }: { email: string; next: string }) {
  const { t, path } = useI18n();
  return (
    <div className="grid gap-6">
      <StepTitle title={t('auth.checkEmailTitle')} body={t('auth.checkEmailBody', { email })} announce />
      <Button label={t('auth.signIn')} size="lg" fullWidth href={path(authPaths.login(next))} />
    </div>
  );
}
