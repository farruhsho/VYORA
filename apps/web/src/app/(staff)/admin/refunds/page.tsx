import type { Metadata } from 'next';
import { OwnerText } from '@/features/economy/OwnerText';
import { economyText } from '@/features/economy/text';
import { RefundsScreen } from '@/features/finance/RefundsScreen';
import { staffLocale } from '@/i18n/staff-locale';
import { PermissionGate } from '@/lib/session/gates';

export async function generateMetadata(): Promise<Metadata> {
  return { title: economyText((await staffLocale()).code)('refundsTitle') };
}

export default function RefundsPage() {
  return (
    <PermissionGate permission={['finance.user_billing.read']}>
      <OwnerText>
        <RefundsScreen />
      </OwnerText>
    </PermissionGate>
  );
}
