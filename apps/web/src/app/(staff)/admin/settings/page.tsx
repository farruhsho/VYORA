import type { Metadata } from 'next';
import { environmentLabel } from '@/config/environment';
import { OwnerText } from '@/features/economy/OwnerText';
import { economyText } from '@/features/economy/text';
import { PlatformSettings } from '@/features/settings/platform/PlatformSettings';
import { staffLocale } from '@/i18n/staff-locale';
import { PermissionGate } from '@/lib/session/gates';

const SETTINGS_READERS = [
  'platform.settings.edit',
  'economy.config.read',
  'economy.config.edit',
  'platform.flags.edit',
  'platform.payment_provider.manage',
  'platform.ads.edit',
  'platform.integration.manage',
  'testing.account.read',
  'testing.account.manage',
] as const;

export async function generateMetadata(): Promise<Metadata> {
  return { title: economyText((await staffLocale()).code)('settingsTitle') };
}

export default function SettingsPage() {
  return (
    <PermissionGate permission={SETTINGS_READERS}>
      <OwnerText>
        <PlatformSettings environment={environmentLabel()} />
      </OwnerText>
    </PermissionGate>
  );
}
