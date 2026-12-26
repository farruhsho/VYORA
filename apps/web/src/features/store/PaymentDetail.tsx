'use client';

import type { Purchase } from '@platform/contracts';
import { ChevronLeft, Copy, ExternalLink, Printer } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { LoadingRegion, Skeleton } from '@/components/ui/Skeleton';
import { useToast } from '@/components/ui/Toast';
import { routes } from '@/config/routes';
import { QueryView } from '@/features/account/QueryView';
import { useI18n } from '@/i18n/provider';
import { copyText } from '@/lib/clipboard';
import { purchaseTitle, statusTone } from './payments';
import { usePayment } from './queries';

/** The receipt of one payment: what, how much with the tax in it, when, through whom, and the reference for support. */
export function PaymentDetail({ paymentId }: { paymentId: string }) {
  const { t, path } = useI18n();
  const payment = usePayment(paymentId);
  return (
    <div className="grid max-w-160 gap-6">
      <div className="print:hidden">
        <Button
          variant="link"
          iconStart={ChevronLeft}
          label={t('access.paymentsTitle')}
          href={path(routes.payments)}
        />
      </div>
      <QueryView
        query={payment}
        skeleton={
          <LoadingRegion className="grid gap-4">
            <Skeleton shape="title" />
            <Skeleton shape="row" />
            <Skeleton shape="row" />
          </LoadingRegion>
        }
      >
        {(purchase) => <Receipt purchase={purchase} />}
      </QueryView>
    </div>
  );
}

const STORE = {
  APPLE: 'access.storeAPPLE',
  GOOGLE: 'access.storeGOOGLE',
  STRIPE: 'access.storeSTRIPE',
  GATEWAY: 'access.storeGATEWAY',
} as const satisfies Record<Purchase['store'], string>;

function Receipt({ purchase }: { purchase: Purchase }) {
  const { t, format } = useI18n();
  const toast = useToast();
  const rows: [string, React.ReactNode][] = [
    [t('access.receiptItem'), purchaseTitle(t, purchase)],
    [t('access.receiptAmount'), <bdi key="gross">{format.money(purchase.gross)}</bdi>],
    [t('access.receiptTax'), <bdi key="tax">{format.money(purchase.tax)}</bdi>],
    [t('access.receiptDate'), format.date(purchase.purchasedAt, 'dateTime')],
    [t('access.receiptPaidThrough'), t(STORE[purchase.store])],
    [
      t('access.receiptStatus'),
      <Badge
        key="status"
        variant={statusTone(purchase.status)}
        label={t(`access.payment${purchase.status}`)}
      />,
    ],
  ];
  if (purchase.refundStatus) {
    rows.push([t('access.receiptRefund'), t(`access.refund${purchase.refundStatus}`)]);
  }
  const copy = () =>
    copyText(purchase.id).then(
      () => toast.show({ variant: 'success', message: t('common.copied') }),
      () => toast.show({ variant: 'error', message: t('account.copyFailed') }),
    );

  return (
    <article className="grid gap-6" data-testid="app-receipt">
      <header className="grid gap-2">
        <p className="text-body-md text-fg-muted">{t('access.receiptTitle')}</p>
        <h1 className="type-display-md">{purchaseTitle(t, purchase)}</h1>
        {purchase.isTest && (
          <div>
            <Badge variant="warning" label={t('access.testPayment')} />
          </div>
        )}
      </header>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-6 gap-y-3 border-y border-line-subtle py-4 text-body-md">
        {rows.map(([name, value]) => (
          <div key={name} className="col-span-2 grid grid-cols-subgrid">
            <dt className="text-fg-muted">{name}</dt>
            <dd className="text-end tabular-nums [overflow-wrap:anywhere]">{value}</dd>
          </div>
        ))}
      </dl>
      <div className="grid gap-1">
        <p className="text-body-sm text-fg-muted">{t('access.reference')}</p>
        <div className="flex flex-wrap items-center gap-3">
          <code className="type-mono-md [overflow-wrap:anywhere]">{purchase.id}</code>
          <span className="print:hidden">
            <Button
              size="sm"
              variant="ghost"
              iconStart={Copy}
              label={t('common.copy')}
              onClick={() => void copy()}
            />
          </span>
        </div>
        <p className="text-body-sm text-fg-muted">{t('access.referenceHelp')}</p>
      </div>
      <div className="flex flex-wrap gap-3 print:hidden">
        <Button iconStart={Printer} label={t('access.printReceipt')} onClick={() => window.print()} />
        {purchase.storeRefundUrl && (
          <a
            href={purchase.storeRefundUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center gap-2 text-label-lg text-link underline-offset-4 hover:underline"
          >
            {t('access.storeRefund', { store: t(STORE[purchase.store]) })}
            <ExternalLink size={16} strokeWidth={1.75} aria-hidden />
          </a>
        )}
      </div>
    </article>
  );
}
