'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { EmptyState } from '@/components/ui/EmptyState';
import { Spinner } from '@/components/ui/Spinner';
import { useI18n } from '@/i18n/provider';
import { refreshSession } from '@/lib/api/client';

/**
 * Shown instead of a guarded page when the access cookie has run out. The browser rotates the session and asks the
 * server for the page again. When the session is really over, `SessionProvider` sends the person to the sign-in page.
 */
export function SessionRecovery() {
  const { t } = useI18n();
  const router = useRouter();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    void refreshSession()
      // No answer to the refresh is the same to the person as no answer to the page: offer another try.
      .catch(() => false)
      .then((ok) => {
        if (!active) return;
        if (ok) router.refresh();
        else setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [router]);

  if (failed) {
    return (
      <EmptyState
        variant="error"
        title={t('common.errorTitle')}
        body={t('errors.NETWORK_ERROR')}
        action={{ label: t('common.retry'), onClick: () => window.location.reload() }}
      />
    );
  }
  return (
    <div className="grid min-h-[50dvh] place-items-center text-fg-muted" role="status">
      <Spinner size={28} label={t('auth.restoring')} />
    </div>
  );
}
