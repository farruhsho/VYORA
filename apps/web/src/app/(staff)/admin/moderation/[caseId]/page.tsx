import type { Metadata } from 'next';
import { CaseDetail } from '@/features/trust/CaseDetail';
import { getI18n } from '@/i18n/server';
import { staffLocale } from '@/i18n/staff-locale';
import { PermissionGate } from '@/lib/session/gates';

export async function generateMetadata(): Promise<Metadata> {
  return { title: getI18n(await staffLocale()).t('trust.queueTitle') };
}

export default async function CasePage({ params }: { params: Promise<{ caseId: string }> }) {
  const { caseId } = await params;
  return (
    <PermissionGate permission="moderation.case.manage">
      <CaseDetail caseId={caseId} />
    </PermissionGate>
  );
}
