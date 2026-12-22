import type { Metadata } from 'next';
import { GuestDetail } from '@/features/people/GuestDetail';
import { getI18n } from '@/i18n/server';
import { staffLocale } from '@/i18n/staff-locale';
import { PermissionGate } from '@/lib/session/gates';

export async function generateMetadata(): Promise<Metadata> {
  return { title: getI18n(await staffLocale()).t('people.guestsTitle') };
}

export default async function GuestPage({ params }: { params: Promise<{ guestSessionId: string }> }) {
  const { guestSessionId } = await params;
  return (
    <PermissionGate permission="users.read">
      <GuestDetail guestSessionId={guestSessionId} />
    </PermissionGate>
  );
}
