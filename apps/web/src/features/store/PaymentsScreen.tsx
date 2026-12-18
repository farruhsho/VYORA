'use client';

import type { Purchase } from '@platform/contracts';
import { ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { Badge } from '@/components/ui/Badge';
import { EmptyState } from '@/components/ui/EmptyState';
import { LoadingRegion, Skeleton } from '@/components/ui/Skeleton';
import { routes } from '@/config/routes';
import { OfflineNotice } from '@/features/account/OfflineNotice';
import { QueryView } from '@/features/account/QueryView';
import { LoadMore } from '@/features/library/LoadMore';
import { useI18n } from '@/i18n/provider';
import { purchaseTitle, statusTone } from './payments';
import { usePayments } from './queries';

/** Payments and their receipts, newest first: what was bought, for how much, and what became of it. */
export function PaymentsScreen() {
  const { t, path } = useI18n();
  const payments = usePayments();
  return (
    <div className="grid max-w-190 gap-6">
      <h1 className="type-display-md">{t('access.paymentsTitle')}</h1>
      <OfflineNotice />
      <QueryView
        query={payments}
        skeleton={
          <LoadingRegion className="grid gap-4">
            {[0, 1, 2].map((key) => (
              <Skeleton key={key} shape="row" />
            ))}
          </LoadingRegion>
        }
      >
        {(data) => {
          const items = data.pages.flatMap((page) => page.items);
          if (items.length === 0) {
            return (
              <EmptyState
                title={t('access.paymentsEmptyTitle')}
                body={t('access.paymentsEmptyBody')}
                action={{ label: t('access.getCoins'), href: path(routes.coinStore) }}
              />
            );
          }
          return (
            <>
              <ul
                className="divide-y divide-line-subtle border-y border-line-subtle"
                data-testid="app-payments"
              >
                {items.map((item) => (
                  <Row key={item.id} purchase={item} />
                ))}
              </ul>
              <LoadMore query={payments} />
            </>
          );
        }}
      </QueryView>
      <p className="text-body-sm text-fg-muted">{t('access.paymentsNote')}</p>
    </div>
  );
}

function Row({ purchase }: { purchase: Purchase }) {
  const { t, format, path } = useI18n();
  return (
    <li>
      <Link
        href={path(routes.payment(purchase.id))}
        className="-mx-3 grid grid-cols-[minmax(0,1fr)_auto_1.25rem] items-center gap-x-4 rounded-control px-3 py-3 hover:bg-hover"
      >
        <span className="min-w-0">
          <span className="flex flex-wrap items-center gap-2 text-body-md">
            <span className="[overflow-wrap:anywhere]">{purchaseTitle(t, purchase)}</span>
            {purchase.isTest && <Badge variant="warning" label={t('access.testPayment')} />}
          </span>
          <span className="block text-body-sm text-fg-muted">
            {format.date(purchase.purchasedAt, 'dateTime')}
          </span>
        </span>
        <span className="grid justify-items-end gap-1 text-end">
          <bdi className="type-title-md tabular-nums whitespace-nowrap">{format.money(purchase.gross)}</bdi>
          <Badge variant={statusTone(purchase.status)} label={t(`access.payment${purchase.status}`)} />
        </span>
        <ChevronRight size={20} strokeWidth={1.75} className="flip-rtl text-fg-subtle" aria-hidden />
      </Link>
    </li>
  );
}
