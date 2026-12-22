import type { Metadata } from 'next';
import { Health } from '@/features/system/Health';
import { systemText } from '@/features/system/text';
import { staffLocale } from '@/i18n/staff-locale';
import { PermissionGate } from '@/lib/session/gates';

export async function generateMetadata(): Promise<Metadata> {
  return { title: systemText((await staffLocale()).code)('healthTitle') };
}

export default function SystemHealthPage() {
  return (
    <PermissionGate permission={['system.health.read']}>
      <Health />
    </PermissionGate>
  );
}
