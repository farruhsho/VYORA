'use client';

import { PageHeader } from '@/components/shell/StaffShell';
import { FlagList } from '@/features/settings/platform/Flags';
import { SettingsList } from '@/features/settings/platform/SettingsList';
import { useSession } from '@/lib/session/provider';
import { RewardPolicies } from './RewardPolicies';
import { useEconomyText } from './useEconomyText';

// `ads.coin_rewards.enabled` has no reader in this build (coins for ads are refused outright), so it is not offered.
const REWARD_KEYS = ['rewards.', 'referral.'];

/** A19, the part of rewarded unlocks and their limits (brief 6): rules per country and platform, reset zone, stop. */
export function RewardsScreen() {
  const e = useEconomyText();
  const { can } = useSession();
  return (
    <>
      <PageHeader title={e('rewardsTitle')} body={e('rewardsBody')} />
      <div className="grid grid-cols-1 gap-10">
        {can('platform.flags.edit') && (
          <section aria-labelledby="rewarded-stop-title" className="grid gap-3">
            <h2 id="rewarded-stop-title" className="type-title-md">
              {e('emergencyStopTitle')}
            </h2>
            <FlagList killSwitches only={['rewarded_unlocks']} />
          </section>
        )}
        <RewardPolicies />
        <SettingsList
          testId="app-reward-settings"
          title={e('rewardSettingsTitle')}
          body={e('rewardSettingsBody')}
          include={(key) => REWARD_KEYS.some((prefix) => key.startsWith(prefix))}
        />
      </div>
    </>
  );
}
