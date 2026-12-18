import type { Metadata } from 'next';
import { environmentLabel } from '@/config/environment';
import { OwnerText } from '@/features/economy/OwnerText';
import { economyText } from '@/features/economy/text';
import { AdsScreen } from '@/features/economy/AdsScreen';
import { staffLocale } from '@/i18n/staff-locale';
import { PermissionGate } from '@/lib/session/gates';

export async function generateMetadata(): Promise<Metadata> {
  return { title: economyText((await staffLocale()).code)('adsTitle') };
}

export default function AdsPage() {
  return (
    <PermissionGate permission={'platform.ads.edit'}>
      <OwnerText>
        <AdsScreen environment={environmentLabel()} />
      </OwnerText>
    </PermissionGate>
  );
}
