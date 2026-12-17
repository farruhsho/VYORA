'use client';

import { usersRoutes } from '@platform/contracts/dist/routes/users.routes';
import { useMutation } from '@tanstack/react-query';
import { Button } from '@/components/ui/Button';
import { StepError, StepTitle } from '@/features/auth/parts';
import { useI18n } from '@/i18n/provider';
import { apiFor } from '@/lib/api/client';
import { useSession } from '@/lib/session/provider';
import { asForm } from './request';

const api = apiFor({ users: usersRoutes });

/** G-ACTIVE for an account that waits for its deletion (BR-1430). */
export function RestoreAccount({
  scheduledFor,
  announce = false,
}: {
  scheduledFor: string | null;
  announce?: boolean;
}) {
  const { t, format } = useI18n();
  const { signOut } = useSession();
  const restore = useMutation({
    ...asForm,
    mutationFn: () => api.users.restoreAccount(),
    // A full load, because every page behaves differently now.
    onSuccess: () => window.location.reload(),
  });
  return (
    <div className="grid max-w-120 gap-6">
      <StepTitle
        title={t('account.restoreTitle')}
        body={
          scheduledFor
            ? t('account.restoreBody', { date: format.date(scheduledFor, 'dateTime') })
            : t('account.restoreBodyOpen')
        }
        announce={announce}
      />
      <StepError error={restore.error} />
      <div className="flex flex-wrap gap-3">
        <Button
          variant="primary"
          size="lg"
          label={t('account.restoreSubmit')}
          loading={restore.isPending || restore.isSuccess}
          onClick={() => restore.mutate()}
        />
        <Button variant="ghost" size="lg" label={t('nav.signOut')} onClick={() => void signOut()} />
      </div>
    </div>
  );
}
