import type { Metadata } from 'next';
import { UserDetail } from '@/features/people/UserDetail';
import { getI18n } from '@/i18n/server';
import { staffLocale } from '@/i18n/staff-locale';
import { PermissionGate } from '@/lib/session/gates';

export async function generateMetadata(): Promise<Metadata> {
  return { title: getI18n(await staffLocale()).t('people.usersTitle') };
}

export default async function UserPage({ params }: { params: Promise<{ userId: string }> }) {
  const { userId } = await params;
  return (
    <PermissionGate permission="users.read">
      <UserDetail userId={userId} />
    </PermissionGate>
  );
}
