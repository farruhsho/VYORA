'use client';

import type { TotpEnrollment } from '@platform/contracts';
import { authRoutes } from '@platform/contracts/dist/routes/auth.routes';
import { useMutation } from '@tanstack/react-query';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/Button';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Sheet } from '@/components/ui/Sheet';
import { useToast } from '@/components/ui/Toast';
import { isCode } from '@/features/auth/fields';
import { StepError } from '@/features/auth/parts';
import { useI18n } from '@/i18n/provider';
import { apiFor } from '@/lib/api/client';
import { copyText } from '@/lib/clipboard';
import { QrCode } from './QrCode';
import { RecoveryCodes } from './RecoveryCodes';
import { asForm } from './request';

const api = apiFor({ auth: authRoutes });
const STEPS = ['account.enrolScan', 'account.enrolCode', 'account.codesTitle'] as const;

/** Scan, prove that it works, keep the recovery codes. No step has a time limit of its own (WCAG 2.2.1). */
export function Enrolment({ enrolment, onClose }: { enrolment: TotpEnrollment; onClose: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const [step, setStep] = useState<0 | 1 | 2>(0);
  const [code, setCode] = useState('');
  const [missing, setMissing] = useState(false);
  const [saved, setSaved] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const verify = useMutation({
    ...asForm,
    mutationFn: (value: string) => api.auth.verifyTotp({ body: { code: value } }),
    onSuccess: () => setStep(2),
    onError: () => {
      setCode('');
      field.current?.focus();
    },
  });
  useEffect(() => {
    if (step === 1) field.current?.focus();
    if (step === 2) heading.current?.focus();
  }, [step]);

  const submit = (value: string) => {
    const isComplete = /^\d{6}$/.test(value);
    setMissing(!isComplete);
    if (isComplete && !verify.isPending) verify.mutate(value);
  };
  const wrong = isCode(verify.error, 'MFA_CODE_INVALID');

  return (
    <Sheet
      open
      onClose={onClose}
      title={t('account.twoStepTitle')}
      height="full"
      // Closing here would lose codes that are never shown again.
      dismissible={step < 2}
      testId="app-two-step"
      footer={
        step === 0 ? (
          <Button variant="primary" size="lg" fullWidth label={t('common.next')} onClick={() => setStep(1)} />
        ) : step === 2 ? (
          <Button
            variant="primary"
            size="lg"
            fullWidth
            label={t('account.done')}
            disabled={!saved}
            onClick={onClose}
          />
        ) : undefined
      }
    >
      <p className="text-body-sm text-fg-subtle">
        {t('common.stepOf', { n: step + 1, total: STEPS.length })}
      </p>
      <h3 ref={heading} tabIndex={-1} className="mt-1 mb-4 type-title-md outline-none">
        {t(STEPS[step])}
      </h3>
      {step === 0 && (
        <div className="grid gap-5">
          <p className="text-body-md text-fg-muted">{t('account.enrolScanBody')}</p>
          {/* On the phone itself there is no second camera: the link hands the key over to the app with the codes. */}
          <div className="grid gap-2 pointer-fine:hidden">
            <Button
              size="lg"
              fullWidth
              label={t('account.enrolOpenApp')}
              href={enrolment.otpauthUri}
            />
            <p className="text-body-sm text-fg-muted">{t('account.enrolNoApp')}</p>
          </div>
          <div className="hidden pointer-fine:block">
            <QrCode text={enrolment.otpauthUri} label={t('account.enrolQr')} />
          </div>
          <div>
            <p className="text-body-sm text-fg-muted">{t('account.enrolKey')}</p>
            <p
              className="mt-1 type-mono-md [overflow-wrap:anywhere] select-all"
              dir="ltr"
              data-testid="app-setup-key"
            >
              {enrolment.secret.replace(/(.{4})(?=.)/g, '$1 ')}
            </p>
            <div className="mt-2">
              <Button
                label={t('account.enrolKeyCopy')}
                onClick={() => {
                  copyText(enrolment.secret).then(
                    () => toast.show({ variant: 'success', message: t('common.copied') }),
                    () => toast.show({ variant: 'error', message: t('account.copyFailed') }),
                  );
                }}
              />
            </div>
          </div>
        </div>
      )}
      {step === 1 && (
        <form
          noValidate
          className="grid gap-5"
          onSubmit={(event: FormEvent) => {
            event.preventDefault();
            submit(code);
          }}
        >
          <p className="text-body-md text-fg-muted">{t('account.enrolCodeBody')}</p>
          {!wrong && <StepError error={verify.error} />}
          <FormField
            label={t('auth.code')}
            error={wrong ? t('account.codeWrong') : missing ? t('auth.codeInvalid') : undefined}
          >
            <Input
              ref={field}
              type="code"
              name="code"
              maxLength={6}
              value={code}
              onChange={(value) => {
                setCode(value);
                setMissing(false);
                // The sixth digit sends the code.
                if (/^\d{6}$/.test(value)) submit(value);
              }}
            />
          </FormField>
          <div className="flex flex-wrap gap-3">
            <Button
              type="submit"
              variant="primary"
              size="lg"
              label={t('auth.verify')}
              loading={verify.isPending}
            />
            <Button variant="ghost" size="lg" label={t('common.back')} onClick={() => setStep(0)} />
          </div>
        </form>
      )}
      {step === 2 && verify.data && (
        <RecoveryCodes codes={verify.data.recoveryCodes} saved={saved} onSaved={setSaved} />
      )}
    </Sheet>
  );
}
