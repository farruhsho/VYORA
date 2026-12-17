import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { authPaths } from '@/features/auth/addresses';
import { localizePath, type Locale } from '@/i18n/locales';
import { AccountGate } from '@/lib/session/gates';
import { readSession } from '@/lib/session/server';
import { RestoreAccount } from './RestoreAccount';

/** G-ACTIVE: an account that is neither suspended nor about to be deleted, and with `allowGuests` nobody at all. */
export async function ActiveGate({
  locale,
  allowGuests = false,
  children,
}: {
  locale: Locale;
  allowGuests?: boolean;
  children: ReactNode;
}) {
  const session = await readSession();
  if (session.status === 'user') {
    if (session.me.status === 'SUSPENDED') redirect(localizePath(authPaths.suspended, locale));
    if (session.me.status === 'PENDING_DELETION') {
      return <RestoreAccount scheduledFor={session.me.deletionScheduledFor} />;
    }
  }
  return allowGuests ? children : <AccountGate locale={locale}>{children}</AccountGate>;
}
