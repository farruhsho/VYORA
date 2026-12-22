import type { Metadata } from 'next';
import { OwnerText } from '@/features/economy/OwnerText';
import { economyText } from '@/features/economy/text';
import { PaymentsScreen } from '@/features/finance/PaymentsScreen';
import { staffLocale } from '@/i18n/staff-locale';
import { PermissionGate } from '@/lib/session/gates';

export async function generateMetadata(): Promise<Metadata> {
  return { title: economyText((await staffLocale()).code)('paymentsTitle') };
}

export default function PaymentsPage() {
  return (
    <PermissionGate permission={['finance.user_billing.read']}>
      <OwnerText>
        <PaymentsScreen />
      </OwnerText>
    </PermissionGate>
  );
}
