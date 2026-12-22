'use client';

import { authRoutes } from '@platform/contracts/dist/routes/auth.routes';
import { useMutation } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Spinner } from '@/components/ui/Spinner';
import { routes } from '@/config/routes';
import { asForm } from '@/features/account/request';
import { useI18n } from '@/i18n/provider';
import { track } from '@/lib/analytics/track';
import { apiFor } from '@/lib/api/client';
import { safeNext } from '@/lib/session/next-path';
import { authPaths } from './addresses';
import { readCallback, type CallbackResult } from './oauth';
import { StepError, StepTitle } from './parts';
import { SignInSteps, type StepProps } from './SignInSteps';

const api = apiFor({ auth: authRoutes });

/** Back from Google or Apple: check the state of this tab, then sign in like with a password. */
export function OAuthCallback() {
  const { t, path } = useI18n();
  const [read, setRead] = useState<CallbackResult | null>(null);
  const once = useRef(false);
  useEffect(() => {
    if (once.current) return;
    once.current = true;
    const result = readCallback(window.location.hash, window.sessionStorage);
    // The token must not stay in the address bar or in the history.
    window.history.replaceState(null, '', window.location.pathname);
    setRead(result);
  }, []);

  if (!read) {
    return (
      <div className="grid justify-items-center gap-4 py-10">
        <Spinner size={28} label={t('auth.oauthWorking')} />
      </div>
    );
  }
  if (!read.ok) {
    return (
      <div className="grid gap-6">
        <StepTitle
          title={t(read.reason === 'CANCELLED' ? 'auth.oauthCancelledTitle' : 'auth.oauthFailedTitle')}
          body={t(read.reason === 'CANCELLED' ? 'auth.oauthCancelledBody' : 'auth.oauthFailedBody')}
          announce
        />
        <Button variant="primary" size="lg" fullWidth label={t('auth.signIn')} href={path(authPaths.login())} />
      </div>
    );
  }
  const next = safeNext(read.next, path(routes.discover));
  return (
    <SignInSteps
      next={next}
      nameHint={read.name}
      first={(props) => <ProviderStep {...props} result={read} />}
    />
  );
}

function ProviderStep({
  busy,
  notice,
  onResult,
  result,
}: StepProps & { notice: string | undefined; result: Extract<CallbackResult, { ok: true }> }) {
  const { t, path } = useI18n();
  const signIn = useMutation({
    mutationFn: () => api.auth.oauthSignIn({ params: { provider: result.provider }, body: result.credential }),
    ...asForm,
    onSuccess: onResult,
    onError: () => track('login_failed', { code: 'OAUTH' }),
  });
  const sent = useRef(false);
  useEffect(() => {
    if (sent.current) return;
    sent.current = true;
    signIn.mutate();
  }, [signIn]);

  if (signIn.isError || notice) {
    return (
      <div className="grid gap-6">
        <StepTitle title={t('auth.oauthFailedTitle')} announce />
        <StepError error={signIn.error} />
        {notice && <p className="text-body-md text-fg-muted">{notice}</p>}
        <Button variant="primary" size="lg" fullWidth label={t('auth.signIn')} href={path(authPaths.login())} />
      </div>
    );
  }
  return (
    <div className="grid justify-items-center gap-4 py-10">
      <Spinner size={28} label={t('auth.oauthWorking')} />
      {busy && <span className="sr-only">{t('auth.signedIn')}</span>}
    </div>
  );
}
