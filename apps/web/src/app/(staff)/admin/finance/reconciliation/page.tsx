import type { Metadata } from 'next';
import { OwnerText } from '@/features/economy/OwnerText';
import { Reconciliation } from '@/features/finance/Reconciliation';
import { financeText } from '@/features/finance/text';
import { staffLocale } from '@/i18n/staff-locale';
import { PermissionGate } from '@/lib/session/gates';

export async function generateMetadata(): Promise<Metadata> {
  return { title: financeText((await staffLocale()).code)('reconciliationTitle') };
}

export default function ReconciliationPage() {
  return (
    <PermissionGate permission={['finance.reconciliation.manage', 'finance.operations.read']}>
      <OwnerText>
        <Reconciliation />
      </OwnerText>
    </PermissionGate>
  );
}
