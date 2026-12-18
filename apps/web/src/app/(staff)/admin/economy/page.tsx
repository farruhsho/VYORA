import type { Metadata } from 'next';
import { OwnerText } from '@/features/economy/OwnerText';
import { economyText } from '@/features/economy/text';
import { EconomyScreen } from '@/features/economy/EconomyScreen';
import { staffLocale } from '@/i18n/staff-locale';
import { PermissionGate } from '@/lib/session/gates';

export async function generateMetadata(): Promise<Metadata> {
  return { title: economyText((await staffLocale()).code)('economyTitle') };
}

export default function EconomyPage() {
  return (
    <PermissionGate permission={['economy.config.read', 'economy.config.edit']}>
      <OwnerText>
        <EconomyScreen />
      </OwnerText>
    </PermissionGate>
  );
}
