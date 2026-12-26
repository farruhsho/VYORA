'use client';

import { ChevronRight, Crown, LockOpen, Receipt } from 'lucide-react';
import Link from 'next/link';
import { CoinBalance } from '@/components/media/CoinBalance';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { LoadingRegion, Skeleton } from '@/components/ui/Skeleton';
import { routes } from '@/config/routes';
import { OfflineNotice } from '@/features/account/OfflineNotice';
import { QueryView } from '@/features/account/QueryView';
import { Rows } from '@/features/settings/Rows';
import { useEntitlements } from '@/features/store/queries';
import { useI18n } from '@/i18n/provider';
import { useSession } from '@/lib/session/provider';
import { useOnline } from '@/lib/utils/useOnline';
import { LedgerList } from './LedgerList';
import { useLedger, useWallet } from './queries';

const RECENT = 5;

/** V12: the balance as the server keeps it, the way to more coins, and where the last coins came from and went. */
export function WalletScreen() {
  const { t, path } = useI18n();
  const { me } = useSession();
  const online = useOnline();
  const wallet = useWallet();
  const premium = useEntitlements();
  const frozen = wallet.data?.status === 'FROZEN';
  // Web purchases need an adult account (BR-409), and coins of a frozen wallet cannot be spent (BR-358).
  const canBuy = me?.ageBand === 'ADULT' && !frozen;

  return (
    <div className="grid gap-12 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:gap-16">
      <section aria-labelledby="wallet-title" className="grid content-start gap-6">
        <h1 id="wallet-title" className="type-display-md">
          {t('access.walletTitle')}
        </h1>
        <OfflineNotice />
        <CoinBalance
          variant="header"
          wallet={wallet.data}
          error={wallet.isError && !wallet.data}
          onRetry={() => void wallet.refetch()}
          readAt={online ? undefined : wallet.dataUpdatedAt}
        />
        {wallet.isError && !wallet.data && (
          <Banner
            variant="danger"
            body={t('access.balanceError')}
            action={{ label: t('common.retry'), onClick: () => void wallet.refetch() }}
          />
        )}
        {frozen && <Banner variant="warning" body={t('access.walletFrozen')} />}
        {me && me.ageBand !== 'ADULT' && (
          <p className="text-body-md text-fg-muted">{t('access.adultOnly')}</p>
        )}
        {canBuy && (
          <div>
            <Button
              variant="primary"
              size="lg"
              label={t('access.getCoins')}
              href={path(routes.coinStore)}
              disabled={!online}
              testId="app-wallet-get-coins"
            />
          </div>
        )}
        {premium.data && !premium.data.isActive && (
          <Link
            href={path(routes.premium)}
            className="flex items-center gap-4 rounded-card border border-line bg-surface-1 p-4 hover:bg-surface-2"
          >
            <Crown size={24} strokeWidth={1.75} className="shrink-0 text-premium" aria-hidden />
            <span className="min-w-0 flex-1">
              <span className="block type-title-md">{t('nav.premium')}</span>
              <span className="block text-body-sm text-fg-muted">{t('nav.premiumPitch')}</span>
            </span>
            <ChevronRight size={20} strokeWidth={1.75} className="flip-rtl text-fg-subtle" aria-hidden />
          </Link>
        )}
        <Rows
          rows={[
            {
              href: path(routes.payments),
              label: t('access.paymentsTitle'),
              hint: t('access.paymentsHint'),
              icon: Receipt,
            },
            {
              href: path(routes.unlocked),
              label: t('account.tabUnlocked'),
              hint: t('access.unlockedHint'),
              icon: LockOpen,
            },
          ]}
        />
        <p className="text-body-sm text-fg-muted">{t('access.coinsNoCash')}</p>
      </section>
      <Recent />
    </div>
  );
}

function Recent() {
  const { t, path } = useI18n();
  const ledger = useLedger(undefined, RECENT);
  return (
    <section aria-labelledby="wallet-recent" className="grid content-start gap-3">
      <div className="flex items-baseline justify-between gap-4">
        <h2 id="wallet-recent" className="type-title-lg">
          {t('access.recentActivity')}
        </h2>
        <Link
          href={path(routes.walletHistory)}
          className="text-label-lg text-link underline-offset-4 hit-area hover:underline"
          data-testid="app-wallet-history"
        >
          {t('common.seeAll')}
        </Link>
      </div>
      <QueryView
        query={ledger}
        compact
        skeleton={
          <LoadingRegion className="grid gap-4">
            {[0, 1, 2].map((key) => (
              <Skeleton key={key} shape="row" />
            ))}
          </LoadingRegion>
        }
      >
        {(data) => {
          const entries = data.pages[0]?.items.slice(0, RECENT) ?? [];
          return entries.length === 0 ? (
            <EmptyState
              compact
              title={t('access.ledgerEmptyTitle')}
              body={t('access.ledgerEmptyBody')}
              action={{ label: t('access.browseSeries'), href: path(routes.discover) }}
            />
          ) : (
            <LedgerList entries={entries} />
          );
        }}
      </QueryView>
    </section>
  );
}
