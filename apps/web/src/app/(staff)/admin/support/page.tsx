import type { Metadata } from 'next';
import { TicketList } from '@/features/trust/TicketList';
import { getI18n } from '@/i18n/server';
import { staffLocale } from '@/i18n/staff-locale';
import { PermissionGate } from '@/lib/session/gates';

export async function generateMetadata(): Promise<Metadata> {
  return { title: getI18n(await staffLocale()).t('trust.ticketsTitle') };
}

export default function SupportPage() {
  return (
    <PermissionGate permission="users.support.manage">
      <TicketList />
    </PermissionGate>
  );
}
