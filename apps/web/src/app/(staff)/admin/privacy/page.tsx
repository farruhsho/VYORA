import type { Metadata } from 'next';
import { PrivacyRequests } from '@/features/admin-privacy/PrivacyRequests';
import { getI18n } from '@/i18n/server';
import { staffLocale } from '@/i18n/staff-locale';
import { PermissionGate } from '@/lib/session/gates';

export async function generateMetadata(): Promise<Metadata> {
  return { title: getI18n(await staffLocale()).t('staff.privacyTitle') };
}

export default function PrivacyPage() {
  return (
    <PermissionGate permission="users.privacy.manage">
      <PrivacyRequests />
    </PermissionGate>
  );
}
