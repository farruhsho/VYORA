import type { Metadata } from 'next';
import { OwnerText } from '@/features/economy/OwnerText';
import { economyText } from '@/features/economy/text';
import { RewardsScreen } from '@/features/economy/RewardsScreen';
import { staffLocale } from '@/i18n/staff-locale';
import { PermissionGate } from '@/lib/session/gates';

export async function generateMetadata(): Promise<Metadata> {
  return { title: economyText((await staffLocale()).code)('rewardsTitle') };
}

export default function RewardsPage() {
  return (
    <PermissionGate permission={['economy.config.read', 'economy.config.edit']}>
      <OwnerText>
        <RewardsScreen />
      </OwnerText>
    </PermissionGate>
  );
}
