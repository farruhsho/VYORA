'use client';

import type { TotpEnrollment } from '@platform/contracts';
import { authRoutes } from '@platform/contracts/dist/routes/auth.routes';
import { useMutation } from '@tanstack/react-query';
import { ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { EmptyState } from '@/components/ui/EmptyState';
import { routes } from '@/config/routes';
import { Enrolment } from '@/features/account/Enrolment';
import { asForm } from '@/features/account/request';
import { useReauth, visibleError } from '@/features/account/useReauth';
import { StepError } from '@/features/auth/parts';
import { useI18n } from '@/i18n/provider';
import { apiFor } from '@/lib/api/client';

const api = apiFor({ auth: authRoutes });

/**
 * Staff areas need a sign-in with a code (ROLE-003). Who has no codes yet sets them up here: the server makes this very
 * session a staff session after the first right code, so the area opens at once.
 */
export function SecondFactorNeeded({ enrolled }: { enrolled: boolean }) {
  const { t, path } = useI18n();
  const { confirmed, dialog } = useReauth();
  const [enrolment, setEnrolment] = useState<TotpEnrollment>();
  const enrol = useMutation({
    ...asForm,
    mutationFn: () => confirmed(() => api.auth.enrollTotp()),
    onSuccess: setEnrolment,
  });
  const signIn = useMutation({
    ...asForm,
    mutationFn: () => api.auth.logout(),
    onSuccess: () => {
      const { pathname, search } = window.location;
      window.location.assign(path(routes.login(pathname + search)));
    },
  });
  const again = {
    label: t('staff.mfaSignInAgain'),
    loading: signIn.isPending,
    onClick: () => signIn.mutate(),
  };

  return (
    <>
      <EmptyState
        icon={ShieldCheck}
        level={1}
        title={enrolled ? t('staff.mfaTitle') : t('staff.mfaSetupTitle')}
        body={enrolled ? t('staff.mfaBody') : t('staff.mfaSetupBody')}
        action={
          enrolled
            ? again
            : {
                variant: 'primary',
                size: 'lg',
                label: t('staff.mfaSetup'),
                loading: enrol.isPending,
                onClick: () => enrol.mutate(),
              }
        }
      />
      <div className="mx-auto max-w-md px-4">
        <StepError error={visibleError(enrol.error) ?? signIn.error} />
      </div>
      {enrolment && (
        <Enrolment
          enrolment={enrolment}
          // The guard runs on the server: load the page again, now with the staff session.
          onClose={() => window.location.reload()}
        />
      )}
      {dialog}
    </>
  );
}
