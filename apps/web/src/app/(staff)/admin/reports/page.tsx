import type { Metadata } from 'next';
import { ReportsScreen } from '@/features/insights/ReportsScreen';
import { getI18n } from '@/i18n/server';
import { staffLocale } from '@/i18n/staff-locale';
import { PermissionGate } from '@/lib/session/gates';
import { REPORT_PERMISSIONS } from './permissions';

export async function generateMetadata(): Promise<Metadata> {
  const { t } = getI18n(await staffLocale());
  return { title: t('insights.title') };
}

export default function ReportsPage() {
  return (
    <PermissionGate permission={REPORT_PERMISSIONS}>
      <ReportsScreen />
    </PermissionGate>
  );
}
