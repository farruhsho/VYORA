'use client';

import type { LinkedAccount, SecurityOverview } from '@platform/contracts';
import { usersRoutes } from '@platform/contracts/dist/routes/users.routes';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/components/ui/Toast';
import { StepError } from '@/features/auth/parts';
import { useI18n } from '@/i18n/provider';
import { apiFor } from '@/lib/api/client';
import { asForm } from './request';
import { SECURITY_KEY } from './security-keys';
import { useReauth, visibleError } from './useReauth';

const api = apiFor({ users: usersRoutes });
type Provider = LinkedAccount['provider'];
const PROVIDER: Record<Provider, string> = { google: 'Google', apple: 'Apple' };

/** How this person signs in: the password and the accounts of other companies, if there are any. */
export function SignInMethods({ security }: { security: SecurityOverview }) {
  const { t, format, path } = useI18n();
  const toast = useToast();
  const client = useQueryClient();
  const { confirmed, dialog } = useReauth();
  const unlink = useMutation({
    ...asForm,
    mutationFn: (provider: Provider) => confirmed(() => api.users.unlinkAccount({ params: { provider } })),
    onSuccess: (_, provider) => {
      toast.show({
        variant: 'success',
        message: t('account.unlinked', { provider: PROVIDER[provider] }),
      });
      return client.invalidateQueries({ queryKey: SECURITY_KEY });
    },
  });
  return (
    <section aria-labelledby="methods-title">
      <h2 id="methods-title" className="type-title-lg">
        {t('account.methodsTitle')}
      </h2>
      <StepError error={visibleError(unlink.error)} />
      <ul className="mt-4 divide-y divide-line-subtle border-y border-line-subtle">
        <li className="flex min-h-14 flex-wrap items-center gap-x-4 gap-y-2 py-3">
          <div className="min-w-0 flex-1">
            <p className="text-body-md">{t('auth.password')}</p>
            <p className="text-body-sm text-fg-muted">
              {!security.hasPassword
                ? t('account.passwordNone')
                : security.passwordChangedAt
                  ? t('account.passwordSince', { date: format.date(security.passwordChangedAt) })
                  : t('account.passwordSet')}
            </p>
          </div>
          <Button size="sm" label={t('account.passwordChange')} href={path('/settings/account#password')} />
        </li>
        {security.linkedAccounts.map(({ provider, email, linkedAt }) => (
          <li key={provider} className="flex min-h-14 flex-wrap items-center gap-x-4 gap-y-2 py-3">
            <div className="min-w-0 flex-1">
              <p className="text-body-md">{PROVIDER[provider]}</p>
              <p className="text-body-sm break-words text-fg-muted">
                {email ?? t('account.linkedSince', { date: format.date(linkedAt) })}
              </p>
            </div>
            <Button
              size="sm"
              label={t('account.unlink')}
              ariaLabel={t('account.unlinkOf', { provider: PROVIDER[provider] })}
              loading={unlink.isPending && unlink.variables === provider}
              onClick={() => unlink.mutate(provider)}
            />
          </li>
        ))}
      </ul>
      {dialog}
    </section>
  );
}
