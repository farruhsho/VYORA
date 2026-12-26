import type { Metadata } from 'next';
import { StaffRoles } from '@/features/people/StaffRoles';
import { getI18n } from '@/i18n/server';
import { staffLocale } from '@/i18n/staff-locale';
import { PermissionGate } from '@/lib/session/gates';

export async function generateMetadata(): Promise<Metadata> {
  return { title: getI18n(await staffLocale()).t('staffRoles.title') };
}

/** A04. Staff, their roles, second factor and sessions; the matrix of roles. Owner only (roles.manage). */
export default function RolesPage() {
  return (
    <PermissionGate permission="roles.manage">
      <StaffRoles />
    </PermissionGate>
  );
}
