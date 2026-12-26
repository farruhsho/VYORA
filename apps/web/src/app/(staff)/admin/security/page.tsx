import type { Metadata } from 'next';
import { SecurityScreen } from '@/features/system/SecurityScreen';
import { systemText } from '@/features/system/text';
import { staffLocale } from '@/i18n/staff-locale';
import { PermissionGate } from '@/lib/session/gates';

export async function generateMetadata(): Promise<Metadata> {
  return { title: systemText((await staffLocale()).code)('securityTitle') };
}

export default function SecurityPage() {
  return (
    // The whole center, or only its risk queue (moderators with security.risk.read, finance with the payment kinds).
    <PermissionGate permission={['security.center', 'security.risk.read', 'security.risk.payment.read']}>
      <SecurityScreen />
    </PermissionGate>
  );
}
