'use client';

import type {
  AdminReasonCode,
  BillingStore,
  FinancePayment,
  FinancePaymentDetail,
  PaymentStatus,
} from '@platform/contracts';
import { BillingStoreSchema, PaymentStatusSchema } from '@platform/contracts/dist/generated/enums';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { RefreshCw, Undo2 } from 'lucide-react';
import { useRef, useState } from 'react';
import { PageHeader } from '@/components/shell/StaffShell';
import { Badge } from '@/components/ui/Badge';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { Checkbox } from '@/components/ui/Choice';
import { Dialog } from '@/components/ui/Dialog';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { ErrorState } from '@/components/ui/ErrorState';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { CursorPager } from '@/components/ui/Pagination';
import { SearchBar } from '@/components/ui/SearchBar';
import { Select } from '@/components/ui/Select';
import { Sheet } from '@/components/ui/Sheet';
import { LoadingRegion, Skeleton } from '@/components/ui/Skeleton';
import { useToast } from '@/components/ui/Toast';
import { useConfirmedQuery } from '@/features/account/useConfirmedQuery';
import { useReauth, visibleError } from '@/features/account/useReauth';
import { ApiError } from '@/lib/api/errors';
import { Failure, reasonOptions } from '@/features/economy/parts';
import { useEconomyText } from '@/features/economy/useEconomyText';
import { useI18n } from '@/i18n/provider';
import { useSession } from '@/lib/session/provider';
import { newId } from '@/lib/utils/id';
import { useCursorPages } from '@/lib/utils/useCursorPages';
import { useUrlFilters } from '@/lib/utils/useUrlFilters';
import { api, financeKeys } from './api';
import { DateField } from './DateField';
import { FilterLine } from './FilterLine';
import {
  chosenFilters,
  DAY,
  PAYMENT_STATUS_VARIANT,
  paymentEventLabel,
  paymentKindLabel,
  paymentStatusLabel,
  settlementLabel,
  storeLabel,
} from './labels';

const FILTERS = ['q', 'status', 'provider', 'from', 'to', 'test'] as const;

/** A22. Payments of every store, read from the server; a check and a refund are the server's own money routes. */
export function PaymentsScreen() {
  const e = useEconomyText();
  const { format } = useI18n();
  const { values, set } = useUrlFilters(FILTERS);
  const pages = useCursorPages(JSON.stringify(values));
  const [open, setOpen] = useState<string | null>(null);
  const q = values.q.trim();
  const query = useQuery({
    queryKey: [...financeKeys.payments, values, pages.cursor],
    queryFn: ({ signal }) =>
      api.finance.listPayments(
        {
          query: {
            q: q.length >= 4 ? q : undefined,
            status: values.status ? [values.status as PaymentStatus] : undefined,
            provider: values.provider ? (values.provider as BillingStore) : undefined,
            from: DAY.test(values.from) ? values.from : undefined,
            to: DAY.test(values.to) ? values.to : undefined,
            includeTest: values.test === '1',
            cursor: pages.cursor,
          },
        },
        { signal },
      ),
    placeholderData: keepPreviousData,
  });
  const filtered = FILTERS.some((name) => values[name]);
  const clearAll = () => set(Object.fromEntries(FILTERS.map((name) => [name, ''])));
  const product = (row: FinancePayment) =>
    row.product ? `${paymentKindLabel(e, row.kind)} · ${row.product.sku}` : paymentKindLabel(e, row.kind);

  const columns: Column<FinancePayment>[] = [
    {
      id: 'time',
      header: e('payWhen'),
      mono: true,
      width: '11rem',
      cell: (row) => <span className="whitespace-nowrap">{format.date(row.purchasedAt, 'dateTime')}</span>,
    },
    {
      id: 'user',
      header: e('payUser'),
      cell: (row) => (
        <span className="flex flex-wrap items-center gap-1">
          <bdi>{row.user.displayName}</bdi>
          {row.isTest && <Badge variant="info" label={e('testRow')} />}
        </span>
      ),
    },
    { id: 'product', header: e('payProduct'), cell: product },
    {
      id: 'amount',
      header: e('payAmount'),
      align: 'end',
      cell: (row) => <span className="tabular-nums">{format.money(row.gross)}</span>,
    },
    { id: 'provider', header: e('payProvider'), cell: (row) => storeLabel(e, row.provider) },
    {
      id: 'status',
      header: e('payStatus'),
      width: '9rem',
      cell: (row) => (
        <Badge variant={PAYMENT_STATUS_VARIANT[row.status]} label={paymentStatusLabel(e, row.status)} />
      ),
    },
  ];

  const card = (row: FinancePayment) => (
    <span className="grid gap-1">
      <span className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-label-lg tabular-nums">{format.money(row.gross)}</span>
        <Badge variant={PAYMENT_STATUS_VARIANT[row.status]} label={paymentStatusLabel(e, row.status)} />
      </span>
      <span className="text-body-sm text-fg-muted">
        <bdi>{row.user.displayName}</bdi>
        {' · '}
        {product(row)}
      </span>
      <span className="text-caption text-fg-subtle">
        {storeLabel(e, row.provider)} · {format.date(row.purchasedAt, 'dateTime')}
      </span>
    </span>
  );

  return (
    <>
      <PageHeader title={e('paymentsTitle')} body={e('paymentsBody')} />
      <div className="mb-3 max-w-reading">
        <FormField label={e('paySearch')} helper={e('paySearchHelper')}>
          <SearchBar
            variant="filter"
            placeholder={e('paySearchShort')}
            value={values.q}
            onChange={(value) => set({ q: value })}
          />
        </FormField>
      </div>
      <FilterLine
        chosen={chosenFilters(e, format, values, [
          values.status !== '' && paymentStatusLabel(e, values.status as PaymentStatus),
          values.provider !== '' && storeLabel(e, values.provider as BillingStore),
        ])}
      >
        <FormField label={e('payStatus')}>
          <Select
            value={values.status}
            onChange={(status) => set({ status })}
            options={[
              { value: '', label: e('anyStatus') },
              ...PaymentStatusSchema.options.map((value: PaymentStatus) => ({
                value,
                label: paymentStatusLabel(e, value),
              })),
            ]}
          />
        </FormField>
        <FormField label={e('payProvider')}>
          <Select
            value={values.provider}
            onChange={(provider) => set({ provider })}
            options={[
              { value: '', label: e('anyProvider') },
              ...BillingStoreSchema.options.map((value: BillingStore) => ({
                value,
                label: storeLabel(e, value),
              })),
            ]}
          />
        </FormField>
        <DateField label={e('dateFrom')} value={values.from} onChange={(from) => set({ from })} />
        <DateField label={e('dateTo')} value={values.to} onChange={(to) => set({ to })} />
        <div className="flex flex-wrap items-end gap-3 sm:col-span-2 lg:col-span-4">
          <Checkbox
            checked={values.test === '1'}
            onChange={(on) => set({ test: on ? '1' : '' })}
            label={e('includeTest')}
          />
          {filtered && <Button variant="ghost" label={e('clearFilters')} onClick={clearAll} />}
        </div>
      </FilterLine>
      <DataTable
        caption={e('paymentsTitle')}
        columns={columns}
        rows={query.data?.items}
        rowKey={(row) => row.id}
        rowLabel={(row) => `${format.money(row.gross)} ${row.user.displayName}`}
        onRowOpen={(row) => setOpen(row.id)}
        renderCard={card}
        loading={query.isFetching}
        error={query.isError ? query.error : undefined}
        onRetry={() => void query.refetch()}
        empty={
          filtered
            ? {
                title: e('paymentsNoneFound'),
                body: e('paymentsNoneFoundBody'),
                variant: 'no-results',
                action: { label: e('clearFilters'), variant: 'secondary', onClick: clearAll },
              }
            : { title: e('paymentsEmptyTitle'), body: e('paymentsEmptyBody'), variant: 'first-use' }
        }
        footer={
          <CursorPager
            page={pages.page}
            hasPrevious={pages.hasPrevious}
            hasNext={Boolean(query.data?.nextCursor)}
            loading={query.isFetching}
            onPrevious={pages.previous}
            onNext={() => pages.next(query.data?.nextCursor)}
          />
        }
      />
      {/* Keyed by payment: the check, its error and its idempotency key belong to one payment, never the next. */}
      <PaymentDetail key={open ?? ''} id={open} onClose={() => setOpen(null)} />
    </>
  );
}

function PaymentDetail({ id, onClose }: { id: string | null; onClose: () => void }) {
  const e = useEconomyText();
  const { format } = useI18n();
  const { can } = useSession();
  const toast = useToast();
  const client = useQueryClient();
  const { confirmed, dialog } = useReauth();
  const [refunding, setRefunding] = useState(false);
  const query = useQuery({
    queryKey: financeKeys.payment(id ?? ''),
    enabled: id !== null,
    queryFn: ({ signal }) => api.finance.getPayment({ params: { paymentId: id! } }, { signal }),
  });
  const key = useRef<string | null>(null);
  const verify = useMutation({
    mutationFn: () => {
      key.current ??= newId();
      return confirmed(() =>
        api.finance.verifyPayment({ params: { paymentId: id! }, idempotencyKey: key.current! }),
      );
    },
    onSuccess: async (payment) => {
      key.current = null;
      client.setQueryData(financeKeys.payment(payment.id), payment);
      await client.invalidateQueries({ queryKey: financeKeys.payments });
      toast.show({ message: e('payVerified'), variant: 'success' });
    },
  });
  if (id === null) return null;
  const payment = query.data;
  return (
    <Sheet open onClose={onClose} variant="side" title={e('paymentTitle')} testId="app-payment-detail">
      {query.isError && !payment ? (
        <ErrorState error={query.error} compact onRetry={() => void query.refetch()} />
      ) : !payment ? (
        <LoadingRegion className="grid gap-2">
          <Skeleton shape="row" />
          <Skeleton shape="row" />
        </LoadingRegion>
      ) : (
        <div className="grid gap-5">
          <div className="grid gap-1">
            <p className="type-title-md tabular-nums">{format.money(payment.gross)}</p>
            <div className="flex flex-wrap gap-2">
              <Badge
                variant={PAYMENT_STATUS_VARIANT[payment.status]}
                label={paymentStatusLabel(e, payment.status)}
              />
              {payment.isTest && <Badge variant="info" label={e('testRow')} />}
            </div>
          </div>
          <PaymentFacts payment={payment} />
          <div className="flex flex-wrap gap-2">
            {can('finance.reconciliation.manage') && (
              <Button
                variant="secondary"
                iconStart={RefreshCw}
                label={e('payVerify')}
                loading={verify.isPending}
                onClick={() => verify.mutate()}
              />
            )}
            {can('finance.refund.manage') && (
              <Button
                variant="secondary"
                iconStart={Undo2}
                label={e('payRefund')}
                onClick={() => setRefunding(true)}
              />
            )}
          </div>
          <Failure error={visibleError(verify.error)} />
          <section className="grid gap-2">
            <h3 className="text-label-lg">{e('payEvents')}</h3>
            {payment.events.length === 0 ? (
              <p className="text-body-sm text-fg-muted">{e('payEventsNone')}</p>
            ) : (
              <ol className="grid gap-2 text-body-sm" data-testid="app-payment-events">
                {payment.events.map((event, index) => (
                  <li key={index} className="flex flex-wrap justify-between gap-2">
                    <span>
                      {paymentEventLabel(e, event.type)}
                      {event.amount ? ` · ${format.money(event.amount)}` : ''}
                    </span>
                    <span className="text-fg-muted">{format.date(event.occurredAt, 'dateTime')}</span>
                  </li>
                ))}
              </ol>
            )}
          </section>
          {payment.refunds.length > 0 && (
            <section className="grid gap-2">
              <h3 className="text-label-lg">{e('refundsTitle')}</h3>
              <ul className="grid gap-1 text-body-sm">
                {payment.refunds.map((refund) => (
                  <li key={refund.id}>
                    {format.money(refund.amount)} · {format.date(refund.occurredAt, 'dateTime')}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
      {refunding && payment && <RefundDialog payment={payment} onClose={() => setRefunding(false)} />}
      {dialog}
    </Sheet>
  );
}

function PaymentFacts({ payment }: { payment: FinancePaymentDetail }) {
  const e = useEconomyText();
  const { format } = useI18n();
  const money = (amountMinor: number) => format.money({ amountMinor, currency: payment.gross.currency });
  // Tax and fee stay ESTIMATED until a provider report names them; net is derived from both.
  const taxEstimated = payment.taxBasis !== 'MEASURED';
  const feeEstimated = payment.feeBasis !== 'MEASURED';
  const figure = (amountMinor: number, estimated: boolean) =>
    estimated ? e('payEstimated', { amount: money(amountMinor) }) : money(amountMinor);
  const rows: [string, string][] = [
    [e('payUser'), payment.user.displayName],
    [
      e('payProduct'),
      payment.product
        ? `${paymentKindLabel(e, payment.kind)} · ${payment.product.sku}`
        : paymentKindLabel(e, payment.kind),
    ],
    [e('payProvider'), [storeLabel(e, payment.provider), payment.providerKey].filter(Boolean).join(' · ')],
    [e('payWhen'), format.date(payment.purchasedAt, 'dateTime')],
    [e('payTax'), figure(payment.taxMinor, taxEstimated)],
    [e('payFee'), figure(payment.feeMinor, feeEstimated)],
    [e('payNet'), figure(payment.netMinor, taxEstimated || feeEstimated)],
    [e('payCoins'), format.number(payment.coinsCredited)],
    [e('paySettlement'), settlementLabel(e, payment.settlementStatus)],
    [e('payVerifiedAt'), payment.verifiedAt ? format.date(payment.verifiedAt, 'dateTime') : e('notYet')],
    [e('payTransaction'), payment.providerTransactionId],
  ];
  return (
    <div className="grid gap-1">
      <dl className="grid gap-x-4 gap-y-1 text-body-sm sm:grid-cols-[minmax(8rem,auto)_1fr]">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-fg-muted">{label}</dt>
            <dd className="[overflow-wrap:anywhere]">{value}</dd>
          </div>
        ))}
      </dl>
      {(taxEstimated || feeEstimated) && (
        <p className="text-caption text-fg-muted" data-testid="app-payment-estimated">
          {e('payEstimatedNote')}
        </p>
      )}
    </div>
  );
}

/**
 * The refund the server previewed, exactly: amount, coins it takes back, whether a second person must approve. The
 * server books it in one transaction with its ledger rows and its audit record.
 */
export function RefundDialog({
  payment,
  ticketId,
  onClose,
}: {
  payment: Pick<FinancePaymentDetail, 'id'>;
  /** The refund request (support ticket) that this answers. */
  ticketId?: string;
  onClose: () => void;
}) {
  const e = useEconomyText();
  const { t, format } = useI18n();
  const toast = useToast();
  const client = useQueryClient();
  const { confirmed, dialog } = useReauth();
  const [reasonCode, setReasonCode] = useState<AdminReasonCode>('SUPPORT_COMPENSATION');
  const [reasonText, setReasonText] = useState('');
  const [checked, setChecked] = useState(false);
  const key = useRef(newId());
  const [changed, setChanged] = useState(false);
  const { query: preview, dialog: previewQuestion } = useConfirmedQuery({
    queryKey: financeKeys.refundPreview(payment.id),
    queryFn: ({ signal }) => api.finance.getRefundPreview({ params: { paymentId: payment.id } }, { signal }),
    gcTime: 0,
  });
  const refund = useMutation({
    mutationFn: () =>
      confirmed(() =>
        api.finance.refundPayment({
          params: { paymentId: payment.id },
          body: {
            previewToken: preview.data!.previewToken!,
            reasonCode,
            reasonText: reasonText.trim(),
            ...(ticketId ? { ticketId } : {}),
          },
          idempotencyKey: key.current,
        }),
      ),
    onMutate: () => setChanged(false),
    onError: (error) => {
      // CONFLICT = the preview went stale. Nothing was booked: preview again, show the new figures, and send the next
      // confirmation as a new request with the new token.
      if (error instanceof ApiError && error.is('CONFLICT')) {
        key.current = newId();
        setChanged(true);
        void preview.refetch();
      }
    },
    onSuccess: async (outcome) => {
      await client.invalidateQueries({ queryKey: financeKeys.all });
      toast.show(
        outcome.outcome === 'PENDING_APPROVAL'
          ? { message: e('refundSentForApproval') }
          : { message: e('refundDone'), variant: 'success' },
      );
      onClose();
    },
  });
  const data = preview.data;
  const reasonOk = reasonText.trim().length >= 10;
  const possible =
    data !== undefined && data.previewToken !== null && data.eligibility !== 'CLOSED' && !preview.isFetching;
  return (
    <>
      <Dialog
        open
        onClose={onClose}
        dismissible={!refund.isPending}
        title={e('refundTitle')}
        testId="app-refund-dialog"
        secondaryAction={{ label: t('common.cancel'), onClick: onClose }}
        primaryAction={{
          label: data ? e('refundConfirm', { amount: format.money(data.amount) }) : e('payRefund'),
          variant: 'danger',
          disabled: !possible,
          loading: refund.isPending,
          onClick: () => {
            setChecked(true);
            if (reasonOk) refund.mutate();
          },
        }}
      >
        <div className="grid gap-4">
          {preview.isError && !data ? (
            <ErrorState error={preview.error} compact onRetry={() => void preview.refetch()} />
          ) : !data ? (
            <LoadingRegion className="grid gap-2">
              <Skeleton shape="row" />
            </LoadingRegion>
          ) : (
            <div className="grid gap-2" data-testid="app-refund-preview">
              <p className="text-body-md">
                {e('refundPreviewLine', {
                  amount: format.money(data.amount),
                  coins: data.clawback.total,
                  debt: data.clawback.becomesDebt,
                })}
              </p>
              <p className="text-body-sm text-fg-muted">{e(`eligibility_${data.eligibility}`)}</p>
              {data.endsPremium && <p className="text-body-sm text-fg-muted">{e('refundEndsPremium')}</p>}
              {data.needsApproval && <Banner variant="info" live={false} body={e('refundNeedsApproval')} />}
            </div>
          )}
          {changed ? (
            <Banner variant="warning" live body={e('refundPreviewChanged')} />
          ) : (
            <Failure error={visibleError(refund.error)} />
          )}
          {data !== undefined && data.previewToken !== null && data.eligibility !== 'CLOSED' && (
            <>
              <FormField label={e('refundReasonCode')}>
                <Select
                  value={reasonCode}
                  onChange={(value) => setReasonCode(value as AdminReasonCode)}
                  options={reasonOptions(e)}
                />
              </FormField>
              <FormField
                label={e('refundReasonText')}
                error={checked && !reasonOk ? e('reasonTooShort', { n: 10 }) : undefined}
                counter={{ current: reasonText.length, max: 1000 }}
              >
                <Input multiline value={reasonText} onChange={setReasonText} maxLength={1000} />
              </FormField>
            </>
          )}
        </div>
      </Dialog>
      {dialog}
      {previewQuestion}
    </>
  );
}
