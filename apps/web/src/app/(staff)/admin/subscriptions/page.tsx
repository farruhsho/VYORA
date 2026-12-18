import type { Metadata } from 'next';
import { OwnerText } from '@/features/economy/OwnerText';
import { economyText } from '@/features/economy/text';
import { PlansScreen } from '@/features/economy/PlansScreen';
import { staffLocale } from '@/i18n/staff-locale';
import { PermissionGate } from '@/lib/session/gates';

export async function generateMetadata(): Promise<Metadata> {
  return { title: economyText((await staffLocale()).code)('plansTitle') };
}

export default function SubscriptionsPage() {
  return (
    <PermissionGate permission={['economy.config.read', 'economy.price.edit', 'finance.user_billing.read']}>
      <OwnerText>
        <PlansScreen />
      </OwnerText>
    </PermissionGate>
  );
}
