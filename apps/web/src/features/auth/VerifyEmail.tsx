'use client';

import { authRoutes } from '@platform/contracts/dist/routes/auth.routes';
import { usersRoutes } from '@platform/contracts/dist/routes/users.routes';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useState } from 'react';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { ErrorState } from '@/components/ui/ErrorState';
import { Spinner } from '@/components/ui/Spinner';
import { routes } from '@/config/routes';
import { asForm } from '@/features/account/request';
import { useI18n } from '@/i18n/provider';
import { track } from '@/lib/analytics/track';
import { apiFor } from '@/lib/api/client';
import { SESSION_KEY, useSession } from '@/lib/session/provider';
import { authPaths } from './addresses';
import { isCode } from './fields';
import { StepError, StepTitle } from './parts';

const api = apiFor({ auth: authRoutes, users: usersRoutes });

export type EmailLinkPurpose = 'verify' | 'email-change';

/** A link works once. Two effects of one page (React's strict mode) or a repeated render must share one call. */
const running = new Map<string, Promise<void>>();

function confirm(purpose: EmailLinkPurpose, token: string): Promise<void> {
  const key = `${purpose}:${token}`;
  let call = running.get(key);
  if (!call) {
    call =
      purpose === 'verify'
        ? api.auth.verifyEmail({ body: { token } })
        : api.users.confirmEmailChange({ body: { token } });
    running.set(key, call);
    // A lost connection may be tried again, an answer may not.
    call.catch(() => running.delete(key));
  }
  return call;
}

type State = { status: 'working' } | { status: 'done' } | { status: 'failed'; error: unknown };

/** The page behind the links in "confirm your address" and "confirm your new address". */
export function VerifyEmail({ token, purpose }: { token: string | undefined; purpose: EmailLinkPurpose }) {
  const { t, path } = useI18n();
  const client = useQueryClient();
  const { status } = useSession();
  const [state, setState] = useState<State>({ status: token ? 'working' : 'failed', error: null });

  const run = useCallback(() => {
    if (!token) return;
    confirm(purpose, token).then(
      () => {
        setState({ status: 'done' });
        void client.invalidateQueries({ queryKey: SESSION_KEY });
      },
      (error: unknown) => setState({ status: 'failed', error }),
    );
  }, [client, purpose, token]);

  useEffect(() => {
    // The secret must not stay in the address bar, the history or a screenshot.
    if (token) window.history.replaceState(null, '', window.location.pathname);
    run();
  }, [run, token]);

  if (state.status === 'working') {
    return (
      <div className="grid min-h-60 place-items-center text-fg-muted" role="status">
        <Spinner size={28} label={t('auth.verifying')} />
      </div>
    );
  }
  if (state.status === 'failed' && state.error && !isCode(state.error, 'LINK_INVALID')) {
    return (
      <ErrorState
        error={state.error}
        onRetry={() => {
          setState({ status: 'working' });
          run();
        }}
      />
    );
  }
  if (state.status === 'failed') return <LinkEnded purpose={purpose} />;
  return (
    <div className="grid gap-6">
      <StepTitle
        title={t('auth.verifiedTitle')}
        body={t(purpose === 'verify' ? 'auth.verifiedBody' : 'auth.emailChangedBody')}
        announce
      />
      {status === 'guest' ? (
        <Button
          variant="primary"
          size="lg"
          fullWidth
          label={t('auth.signIn')}
          href={path(authPaths.login())}
        />
      ) : (
        <Button
          variant="primary"
          size="lg"
          fullWidth
          label={t('auth.keepWatching')}
          href={path(routes.discover)}
        />
      )}
    </div>
  );
}

/** Used, too old, or cut off by the mail program. */
function LinkEnded({ purpose }: { purpose: EmailLinkPurpose }) {
  const { t, path } = useI18n();
  const { status, me } = useSession();
  const resend = useMutation({
    mutationFn: () => api.auth.resendVerification(),
    ...asForm,
    onSuccess: () => track('verify_email_resend', {}),
  });
  const confirmed = me?.emailVerified === true;
  const canResend = purpose === 'verify' && me !== null && !confirmed;
  const body =
    purpose === 'email-change'
      ? 'auth.linkEndedChange'
      : confirmed
        ? 'auth.linkEndedConfirmed'
        : canResend
          ? 'auth.linkEndedResend'
          : 'auth.linkEndedSignIn';
  return (
    <div className="grid gap-6">
      <StepTitle title={t('auth.linkEndedTitle')} body={t(body)} announce />
      <StepError error={resend.error} />
      {resend.isSuccess && (
        <Banner variant="success" body={t('auth.verificationSent', { email: me?.email ?? '' })} />
      )}
      {canResend ? (
        !resend.isSuccess && (
          <Button
            variant="primary"
            size="lg"
            fullWidth
            label={t('auth.resend')}
            loading={resend.isPending}
            onClick={() => resend.mutate()}
          />
        )
      ) : status === 'guest' ? (
        <Button
          variant="primary"
          size="lg"
          fullWidth
          label={t('auth.signIn')}
          href={path(authPaths.login())}
        />
      ) : (
        <Button size="lg" fullWidth label={t('auth.keepWatching')} href={path(routes.discover)} />
      )}
    </div>
  );
}
