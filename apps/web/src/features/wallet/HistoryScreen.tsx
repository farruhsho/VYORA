'use client';

import type { LedgerFilter } from '@platform/contracts';
import { useEffect, useRef } from 'react';
import { EmptyState } from '@/components/ui/EmptyState';
import { LoadingRegion, Skeleton } from '@/components/ui/Skeleton';
import { Tabs } from '@/components/ui/Tabs';
import { routes } from '@/config/routes';
import { OfflineNotice } from '@/features/account/OfflineNotice';
import { QueryView } from '@/features/account/QueryView';
import { moneyPaths } from '@/features/access/paths';
import { LoadMore } from '@/features/library/LoadMore';
import { useI18n } from '@/i18n/provider';
import { track } from '@/lib/analytics/track';
import { LEDGER_TABS, ledgerTabLabel } from './ledger';
import { LedgerList } from './LedgerList';
import { useLedger } from './queries';

/** V12b: every movement of coins, by kind. The tab is in the address, so it can be shared and survives a reload. */
export function HistoryScreen({ filter }: { filter: LedgerFilter | undefined }) {
  const { t, path } = useI18n();
  const ledger = useLedger(filter);
  // A tab is a link: the change of the address is the change of the filter, not the first visit.
  const shown = useRef(filter);
  useEffect(() => {
    if (shown.current === filter) return;
    shown.current = filter;
    track('ledger_filter_change', { filter: filter ?? 'ALL' });
  }, [filter]);
  return (
    <div className="grid max-w-190 gap-6">
      <h1 className="type-display-md">{t('access.historyTitle')}</h1>
      <OfflineNotice />
      <Tabs
        label={t('access.historyTitle')}
        value={filter ?? 'ALL'}
        items={LEDGER_TABS.map((tab) => ({
          id: tab ?? 'ALL',
          label: ledgerTabLabel(t, tab),
          href: path(moneyPaths.history(tab)),
        }))}
      />
      <div>
        <QueryView
          query={ledger}
          skeleton={
            <LoadingRegion className="grid gap-4">
              {[0, 1, 2, 3, 4].map((key) => (
                <Skeleton key={key} shape="row" />
              ))}
            </LoadingRegion>
          }
        >
          {(data) => {
            const entries = data.pages.flatMap((page) => page.items);
            if (entries.length > 0) {
              return (
                <>
                  <LedgerList entries={entries} />
                  <LoadMore query={ledger} />
                </>
              );
            }
            return filter ? (
              <EmptyState
                variant="no-results"
                title={t('access.ledgerEmptyFilterTitle')}
                body={t('access.ledgerEmptyFilterBody')}
                action={{ label: t('common.seeAll'), href: path(routes.walletHistory) }}
              />
            ) : (
              <EmptyState
                title={t('access.ledgerEmptyTitle')}
                body={t('access.ledgerEmptyBody')}
                action={{ label: t('access.browseSeries'), href: path(routes.discover) }}
              />
            );
          }}
        </QueryView>
      </div>
    </div>
  );
}
