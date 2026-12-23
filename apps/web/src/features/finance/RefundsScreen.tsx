'use client';

import type { FinanceRefund, RefundKind, RefundStatus } from '@platform/contracts';
import { RefundKindSchema, RefundStatusSchema } from '@platform/contracts/dist/generated/enums';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { PageHeader } from '@/components/shell/StaffShell';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Checkbox } from '@/components/ui/Choice';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { FormField } from '@/components/ui/FormField';
import { CursorPager } from '@/components/ui/Pagination';
import { Select } from '@/components/ui/Select';
import { Sheet } from '@/components/ui/Sheet';
import { useEconomyText } from '@/features/economy/useEconomyText';
import { useI18n } from '@/i18n/provider';
import { useCursorPages } from '@/lib/utils/useCursorPages';
import { useUrlFilters } from '@/lib/utils/useUrlFilters';
import { api, financeKeys } from './api';
import { DateField } from './DateField';
import { FilterLine } from './FilterLine';
import {
  chosenFilters,
  DAY,
  REFUND_STATUS_VARIANT,
  refundKindLabel,
  refundStatusLabel,
  storeLabel,
} from './labels';

const FILTERS = ['status', 'kind', 'from', 'to', 'test'] as const;

/** A23. The refund log of every store: refunds, voided purchases and chargebacks, as the server recorded them. */
export function RefundsScreen() {
  const e = useEconomyText();
  const { format } = useI18n();
  const { values, set } = useUrlFilters(FILTERS);
  const pages = useCursorPages(JSON.stringify(values));
  const [open, setOpen] = useState<FinanceRefund | null>(null);
  const query = useQuery({
    queryKey: [...financeKeys.refunds, values, pages.cursor],
    queryFn: ({ signal }) =>
      api.finance.listRefunds(
        {
          query: {
            status: values.status ? [values.status as RefundStatus] : undefined,
            kind: values.kind ? [values.kind as RefundKind] : undefined,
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

  const columns: Column<FinanceRefund>[] = [
    {
      id: 'time',
      header: e('payWhen'),
      mono: true,
      width: '11rem',
      cell: (row) => <span className="whitespace-nowrap">{format.date(row.occurredAt, 'dateTime')}</span>,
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
    { id: 'kind', header: e('refundKind'), cell: (row) => refundKindLabel(e, row.kind) },
    {
      id: 'amount',
      header: e('payAmount'),
      align: 'end',
      cell: (row) => <span className="tabular-nums">{format.money(row.amount)}</span>,
    },
    { id: 'provider', header: e('payProvider'), cell: (row) => storeLabel(e, row.payment.provider) },
    {
      id: 'status',
      header: e('payStatus'),
      width: '9rem',
      cell: (row) => (
        <Badge variant={REFUND_STATUS_VARIANT[row.status]} label={refundStatusLabel(e, row.status)} />
      ),
    },
  ];
  const card = (row: FinanceRefund) => (
    <span className="grid gap-1">
      <span className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-label-lg tabular-nums">{format.money(row.amount)}</span>
        <Badge variant={REFUND_STATUS_VARIANT[row.status]} label={refundStatusLabel(e, row.status)} />
      </span>
      <span className="text-body-sm text-fg-muted">
        <bdi>{row.user.displayName}</bdi> · {refundKindLabel(e, row.kind)}
      </span>
      <span className="text-caption text-fg-subtle">{format.date(row.occurredAt, 'dateTime')}</span>
    </span>
  );

  return (
    <>
      <PageHeader title={e('refundsTitle')} body={e('refundsBody')} bodyVisible />
      <FilterLine
        chosen={chosenFilters(e, format, values, [
          values.status !== '' && refundStatusLabel(e, values.status as RefundStatus),
          values.kind !== '' && refundKindLabel(e, values.kind as RefundKind),
        ])}
      >
        <FormField label={e('payStatus')}>
          <Select
            value={values.status}
            onChange={(status) => set({ status })}
            options={[
              { value: '', label: e('anyStatus') },
              ...RefundStatusSchema.options.map((value: RefundStatus) => ({
                value,
                label: refundStatusLabel(e, value),
              })),
            ]}
          />
        </FormField>
        <FormField label={e('refundKind')}>
          <Select
            value={values.kind}
            onChange={(kind) => set({ kind })}
            options={[
              { value: '', label: e('anyKind') },
              ...RefundKindSchema.options.map((value: RefundKind) => ({
                value,
                label: refundKindLabel(e, value),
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
        caption={e('refundsTitle')}
        columns={columns}
        rows={query.data?.items}
        rowKey={(row) => row.id}
        rowLabel={(row) => `${format.money(row.amount)} ${row.user.displayName}`}
        onRowOpen={setOpen}
        renderCard={card}
        loading={query.isFetching}
        error={query.isError ? query.error : undefined}
        onRetry={() => void query.refetch()}
        empty={
          filtered
            ? {
                title: e('refundsNoneFound'),
                body: e('paymentsNoneFoundBody'),
                variant: 'no-results',
                action: { label: e('clearFilters'), variant: 'secondary', onClick: clearAll },
              }
            : { title: e('refundsEmptyTitle'), body: e('refundsEmptyBody'), variant: 'first-use' }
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
      {open && <RefundDetail refund={open} onClose={() => setOpen(null)} />}
    </>
  );
}

function RefundDetail({ refund, onClose }: { refund: FinanceRefund; onClose: () => void }) {
  const e = useEconomyText();
  const { format } = useI18n();
  const rows: [string, string][] = [
    [e('payUser'), refund.user.displayName],
    [e('refundKind'), refundKindLabel(e, refund.kind)],
    [e('payStatus'), refundStatusLabel(e, refund.status)],
    [e('payWhen'), format.date(refund.occurredAt, 'dateTime')],
    [
      e('refundPayment'),
      `${format.money(refund.payment.gross)} · ${format.date(refund.payment.purchasedAt, 'dateTime')}`,
    ],
    [e('payProvider'), storeLabel(e, refund.payment.provider)],
    [e('payFee'), format.money({ amountMinor: refund.feeMinor, currency: refund.amount.currency })],
    [e('refundCoinsBack'), format.number(refund.coinsClawedBack)],
    [e('refundDebt'), format.number(refund.debtCreated)],
    [e('refundBy'), refund.initiatedBy?.displayName ?? e(`initiator_${refund.initiator}`)],
    [e('refundReason'), refund.reason ?? e('none')],
  ];
  return (
    <Sheet open onClose={onClose} variant="side" title={e('refundDetailTitle')} testId="app-refund-detail">
      <div className="grid gap-4">
        <p className="type-title-md tabular-nums">{format.money(refund.amount)}</p>
        <dl className="grid gap-x-4 gap-y-1 text-body-sm sm:grid-cols-[minmax(8rem,auto)_1fr]">
          {rows.map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="text-fg-muted">{label}</dt>
              <dd className="[overflow-wrap:anywhere]">{value}</dd>
            </div>
          ))}
        </dl>
      </div>
    </Sheet>
  );
}
