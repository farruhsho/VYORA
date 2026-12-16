import type { Metadata } from 'next';
import { AuditLog } from '@/features/audit/AuditLog';
import { getI18n } from '@/i18n/server';
import { staffLocale } from '@/i18n/staff-locale';
import { PermissionGate } from '@/lib/session/gates';

export async function generateMetadata(): Promise<Metadata> {
  return { title: getI18n(await staffLocale()).t('staff.auditTitle') };
}

export default function AuditPage() {
  return (
    <PermissionGate permission={['audit.read', 'audit.moderation.read', 'audit.finance.read']}>
      <AuditLog />
    </PermissionGate>
  );
}
