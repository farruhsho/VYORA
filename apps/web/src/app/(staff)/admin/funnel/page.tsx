import type { Metadata } from 'next';
import { FunnelScreen } from '@/features/funnel/FunnelScreen';
import { getI18n } from '@/i18n/server';
import { staffLocale } from '@/i18n/staff-locale';
import { PermissionGate } from '@/lib/session/gates';

export async function generateMetadata(): Promise<Metadata> {
  const { t } = getI18n(await staffLocale());
  return { title: t('insights.wayTitle') };
}

export default function FunnelPage() {
  return (
    <PermissionGate permission="analytics.platform.read">
      <FunnelScreen />
    </PermissionGate>
  );
}
