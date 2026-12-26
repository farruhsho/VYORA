'use client';

import { authRoutes } from '@platform/contracts/dist/routes/auth.routes';
import { useMutation } from '@tanstack/react-query';
import { useCallback, useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { FormField, focusFirstError } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { authPaths } from '@/features/auth/addresses';
import { isCode } from '@/features/auth/fields';
import { StepError } from '@/features/auth/parts';
import { useI18n } from '@/i18n/provider';
import { apiFor } from '@/lib/api/client';
import { ReauthCancelled } from '@/lib/api/errors';
import { useSession } from '@/lib/session/provider';
import { asForm } from './request';

const api = apiFor({ auth: authRoutes });

/** Hides a cancelled question from the error text of a form. */
export const visibleError = (error: unknown): unknown => (error instanceof ReauthCancelled ? null : error);

interface Question {
  resolve: () => void;
  reject: (reason: ReauthCancelled) => void;
}

/** The question that is open. A page asks once: every list and change that was refused with it waits for its answer. */
let asking: Promise<void> | null = null;

/**
 * G-REAUTH. `confirmed(action)` runs the action. When the API asks to confirm the identity first, the dialog does that
 * and the action runs once more. Nothing that was typed is lost. For a list or a report see `useConfirmedQuery`.
 *
 *   const { confirmed, dialog } = useReauth();
 *   useMutation({ mutationFn: () => confirmed(() => api.users.changePassword({ body })) })
 */
export function useReauth(): { confirmed: <T>(action: () => Promise<T>) => Promise<T>; dialog: ReactNode } {
  const [question, setQuestion] = useState<Question | null>(null);
  const isShown = useRef(false);
  useEffect(() => {
    isShown.current = true;
    return () => {
      isShown.current = false;
    };
  }, []);
  // A question that goes away without an answer, with its screen too, ends the waiting. After an answer this does nothing.
  useEffect(() => () => question?.reject(new ReauthCancelled()), [question]);

  const confirmed = useCallback(async <T,>(action: () => Promise<T>): Promise<T> => {
    try {
      return await action();
    } catch (error) {
      if (!isCode(error, 'REAUTH_REQUIRED')) throw error;
    }
    asking ??= new Promise<void>((resolve, reject) => {
      if (isShown.current) setQuestion({ resolve, reject });
      else reject(new ReauthCancelled());
    }).finally(() => {
      asking = null;
    });
    await asking;
    return action();
  }, []);

  const dialog = question && (
    <ReauthDialog
      onConfirmed={() => {
        question.resolve();
        setQuestion(null);
      }}
      onCancel={() => setQuestion(null)}
    />
  );
  return { confirmed, dialog };
}

function ReauthDialog({ onConfirmed, onCancel }: { onConfirmed: () => void; onCancel: () => void }) {
  const { t, path } = useI18n();
  const { me } = useSession();
  const formId = useId();
  const form = useRef<HTMLFormElement>(null);
  const first = useRef<HTMLInputElement>(null);
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [checked, setChecked] = useState(false);
  const needsCode = me?.mfa.enabled === true;
  const clean = code.replace(/\s/g, '');

  const reauth = useMutation({
    ...asForm,
    mutationFn: () =>
      api.auth.reauth({
        body: {
          method: 'PASSWORD',
          password,
          ...(needsCode
            ? { factor: { type: /^\d{6}$/.test(clean) ? 'TOTP' : 'RECOVERY_CODE', code: clean } }
            : {}),
        },
      }),
    onSuccess: onConfirmed,
  });
  const wrongPassword = isCode(reauth.error, 'INVALID_CREDENTIALS');
  const wrongCode = isCode(reauth.error, 'MFA_CODE_INVALID');

  return (
    <Dialog
      open
      size="sm"
      onClose={onCancel}
      title={t('account.reauthTitle')}
      description={t(needsCode ? 'account.reauthBodyCode' : 'account.reauthBody')}
      initialFocus={first}
      testId="app-reauth"
      secondaryAction={{ label: t('common.cancel'), onClick: onCancel }}
      primaryAction={{
        label: t('common.continue'),
        type: 'submit',
        form: formId,
        loading: reauth.isPending,
      }}
    >
      <form
        ref={form}
        id={formId}
        noValidate
        className="grid gap-4"
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          // The dialog can stand inside of another form of the page in React's tree.
          event.stopPropagation();
          setChecked(true);
          if (!password || (needsCode && clean.length < 6)) focusFirstError(form.current);
          else if (!reauth.isPending) reauth.mutate();
        }}
      >
        {!wrongPassword && !wrongCode && <StepError error={reauth.error} />}
        <FormField
          label={t('auth.password')}
          error={
            wrongPassword
              ? t('account.reauthWrong')
              : checked && !password
                ? t('auth.passwordMissing')
                : undefined
          }
        >
          <Input
            ref={first}
            type="password"
            name="password"
            autoComplete="current-password"
            value={password}
            onChange={(value) => {
              setPassword(value);
              if (reauth.error) reauth.reset();
            }}
          />
        </FormField>
        {needsCode && (
          <FormField
            label={t('account.reauthCode')}
            helper={t('account.reauthCodeHelp')}
            error={
              wrongCode
                ? t('account.codeWrong')
                : checked && clean.length < 6
                  ? t('account.reauthCodeMissing')
                  : undefined
            }
          >
            <Input
              name="code"
              autoComplete="one-time-code"
              value={code}
              maxLength={32}
              onChange={(value) => {
                setCode(value);
                if (reauth.error) reauth.reset();
              }}
            />
          </FormField>
        )}
        <Button variant="link" label={t('auth.forgot')} href={path(authPaths.forgot)} />
      </form>
    </Dialog>
  );
}
