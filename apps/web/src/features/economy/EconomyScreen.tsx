'use client';

import { PageHeader } from '@/components/shell/StaffShell';
import { SettingsList, managedHere } from '@/features/settings/platform/SettingsList';
import { CoinPacks } from './CoinPacks';
import { useEconomyText } from './useEconomyText';

/** A18: episode prices, coin packs with their store parity, bonus expiry and web purchase limits. Every save is a version. */
export function EconomyScreen() {
  const e = useEconomyText();
  return (
    <>
      <PageHeader title={e('economyTitle')} body={e('economyBody')} />
      <div className="grid grid-cols-1 gap-10">
        <SettingsList
          testId="app-price-settings"
          title={e('pricesTitle')}
          body={e('pricesBody')}
          include={(key) => key.startsWith('access.')}
        />
        <CoinPacks />
        <SettingsList
          testId="app-coin-settings"
          title={e('coinRulesTitle')}
          body={e('coinRulesBody')}
          include={(key) => key.startsWith('economy.') && !managedHere(key)}
        />
      </div>
    </>
  );
}
