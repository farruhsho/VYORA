'use client';

import { CoinBalance } from '@/components/media/CoinBalance';
import { routes } from '@/config/routes';
import { useI18n } from '@/i18n/provider';
import { useSession } from '@/lib/session/provider';
import { useWallet } from './queries';

/** The balance in the top bar, a link to the wallet (NAVIGATION 3). Guests have no coins and see nothing. */
export function CoinChip() {
  const { path } = useI18n();
  const { status } = useSession();
  const wallet = useWallet();
  if (status !== 'user') return null;
  return (
    <CoinBalance
      wallet={wallet.data}
      error={wallet.isError && !wallet.data}
      onRetry={() => void wallet.refetch()}
      href={path(routes.wallet)}
    />
  );
}
