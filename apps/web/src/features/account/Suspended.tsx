'use client';

import type { Me } from '@platform/contracts';
import { Button } from '@/components/ui/Button';
import { StepTitle } from '@/features/auth/parts';
import { useI18n } from '@/i18n/provider';
import { useSession } from '@/lib/session/provider';

/** What happened, until when, and what is still possible. */
export function Suspended({ suspension }: { suspension: Me['suspension'] }) {
  const { t, format, path } = useI18n();
  const { signOut } = useSession();
  return (
    <div className="mx-auto grid max-w-120 gap-6">
      <StepTitle
        title={t('account.suspendedTitle')}
        body={
          suspension?.until
            ? t('account.suspendedUntil', { date: format.date(suspension.until, 'dateTime') })
            : t('account.suspendedOpen')
        }
      />
      {suspension?.reason && (
        <div className="rounded-card bg-surface-1 p-4">
          <h2 className="text-body-sm text-fg-muted">{t('account.suspendedReason')}</h2>
          <p className="mt-1 text-body-md" dir="auto">
            {suspension.reason}
          </p>
        </div>
      )}
      <p className="text-body-md text-fg-muted">{t('account.suspendedRights')}</p>
      <div className="flex flex-wrap gap-3">
        <Button label={t('account.exportTitle')} href={path('/settings/privacy')} />
        <Button label={t('account.deleteTitle')} href={path('/settings/delete-account')} />
        <Button variant="ghost" label={t('nav.signOut')} onClick={() => void signOut()} />
      </div>
    </div>
  );
}
