'use client';

import { ShieldCheck } from 'lucide-react';
import { EmptyState } from '@/components/ui/EmptyState';
import { useI18n } from '@/i18n/provider';
import { useSession } from './provider';

/** Staff areas need a sign-in with a code (ROLE-003). */
export function SecondFactorNeeded() {
  const { t } = useI18n();
  const { signOut } = useSession();
  return (
    <EmptyState
      icon={ShieldCheck}
      level={1}
      title={t('staff.mfaTitle')}
      body={t('staff.mfaBody')}
      action={{ label: t('nav.signOut'), onClick: () => void signOut() }}
    />
  );
}
