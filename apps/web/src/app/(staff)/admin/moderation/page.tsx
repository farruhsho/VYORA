import type { Metadata } from 'next';
import { CaseQueue } from '@/features/trust/CaseQueue';
import { getI18n } from '@/i18n/server';
import { staffLocale } from '@/i18n/staff-locale';
import { PermissionGate } from '@/lib/session/gates';

export async function generateMetadata(): Promise<Metadata> {
  return { title: getI18n(await staffLocale()).t('trust.queueTitle') };
}

export default function ModerationPage() {
  return (
    <PermissionGate permission="moderation.case.manage">
      <CaseQueue />
    </PermissionGate>
  );
}
