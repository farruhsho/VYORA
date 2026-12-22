import type { Metadata } from 'next';
import { OwnerText } from '@/features/economy/OwnerText';
import { RevenueReport } from '@/features/finance/RevenueReport';
import { financeText } from '@/features/finance/text';
import { staffLocale } from '@/i18n/staff-locale';
import { PermissionGate } from '@/lib/session/gates';

export async function generateMetadata(): Promise<Metadata> {
  return { title: financeText((await staffLocale()).code)('revenueTitle') };
}

export default function RevenuePage() {
  return (
    <PermissionGate permission={['finance.report.read']}>
      <OwnerText>
        <RevenueReport />
      </OwnerText>
    </PermissionGate>
  );
}
