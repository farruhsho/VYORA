'use client';

import type { SecurityOverview, TotpEnrollment } from '@platform/contracts';
import { authRoutes } from '@platform/contracts/dist/routes/auth.routes';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ShieldAlert, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/Dialog';
import { Sheet } from '@/components/ui/Sheet';
import { useToast } from '@/components/ui/Toast';
import { StepError } from '@/features/auth/parts';
import { useI18n } from '@/i18n/provider';
import { apiFor } from '@/lib/api/client';
import { SESSION_KEY } from '@/lib/session/provider';
import { Enrolment } from './Enrolment';
import { RecoveryCodes } from './RecoveryCodes';
import { asForm } from './request';
import { SECURITY_KEY } from './security-keys';
import { useReauth, visibleError } from './useReauth';

const api = apiFor({ auth: authRoutes });
/** With so few left a lost phone can lock the person out. */
const FEW_CODES = 2;

/** Two-step sign-in: the state, and the way in and out (V29). */
export function TwoStep({ mfa }: { mfa: SecurityOverview['mfa'] }) {
  const { t, format } = useI18n();
  const toast = useToast();
  const client = useQueryClient();
  const { confirmed, dialog } = useReauth();
  const [enrolment, setEnrolment] = useState<TotpEnrollment>();
  const [codes, setCodes] = useState<string[]>();
  const [asking, setAsking] = useState<'off' | 'codes'>();

  const refresh = () =>
    Promise.all([
      client.invalidateQueries({ queryKey: SECURITY_KEY }),
      client.invalidateQueries({ queryKey: SESSION_KEY }),
    ]);
  const enrol = useMutation({
    ...asForm,
    mutationFn: () => confirmed(() => api.auth.enrollTotp()),
    onSuccess: setEnrolment,
  });
  const replace = useMutation({
    ...asForm,
    mutationFn: () => confirmed(() => api.auth.replaceRecoveryCodes()),
    onSuccess: (result) => {
      setCodes(result.recoveryCodes);
      void refresh();
    },
  });
  const disable = useMutation({
    ...asForm,
    mutationFn: () => confirmed(() => api.auth.disableTotp()),
    onSuccess: () => {
      toast.show({ variant: 'success', message: t('account.twoStepOffDone') });
      return refresh();
    },
  });
  const error = visibleError(enrol.error) ?? visibleError(replace.error) ?? visibleError(disable.error);
  const forget = () => {
    for (const action of [enrol, replace, disable]) action.reset();
  };
  const Shield = mfa.enabled ? ShieldCheck : ShieldAlert;

  return (
    <section id="two-step" aria-labelledby="two-step-title" className="scroll-mt-20">
      <h2 id="two-step-title" className="type-title-lg">
        {t('account.twoStepTitle')}
      </h2>
      <p className="mt-2 flex items-start gap-2.5 text-body-md">
        <Shield
          size={22}
          strokeWidth={1.75}
          aria-hidden
          className={mfa.enabled ? 'shrink-0 text-success' : 'shrink-0 text-warning'}
        />
        {mfa.enabled
          ? mfa.enrolledAt
            ? t('account.twoStepOnSince', { date: format.date(mfa.enrolledAt) })
            : t('account.twoStepOn')
          : t('account.twoStepOff')}
      </p>
      <p className="mt-2 text-body-md text-fg-muted">
        {mfa.enabled ? t('account.codesLeft', { n: mfa.recoveryCodesLeft }) : t('account.twoStepBody')}
      </p>
      <div className="mt-4 grid gap-4">
        {mfa.enabled && mfa.recoveryCodesLeft <= FEW_CODES && (
          <Banner variant="warning" body={t('account.codesFew')} />
        )}
        <StepError error={error} />
        <div className="flex flex-wrap gap-3">
          {mfa.enabled ? (
            <>
              <Button
                label={t('account.codesNew')}
                loading={replace.isPending}
                onClick={() => setAsking('codes')}
              />
              {mfa.canDisable && (
                <Button
                  variant="ghost"
                  label={t('account.twoStepDisable')}
                  loading={disable.isPending}
                  onClick={() => setAsking('off')}
                />
              )}
            </>
          ) : (
            <Button
              variant="primary"
              label={t('account.twoStepEnable')}
              loading={enrol.isPending}
              onClick={() => {
                forget();
                enrol.mutate();
              }}
            />
          )}
        </div>
        {mfa.enabled && !mfa.canDisable && (
          <p className="text-body-sm text-fg-muted">{t('account.twoStepStaff')}</p>
        )}
      </div>

      <ConfirmDialog
        open={asking === 'off'}
        onClose={() => setAsking(undefined)}
        title={t('account.twoStepDisableTitle')}
        body={t('account.twoStepDisableBody')}
        confirmLabel={t('account.twoStepDisable')}
        danger
        onConfirm={() => {
          setAsking(undefined);
          forget();
          disable.mutate();
        }}
      />
      <ConfirmDialog
        open={asking === 'codes'}
        onClose={() => setAsking(undefined)}
        title={t('account.codesNewTitle')}
        body={t('account.codesNewBody')}
        confirmLabel={t('account.codesNew')}
        onConfirm={() => {
          setAsking(undefined);
          forget();
          replace.mutate();
        }}
      />
      {enrolment && (
        <Enrolment
          enrolment={enrolment}
          onClose={() => {
            setEnrolment(undefined);
            void refresh();
          }}
        />
      )}
      {codes && <NewCodes codes={codes} onClose={() => setCodes(undefined)} />}
      {dialog}
    </section>
  );
}

function NewCodes({ codes, onClose }: { codes: string[]; onClose: () => void }) {
  const { t } = useI18n();
  const [saved, setSaved] = useState(false);
  return (
    <Sheet
      open
      onClose={onClose}
      title={t('account.codesTitle')}
      dismissible={false}
      footer={
        <Button
          variant="primary"
          size="lg"
          fullWidth
          label={t('account.done')}
          disabled={!saved}
          onClick={onClose}
        />
      }
    >
      <RecoveryCodes codes={codes} saved={saved} onSaved={setSaved} />
    </Sheet>
  );
}
