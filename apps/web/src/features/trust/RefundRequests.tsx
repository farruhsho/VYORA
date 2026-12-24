'use client';

import type {
  AdminReasonCode,
  FinanceDeclineRefundRequest,
  FinanceRefundRequestItem,
} from '@platform/contracts';
import { keepPreviousData } from '@tanstack/react-query';
import { useState } from 'react';
import { PageHeader } from '@/components/shell/StaffShell';
import { Badge, type BadgeVariant } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { Dialog } from '@/components/ui/Dialog';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { CursorPager } from '@/components/ui/Pagination';
import { Select } from '@/components/ui/Select';
import { Sheet } from '@/components/ui/Sheet';
import { useConfirmedQuery } from '@/features/account/useConfirmedQuery';
import { Failure, reasonOptions, useOwnerChange } from '@/features/economy/parts';
import { useEconomyText } from '@/features/economy/useEconomyText';
import { RefundDialog } from '@/features/finance/PaymentsScreen';
import { useI18n } from '@/i18n/provider';
import { useCursorPages } from '@/lib/utils/useCursorPages';
import { api, trustKeys } from './api';

type Item = FinanceRefundRequestItem;
const TEXT = { min: 10, message: 2000, reason: 1000 } as const;
const ELIGIBILITY_TONE: Record<Item['eligibility'], BadgeVariant> = {
  AUTOMATIC: 'success',
  DISCRETIONARY: 'info',
  MANUAL: 'info',
  STORE: 'neutral',
  CLOSED: 'neutral',
};

/** A23. Refund requests that people sent to support (BR-723). Approve = the refund of W2-3; decline = an answer. */
export function RefundRequests() {
  const { t, format } = useI18n();
  const e = useEconomyText();
  const pages = useCursorPages('refund-requests');
  const [open, setOpen] = useState<Item | null>(null);
  const { query, dialog } = useConfirmedQuery({
    queryKey: [...trustKeys.refundRequests, pages.cursor],
    queryFn: ({ signal }) => api.finance.listRefundRequests({ query: { cursor: pages.cursor } }, { signal }),
    placeholderData: keepPreviousData,
  });
  const eligibility = (row: Item) => (
    <Badge
      variant={ELIGIBILITY_TONE[row.eligibility]}
      label={t(`trust.eligibility_${row.eligibility}` as 'trust.eligibility_AUTOMATIC')}
    />
  );
  const columns: Column<Item>[] = [
    { id: 'reference', header: t('trust.reference'), mono: true, cell: (row) => row.reference },
    {
      id: 'person',
      header: t('trust.person'),
      cell: (row) => (
        <span className="grid gap-1">
          <bdi>{row.user.displayName}</bdi>
          {row.user.isTestAccount && (
            <span>
              <Badge variant="neutral" label={t('trust.testAccount')} />
            </span>
          )}
        </span>
      ),
    },
    { id: 'amount', header: t('trust.amount'), align: 'end', cell: (row) => format.money(row.payment.gross) },
    { id: 'coins', header: t('trust.coinsLeft'), align: 'end', cell: (row) => format.number(row.coinsLeft) },
    { id: 'eligibility', header: t('trust.eligibility'), cell: eligibility },
    {
      id: 'requested',
      header: t('trust.requested'),
      cell: (row) => <span className="whitespace-nowrap">{format.date(row.requestedAt, 'dateTime')}</span>,
    },
  ];
  const card = (row: Item) => (
    <span className="grid gap-1">
      <span className="flex flex-wrap items-center justify-between gap-2">
        <span className="type-mono-md text-caption text-fg-muted">{row.reference}</span>
        {eligibility(row)}
      </span>
      <span className="text-label-lg">{format.money(row.payment.gross)}</span>
      <span className="text-body-sm text-fg-muted">
        <bdi>{row.user.displayName}</bdi> · {t('trust.coinsLeftN', { n: row.coinsLeft })}
      </span>
      <span className="text-caption text-fg-muted">{format.date(row.requestedAt, 'dateTime')}</span>
    </span>
  );
  return (
    <>
      <PageHeader title={t('trust.refundRequestsTitle')} body={t('trust.refundRequestsBody')} bodyVisible />
      <DataTable
        caption={t('trust.refundRequestsTitle')}
        columns={columns}
        rows={query.data?.items}
        rowKey={(row) => row.id}
        rowLabel={(row) => `${row.reference}, ${row.user.displayName}`}
        onRowOpen={setOpen}
        renderCard={card}
        loading={query.isFetching}
        error={query.isError ? query.error : undefined}
        onRetry={() => void query.refetch()}
        empty={{
          title: t('trust.refundRequestsEmptyTitle'),
          body: t('trust.refundRequestsEmptyBody'),
          variant: 'cleared',
        }}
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
      {open && (
        <RequestDetail
          item={open}
          onClose={() => setOpen(null)}
          eligibilityText={e(`eligibility_${open.eligibility}`)}
        />
      )}
      {dialog}
    </>
  );
}

function RequestDetail({
  item,
  onClose,
  eligibilityText,
}: {
  item: Item;
  onClose: () => void;
  eligibilityText: string;
}) {
  const { t, format } = useI18n();
  const [step, setStep] = useState<'approve' | 'decline' | null>(null);
  const possible = item.eligibility !== 'CLOSED' && item.eligibility !== 'STORE';
  return (
    <Sheet
      open
      onClose={onClose}
      variant="side"
      title={t('trust.refundRequestTitle', { reference: item.reference })}
      testId="app-refund-request"
    >
      <div className="grid gap-6">
        <dl className="grid gap-x-4 gap-y-2 text-body-sm sm:grid-cols-[minmax(8rem,auto)_1fr]">
          <dt className="text-fg-muted">{t('trust.person')}</dt>
          <dd>
            <bdi>{item.user.displayName}</bdi>
          </dd>
          <dt className="text-fg-muted">{t('trust.amount')}</dt>
          <dd>{format.money(item.payment.gross)}</dd>
          <dt className="text-fg-muted">{t('trust.purchased')}</dt>
          <dd>{format.date(item.payment.purchasedAt, 'dateTime')}</dd>
          <dt className="text-fg-muted">{t('trust.coinsLeft')}</dt>
          <dd>{format.number(item.coinsLeft)}</dd>
          <dt className="text-fg-muted">{t('trust.eligibility')}</dt>
          <dd>{eligibilityText}</dd>
          <dt className="text-fg-muted">{t('trust.requested')}</dt>
          <dd>{format.date(item.requestedAt, 'dateTime')}</dd>
          <dt className="text-fg-muted">{t('trust.personReason')}</dt>
          <dd className="whitespace-pre-wrap">{item.reason ?? t('common.none')}</dd>
        </dl>
        <div className="flex flex-wrap gap-3">
          <Button
            label={t('trust.approveRefund')}
            disabled={!possible}
            onClick={() => setStep('approve')}
            testId="app-refund-request-approve"
          />
          <Button
            variant="danger"
            label={t('trust.declineRefund')}
            onClick={() => setStep('decline')}
            testId="app-refund-request-decline"
          />
        </div>
        {!possible && <p className="text-body-sm text-fg-muted">{t('trust.refundNotHere')}</p>}
      </div>
      {step === 'approve' && (
        <RefundDialog payment={{ id: item.payment.id }} ticketId={item.id} onClose={() => setStep(null)} />
      )}
      {step === 'decline' && (
        <DeclineDialog
          item={item}
          onClose={() => setStep(null)}
          onDone={() => {
            setStep(null);
            onClose();
          }}
        />
      )}
    </Sheet>
  );
}

function DeclineDialog({ item, onClose, onDone }: { item: Item; onClose: () => void; onDone: () => void }) {
  const { t } = useI18n();
  const e = useEconomyText();
  const [message, setMessage] = useState('');
  const [reasonCode, setReasonCode] = useState<AdminReasonCode>('SUPPORT_COMPENSATION');
  const [reasonText, setReasonText] = useState('');
  const change = useOwnerChange({
    run: (body: FinanceDeclineRefundRequest) =>
      api.finance.declineRefundRequest({ params: { ticketId: item.id }, body }),
    invalidate: trustKeys.refundRequests,
    done: () => t('trust.refundDeclined'),
  });
  const ready = message.trim().length >= TEXT.min && reasonText.trim().length >= TEXT.min;
  return (
    <>
      <Dialog
        open
        onClose={onClose}
        dismissible={!change.mutation.isPending}
        title={t('trust.declineTitle')}
        description={t('trust.declineBody')}
        secondaryAction={{ label: t('common.cancel'), onClick: onClose, disabled: change.mutation.isPending }}
        primaryAction={{
          label: t('trust.declineRefund'),
          variant: 'danger',
          disabled: !ready,
          loading: change.mutation.isPending,
          onClick: () =>
            ready &&
            change.mutation.mutate(
              { message: message.trim(), reasonCode, reasonText: reasonText.trim() },
              { onSuccess: onDone },
            ),
        }}
        testId="app-refund-decline"
      >
        <div className="grid gap-4">
          <FormField
            label={t('trust.declineMessage')}
            required
            helper={t('trust.declineMessageHelper', { n: TEXT.min })}
            counter={{ current: message.length, max: TEXT.message }}
          >
            <Input multiline value={message} onChange={setMessage} maxLength={TEXT.message} />
          </FormField>
          <FormField label={e('refundReasonCode')}>
            <Select
              value={reasonCode}
              onChange={(value) => setReasonCode(value as AdminReasonCode)}
              options={reasonOptions(e)}
            />
          </FormField>
          <FormField
            label={t('trust.declineReason')}
            required
            helper={t('trust.declineReasonHelper', { n: TEXT.min })}
            counter={{ current: reasonText.length, max: TEXT.reason }}
          >
            <Input multiline value={reasonText} onChange={setReasonText} maxLength={TEXT.reason} />
          </FormField>
          <Failure
            error={change.failure}
            explain={{
              SELF_TARGET_FORBIDDEN: t('trust.declineSelf'),
              INVALID_STATE: t('trust.declineInvalidState'),
            }}
          />
        </div>
      </Dialog>
      {change.dialog}
    </>
  );
}
