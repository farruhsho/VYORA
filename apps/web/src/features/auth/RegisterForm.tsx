'use client';

import type { AuthConfig, LegalVersionRef, RegisterResult } from '@platform/contracts';
import { authRoutes } from '@platform/contracts/dist/routes/auth.routes';
import { useMutation, useQuery } from '@tanstack/react-query';
import { CircleAlert } from 'lucide-react';
import { clsx } from 'clsx';
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Button } from '@/components/ui/Button';
import { Checkbox } from '@/components/ui/Choice';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { FormField, focusFirstError } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { LoadingRegion, Skeleton } from '@/components/ui/Skeleton';
import { routes } from '@/config/routes';
import { DocumentConsents } from '@/features/legal/DocumentConsents';
import { asForm } from '@/features/account/request';
import { useI18n } from '@/i18n/provider';
import { track } from '@/lib/analytics/track';
import { apiFor } from '@/lib/api/client';
import { authPaths } from './addresses';
import { AfterSignIn } from './AfterSignIn';
import { BirthMonth, birthMonthOf, type Birth } from './BirthMonth';
import { isCode, isEmail, newPasswordError, passwordRefusal } from './fields';
import { StepError, StepTitle } from './parts';
import { reasonText, type Reason } from './reason';
import { rememberRefusal, useRefused } from './refusal';

const api = apiFor({ auth: authRoutes });
const STEPS = 3;
/** From here on the whole form stands on one page (`md`). */
const WIDE = '(min-width: 52.5rem)';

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
  if (config.isError) return <ErrorState error={config.error} onRetry={() => void config.refetch()} />;
  if (!config.data) {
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

function Form({ config, next, reason }: { config: AuthConfig; next: string; reason: Reason | undefined }) {
  const { t, locale, path } = useI18n();
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => track('signup_view', { reason: reason ?? 'direct' }), [reason]);
  const [step, setStep] = useState(0);
  const [checked, setChecked] = useState(0);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [birth, setBirth] = useState<Birth>({ month: '', year: '' });
  const [accepted, setAccepted] = useState<ReadonlySet<LegalVersionRef['docType']>>(new Set());
  const [marketing, setMarketing] = useState(false);

  const register = useMutation({
    mutationFn: (birthMonth: string) =>
      api.auth.register({
        body: {
          email: email.trim(),
          password,
          displayName: name.trim() || undefined,
          birthMonth,
          acceptedDocuments: config.requiredDocuments,
          marketingEmailOptIn: marketing,
          uiLocale: locale.code,
        },
      }),
    ...asForm,
    onError: (error) => {
      if (isCode(error, 'REGISTRATION_REFUSED')) rememberRefusal();
      if (isCode(error, 'PASSWORD_REJECTED')) setStep(0);
    },
  });

  const refusal = passwordRefusal(t, register.error);
  // After the commit that marks the field, and after the step heading took the focus if that came first.
  useEffect(() => {
    if (refusal) focusFirstError(form.current);
  }, [refusal]);
  const problems: (string | boolean | undefined)[][] = [
    [!isEmail(email) && t('auth.emailInvalid'), newPasswordError(t, password, config.password)],
    [!birthMonthOf(birth)],
    [config.requiredDocuments.some(({ docType }) => !accepted.has(docType))],
  ];
  const isBroken = (index: number) => problems[index]!.some(Boolean);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (register.isPending) return;
    const wide = window.matchMedia(WIDE).matches;
    const last = wide ? STEPS - 1 : step;
    const broken = problems.findIndex((_, index) => index <= last && isBroken(index));
    setChecked(Math.max(checked, last + 1));
    if (broken >= 0) {
      setStep(broken);
      focusFirstError(form.current);
      return;
    }
    if (last < STEPS - 1) setStep(step + 1);
    else register.mutate(birthMonthOf(birth)!);
  };

  if (register.data) return <Registered result={register.data} email={email.trim()} next={next} />;
  const section = { step, count: STEPS };
  return (
    <form ref={form} onSubmit={submit} noValidate className="grid gap-6 md:gap-10">
      <StepTitle
        title={t('auth.registerTitle')}
        body={reason ? reasonText(t, reason) : t('auth.registerBody')}
      />
      {!refusal && <StepError error={register.error} />}

      <Section {...section} index={0} title={t('auth.stepAccount')}>
        <FormField
          label={t('auth.email')}
          error={checked > 0 ? (problems[0]![0] as string) || undefined : undefined}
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
        <FormField
          label={t('auth.password')}
          helper={t('auth.passwordRule', { n: config.password.minLength })}
          error={refusal ?? (checked > 0 ? (problems[0]![1] as string | undefined) : undefined)}
          required
        >
          <Input
            type="password"
            name="new-password"
            autoComplete="new-password"
            value={password}
            onChange={(value) => {
              setPassword(value);
              if (refusal) register.reset();
            }}
          />
        </FormField>
        <FormField label={t('auth.displayName')} helper={t('auth.displayNameHelp')}>
          <Input name="name" autoComplete="nickname" maxLength={50} value={name} onChange={setName} />
        </FormField>
      </Section>

      <Section {...section} index={1} title={t('auth.stepBirth')} body={t('auth.stepBirthBody')}>
        <BirthMonth value={birth} onChange={setBirth} showErrors={checked > 1} />
      </Section>

      <Section
        {...section}
        index={2}
        title={t('auth.stepConsent')}
        error={checked > 2 && isBroken(2) ? t('auth.consentMissing') : undefined}
      >
        <div>
          <DocumentConsents
            documents={config.requiredDocuments}
            accepted={accepted}
            onChange={setAccepted}
            showErrors={checked > 2}
          />
          <div className="mt-2 border-t border-line-subtle pt-2">
            <Checkbox
              checked={marketing}
              onChange={setMarketing}
              label={t('auth.marketing')}
              description={t('auth.marketingHelp')}
            />
          </div>
        </div>
      </Section>

      <div className="grid gap-3">
        {/* A phone goes step by step. From `md` everything is visible, so there is nothing to go on to. */}
        {step < STEPS - 1 && (
          <div className="md:hidden">
            <Button type="submit" variant="primary" size="lg" fullWidth label={t('common.next')} />
          </div>
        )}
        <div className={clsx(step < STEPS - 1 && 'max-md:hidden')}>
          <Button
            type="submit"
            variant="primary"
            size="lg"
            fullWidth
            label={t('auth.createAccount')}
            loading={register.isPending}
          />
        </div>
        {step > 0 && (
          <div className="md:hidden">
            <Button
              variant="ghost"
              size="lg"
              fullWidth
              label={t('common.back')}
              onClick={() => setStep(step - 1)}
            />
          </div>
        )}
      </div>
      <p className="text-center text-body-md text-fg-muted">
        {t('auth.haveAccount')}{' '}
        <Button variant="link" label={t('auth.signIn')} href={path(authPaths.login(next, reason))} />
      </p>
    </form>
  );
}

/** One screen of the wizard on a phone, one part of the page from `md`. */
function Section({
  index,
  step,
  count,
  title,
  body,
  error,
  children,
}: {
  index: number;
  step: number;
  count: number;
  title: string;
  body?: string;
  error?: string;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const id = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const isCurrent = index === step;
  const seen = useRef(isCurrent);
  useEffect(() => {
    // Only a change of the step moves the focus, not the first rendering, and never when an error waits for it.
    if (
      isCurrent &&
      !seen.current &&
      !heading.current?.closest('section')?.querySelector('[aria-invalid="true"]')
    ) {
      heading.current?.focus();
    }
    seen.current = isCurrent;
  }, [isCurrent]);
  return (
    <section
      aria-labelledby={`${id}-title`}
      aria-describedby={error ? `${id}-error` : undefined}
      role="group"
      className={clsx('grid gap-5', !isCurrent && 'max-md:hidden')}
    >
      <div>
        <p className="mb-1 text-body-sm text-fg-subtle md:hidden">
          {t('common.stepOf', { n: index + 1, total: count })}
        </p>
        <h2 ref={heading} id={`${id}-title`} tabIndex={-1} className="type-title-lg outline-none">
          {title}
        </h2>
        {body && <p className="mt-1 text-body-sm text-fg-muted">{body}</p>}
      </div>
      {children}
      {error && (
        <p id={`${id}-error`} role="alert" className="flex items-start gap-1.5 text-body-sm text-danger">
          <CircleAlert size={16} strokeWidth={1.75} className="mt-0.5 shrink-0" aria-hidden />
          {error}
        </p>
      )}
    </section>
  );
}

function Registered({ result, email, next }: { result: RegisterResult; email: string; next: string }) {
  const { t, path } = useI18n();
  if (result.status === 'AUTHENTICATED') {
    return (
      <AfterSignIn
        next={next}
        summary={{ title: t('auth.readyTitle'), body: t('auth.readyBody', { email }) }}
      />
    );
  }
  // The address may belong to somebody. The page says the same in every case and leaves the answer to the mail.
  return (
    <div className="grid gap-6">
      <StepTitle title={t('auth.checkEmailTitle')} body={t('auth.checkEmailBody', { email })} announce />
      <Button label={t('auth.signIn')} size="lg" fullWidth href={path(authPaths.login(next))} />
    </div>
  );
}
