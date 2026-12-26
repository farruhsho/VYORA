'use client';

import type { PermissionName } from '@platform/contracts';
import { ADMIN_INTEGRATION_PERMISSIONS } from '@platform/contracts/dist/admin';
import type { SettingKey } from '@platform/contracts/dist/settings';
import { PageHeader, type Environment } from '@/components/shell/StaffShell';
import { Banner } from '@/components/ui/Banner';
import { Tabs } from '@/components/ui/Tabs';
import { Testers } from '@/features/admin-legal/Testers';
import type { EconomyKey, EconomyText } from '@/features/economy/text';
import { Section } from '@/features/economy/parts';
import { useEconomyText } from '@/features/economy/useEconomyText';
import { waitsForPassword } from '@/features/account/useConfirmedQuery';
import { Integrations, useIntegrations } from '@/features/integrations/Integrations';
import { isVideoSeller } from '@/features/integrations/sellers';
import { VideoSellers } from '@/features/integrations/VideoSellers';
import { useI18n } from '@/i18n/provider';
import { useSession } from '@/lib/session/provider';
import { useUrlFilters } from '@/lib/utils/useUrlFilters';
import { FlagList } from './Flags';
import { PaymentProviders } from './PaymentProviders';
import { SettingsList, type SettingGroup } from './SettingsList';

/** Keys of the other owner screens; everything else is general. */
const ELSEWHERE = ['access.', 'economy.', 'rewards.', 'referral.', 'ads.', 'payments.', 'admin.four_eyes.'];
// The guest ad switch is on the ads page, where the owner looks for it.
const MOVED = new Set<string>(['guest.rewarded_unlocks_enabled']);
const isGeneral = (key: SettingKey) => !MOVED.has(key) && !ELSEWHERE.some((prefix) => key.startsWith(prefix));

/** The sellers of HappyWan have a section of their own, for the owner only. */
const OTHER_INTEGRATIONS = ADMIN_INTEGRATION_PERMISSIONS.filter((name) => name !== 'ai.credential.manage');

interface Tab {
  id: string;
  label: EconomyKey;
  /** Shown when the person has one of these. */
  needs: PermissionName | readonly PermissionName[];
}

const prefixed =
  (...prefixes: string[]) =>
  (key: SettingKey): boolean =>
    prefixes.some((prefix) => key.startsWith(prefix));

/** Subheadings of the general list, which is otherwise 50 unrelated rows. */
const generalGroups = (e: EconomyText): SettingGroup[] => [
  { id: 'platform', title: e('settingsGroupPlatform'), match: prefixed('platform.', 'loc.', 'premium.') },
  { id: 'guests', title: e('settingsGroupGuests'), match: prefixed('guest.', 'account.', 'identity.') },
  { id: 'auth', title: e('settingsGroupAuth'), match: prefixed('auth.', 'privacy.', 'legal.', 'support.') },
  { id: 'ai', title: e('settingsGroupAi'), match: prefixed('ai.', 'studio.') },
  { id: 'quality', title: e('settingsGroupQuality'), match: prefixed('qc.', 'quality.') },
  { id: 'notifications', title: e('settingsGroupNotifications'), match: prefixed('notif.') },
  {
    id: 'marketing',
    title: e('settingsGroupMarketing'),
    match: prefixed('marketing.', 'seo.', 'analytics.', 'rec.'),
  },
];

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
  { id: 'testers', label: 'tabTesters', needs: ['testing.account.read', 'testing.account.manage'] },
];

/** The sellers of video, then the other services. Without the password only the first list asks for it. */
function IntegrationsTab() {
  const e = useEconomyText();
  const { can } = useSession();
  const { query, dialog } = useIntegrations();
  const hasSellers = can('ai.credential.manage');
  return (
    <>
      {hasSellers && <VideoSellers />}
      {can(OTHER_INTEGRATIONS) && !(hasSellers && waitsForPassword(query)) && (
        <Section id="integrations" title={e('tabIntegrations')} body={e('integrationsBody')}>
          <Integrations only={(key) => !isVideoSeller(key)} />
        </Section>
      )}
      {dialog}
    </>
  );
}

/** A32: general settings, feature flags, kill switches, integrations, payment providers and testers. */
export function PlatformSettings({ environment }: { environment: Environment }) {
  const e = useEconomyText();
  const { t } = useI18n();
  const { can } = useSession();
  const { values, set } = useUrlFilters(['tab', 'find']);
  const tabs = TABS.filter((tab) => can(tab.needs));
  const current = tabs.find((tab) => tab.id === values.tab) ?? tabs[0];
  // A link to a tab this person may not open: say so instead of quietly showing another tab.
  const refused = TABS.find((tab) => tab.id === values.tab && !can(tab.needs));
  return (
    <>
      <PageHeader title={e('settingsTitle')} body={e('settingsBody')} />
      {refused && (
        <div className="mb-4" data-testid="app-settings-tab-refused">
          <Banner
            variant="warning"
            live={false}
            title={e('tabRefusedTitle', { tab: e(refused.label) })}
            body={e('tabRefusedBody')}
          />
        </div>
      )}
      {current && (
        <Tabs
          label={e('settingsTitle')}
          items={tabs.map((tab) => ({ id: tab.id, label: e(tab.label) }))}
          value={current.id}
          onChange={(tab) => set({ tab, find: '' })}
        >
          <div className="grid grid-cols-1 gap-10 pt-2">
            {current.id === 'general' && (
              <>
                <SettingsList
                  testId="app-general-settings"
                  title={e('generalTitle')}
                  body={e('generalBody')}
                  include={isGeneral}
                  groups={generalGroups(e)}
                  searchable
                  find={values.find}
                />
                <SettingsList
                  testId="app-protection-settings"
                  title={e('protectionsTitle')}
                  body={e('protectionsBody')}
                  bodyVisible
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
              <Section id="switches" title={e('tabSwitches')} body={e('switchesBody')} bodyVisible>
                <FlagList killSwitches />
              </Section>
            )}
            {current.id === 'integrations' && <IntegrationsTab />}
            {current.id === 'testers' && (
              <Section id="testers" title={t('legalAdmin.testersTitle')} body={t('legalAdmin.testersBody')}>
                <Testers />
              </Section>
            )}
            {current.id === 'payments' && (
              <>
                <Section id="providers" title={e('providersTitle')} body={e('providersBody')} bodyVisible>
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
