import type { Metadata } from 'next';
import { UserList } from '@/features/people/UserList';
import { getI18n } from '@/i18n/server';
import { staffLocale } from '@/i18n/staff-locale';
import { PermissionGate } from '@/lib/session/gates';

export async function generateMetadata(): Promise<Metadata> {
  return { title: getI18n(await staffLocale()).t('people.usersTitle') };
}

export default function UsersPage() {
  return (
    <PermissionGate permission="users.read">
      <UserList />
    </PermissionGate>
  );
}
