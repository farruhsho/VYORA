import type { Metadata } from 'next';
import { LegalDocuments } from '@/features/admin-legal/LegalDocuments';
import { getI18n } from '@/i18n/server';
import { staffLocale } from '@/i18n/staff-locale';
import { PermissionGate } from '@/lib/session/gates';

export async function generateMetadata(): Promise<Metadata> {
  return { title: getI18n(await staffLocale()).t('legalAdmin.title') };
}

export default function LegalPage() {
  return (
    <PermissionGate permission="platform.legal.edit">
      <LegalDocuments />
    </PermissionGate>
  );
}
