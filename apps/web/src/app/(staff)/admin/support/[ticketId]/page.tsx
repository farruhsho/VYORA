import type { Metadata } from 'next';
import { TicketThread } from '@/features/trust/TicketThread';
import { getI18n } from '@/i18n/server';
import { staffLocale } from '@/i18n/staff-locale';
import { PermissionGate } from '@/lib/session/gates';

export async function generateMetadata(): Promise<Metadata> {
  return { title: getI18n(await staffLocale()).t('trust.ticketsTitle') };
}

export default async function TicketPage({ params }: { params: Promise<{ ticketId: string }> }) {
  const { ticketId } = await params;
  return (
    <PermissionGate permission="users.support.manage">
      <TicketThread ticketId={ticketId} />
    </PermissionGate>
  );
}
