'use client';

import type { PermissionName } from '@platform/contracts';
import { ADMIN_INTEGRATION_PERMISSIONS } from '@platform/contracts/dist/admin';
import type { SettingKey } from '@platform/contracts/dist/settings';
import { PageHeader, type Environment } from '@/components/shell/StaffShell';
import { Tabs } from '@/components/ui/Tabs';
import type { EconomyKey } from '@/features/economy/text';
import { Section } from '@/features/economy/parts';
import { useEconomyText } from '@/features/economy/useEconomyText';
import { Integrations } from '@/features/integrations/Integrations';
import { useSession } from '@/lib/session/provider';
import { useUrlFilters } from '@/lib/utils/useUrlFilters';
import { FlagList } from './Flags';
import { PaymentProviders } from './PaymentProviders';
import { SettingsList } from './SettingsList';

/** Keys of the other owner screens; everything else is general. */
const ELSEWHERE = ['access.', 'economy.', 'rewards.', 'referral.', 'ads.', 'payments.', 'admin.four_eyes.'];
const isGeneral = (key: SettingKey) => !ELSEWHERE.some((prefix) => key.startsWith(prefix));

interface Tab {
  id: string;
  label: EconomyKey;
  /** Shown when the person has one of these. */
  needs: PermissionName | readonly PermissionName[];
}

const TABS: readonly Tab[] = [
  {
    id: 'general',
    label: 'tabGeneral',
    needs: ['platform.settings.edit', 'economy.config.read', 'economy.config.edit', 'platform.ads.edit'],
  },
  { id: 'flags', label: 'tabFlags', needs: 'platform.flags.edit' },
  { id: 'switches', label: 'tabSwitches', needs: 'platform.flags.edit' },
  { id: 'integrations', label: 'tabIntegrations', needs: ADMIN_INTEGRATION_PERMISSIONS },
  { id: 'payments', label: 'tabPayments', needs: 'platform.payment_provider.manage' },
];

/** A32: general settings, feature flags, kill switches, integrations and payment providers. */
export function PlatformSettings({ environment }: { environment: Environment }) {
  const e = useEconomyText();
  const { can } = useSession();
  const { values, set } = useUrlFilters(['tab']);
  const tabs = TABS.filter((tab) => can(tab.needs));
  const current = tabs.find((tab) => tab.id === values.tab) ?? tabs[0];
  return (
    <>
      <PageHeader title={e('settingsTitle')} body={e('settingsBody')} />
      {current && (
        <Tabs
          label={e('settingsTitle')}
          items={tabs.map((tab) => ({ id: tab.id, label: e(tab.label) }))}
          value={current.id}
          onChange={(tab) => set({ tab })}
        >
          <div className="grid grid-cols-1 gap-10 pt-2">
            {current.id === 'general' && (
              <>
                <SettingsList
                  testId="app-general-settings"
                  title={e('generalTitle')}
                  body={e('generalBody')}
                  include={isGeneral}
                />
                <SettingsList
                  testId="app-protection-settings"
                  title={e('protectionsTitle')}
                  body={e('protectionsBody')}
                  include={(key) => key.startsWith('admin.four_eyes.')}
                />
              </>
            )}
            {current.id === 'flags' && (
              <Section id="flags" title={e('tabFlags')} body={e('flagsBody')}>
                <FlagList killSwitches={false} />
              </Section>
            )}
            {current.id === 'switches' && (
              <Section id="switches" title={e('tabSwitches')} body={e('switchesBody')}>
                <FlagList killSwitches />
              </Section>
            )}
            {current.id === 'integrations' && (
              <Section id="integrations" title={e('tabIntegrations')} body={e('integrationsBody')}>
                <Integrations />
              </Section>
            )}
            {current.id === 'payments' && (
              <>
                <Section id="providers" title={e('providersTitle')} body={e('providersBody')}>
                  <PaymentProviders environment={environment} />
                </Section>
                <SettingsList
                  testId="app-payment-settings"
                  title={e('paymentSettingsTitle')}
                  include={(key) => key.startsWith('payments.')}
                />
              </>
            )}
          </div>
        </Tabs>
      )}
    </>
  );
}
