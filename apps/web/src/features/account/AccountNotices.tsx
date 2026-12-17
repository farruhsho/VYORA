'use client';

import type { Me } from '@platform/contracts';
import { authRoutes } from '@platform/contracts/dist/routes/auth.routes';
import { useMutation } from '@tanstack/react-query';
import { usePathname } from 'next/navigation';
import { Banner } from '@/components/ui/Banner';
import { authPaths } from '@/features/auth/addresses';
import { splitLocale } from '@/i18n/locales';
import { useI18n } from '@/i18n/provider';
import { track } from '@/lib/analytics/track';
import { apiFor } from '@/lib/api/client';
import { describeError } from '@/lib/api/errors';
import { asForm } from './request';

const api = apiFor({ auth: authRoutes });

/** What this account has to do: confirm the address, read new terms. Nothing is drawn when there is nothing. */
export function AccountNotices({ me }: { me: Me }) {
  const { t, path } = useI18n();
  const here = splitLocale(usePathname()).path;
  const resend = useMutation({
    ...asForm,
    mutationFn: () => api.auth.resendVerification(),
    onSuccess: () => track('verify_email_resend', {}),
  });
  const unverified = !me.emailVerified && me.email !== null;
  if (!unverified && me.pendingDocuments.length === 0) return null;
  return (
    <div className="mt-6 grid max-w-160 gap-3">
      {unverified &&
        (resend.isSuccess ? (
          <Banner variant="success" body={t('auth.verificationSent', { email: me.email! })} />
        ) : (
          <Banner
            variant={resend.isError ? 'danger' : 'info'}
            title={t('account.verifyTitle')}
            body={
              resend.isError
                ? describeError(t, resend.error).message
                : t('account.verifyBody', { email: me.email! })
            }
            action={{
              // The banner keeps the small size of staff screens; a viewer needs 44 px (QUALITY_BAR 2).
              size: 'md',
              label: t('auth.resend'),
              loading: resend.isPending,
              onClick: () => resend.mutate(),
            }}
          />
        ))}
      {me.pendingDocuments.length > 0 && (
        <Banner
          variant="info"
          title={t('account.updatedTitle')}
          body={t('account.updatedBody')}
          action={{ size: 'md', label: t('account.updatedRead'), href: path(authPaths.acceptLegal(here)) }}
        />
      )}
    </div>
  );
}
