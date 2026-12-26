import type { Metadata } from 'next';
import { LegalEditor } from '@/features/admin-legal/LegalEditor';
import { getI18n } from '@/i18n/server';
import { staffLocale } from '@/i18n/staff-locale';
import { PermissionGate } from '@/lib/session/gates';

export async function generateMetadata(): Promise<Metadata> {
  return { title: getI18n(await staffLocale()).t('legalAdmin.title') };
}

export default async function Page({ params }: { params: Promise<{ documentId: string }> }) {
  const { documentId } = await params;
  return (
    <PermissionGate permission="platform.legal.edit">
      <LegalEditor documentId={documentId} />
    </PermissionGate>
  );
}
