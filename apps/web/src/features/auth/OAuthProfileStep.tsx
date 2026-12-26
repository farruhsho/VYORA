'use client';

import type { SignInResult } from '@platform/contracts';
import { authRoutes } from '@platform/contracts/dist/routes/auth.routes';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/Button';
import { ErrorState } from '@/components/ui/ErrorState';
import { FormField, focusFirstError } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { LoadingRegion, Skeleton } from '@/components/ui/Skeleton';
import { routes } from '@/config/routes';
import { asForm } from '@/features/account/request';
import { useI18n } from '@/i18n/provider';
import { apiFor } from '@/lib/api/client';
import { isCode } from './fields';
import { StepError, StepTitle } from './parts';
import { rememberRefusal } from './refusal';
import { areDocumentsOld, NO_TERMS, SignUpTerms, termsOf, useAskAgain } from './SignUpTerms';

const api = apiFor({ auth: authRoutes });

type ProfileRequired = Extract<SignInResult, { status: 'PROFILE_REQUIRED' }>;

/**
 * First sign-in with Google or Apple: the same age gate and documents as the registration with a password (BR-1401,
 * BR-1410). Only then does the account exist.
 */
export function OAuthProfileStep({
  step,
  nameHint,
  busy,
  onResult,
  onRestart,
}: {
  step: ProfileRequired;
  nameHint: string | null;
  busy: boolean;
  onResult: (result: SignInResult) => void;
  onRestart: (reason?: string) => void;
}) {
  const { t, locale, path } = useI18n();
  const config = useQuery({
    queryKey: ['auth', 'config'],
    queryFn: ({ signal }) => api.auth.config(undefined, { signal }),
    staleTime: 60_000,
  });
  const form = useRef<HTMLFormElement>(null);
  const [name, setName] = useState(step.suggestedDisplayName ?? nameHint ?? '');
  const [terms, setTerms] = useState(NO_TERMS);
  const [checked, setChecked] = useState(false);
  const [refused, setRefused] = useState(false);
  const askAgain = useAskAgain(setTerms);

  const complete = useMutation({
    mutationFn: (answers: NonNullable<ReturnType<typeof termsOf>>) =>
      api.auth.completeOAuth({
        body: {
          ticket: step.ticket,
          displayName: name.trim() || undefined,
          ...answers,
          uiLocale: locale.code,
        },
      }),
    ...asForm,
    onSuccess: onResult,
    onError: (error) => {
      if (isCode(error, 'REGISTRATION_REFUSED')) {
        rememberRefusal();
        setRefused(true);
      } else if (isCode(error, 'SIGN_IN_TICKET_INVALID')) {
        onRestart(t('auth.oauthFailedBody'));
      } else {
        askAgain(error);
      }
    },
  });
  const documentsChanged = areDocumentsOld(complete.error);
  // After the commit that empties the boxes.
  useEffect(() => {
    if (documentsChanged) focusFirstError(form.current);
  }, [documentsChanged]);

  if (refused) {
    return (
      <div className="grid gap-6">
        <StepTitle title={t('auth.refusedTitle')} body={t('auth.refusedBody')} announce />
        <Button label={t('auth.backToCatalog')} size="lg" fullWidth href={path(routes.discover)} />
      </div>
    );
  }
  if (!config.data) {
    // Only the first question. When a later one fails, the step stays with everything that was typed.
    if (config.isError) return <ErrorState error={config.error} onRetry={() => void config.refetch()} />;
    return (
      <LoadingRegion className="grid gap-5">
        <Skeleton shape="title" />
        <Skeleton shape="row" />
        <Skeleton shape="row" />
      </LoadingRegion>
    );
  }
  const documents = config.data.requiredDocuments;
  const answers = termsOf(terms, documents);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setChecked(true);
    if (!answers) {
      focusFirstError(form.current);
      return;
    }
    if (!complete.isPending && !busy) complete.mutate(answers);
  };
  return (
    <form ref={form} onSubmit={submit} noValidate className="grid gap-5">
      <StepTitle title={t('auth.oauthProfileTitle')} body={t('auth.oauthProfileBody')} announce />
      <FormField label={t('auth.displayName')} helper={t('auth.displayNameHelp')}>
        <Input name="name" autoComplete="nickname" maxLength={50} value={name} onChange={setName} />
      </FormField>
      <SignUpTerms
        documents={documents}
        value={terms}
        onChange={setTerms}
        showErrors={checked}
        documentsChanged={documentsChanged}
      />
      {!documentsChanged && <StepError error={complete.error} />}
      <Button
        type="submit"
        variant="primary"
        size="lg"
        fullWidth
        label={t('auth.createAccount')}
        loading={complete.isPending || busy}
      />
    </form>
  );
}
