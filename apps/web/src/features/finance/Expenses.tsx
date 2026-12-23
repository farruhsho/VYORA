'use client';

import type { ExpenseCategory, FinanceExpenseRecord, FinanceExpenseReport } from '@platform/contracts';
import { ExpenseCategorySchema } from '@platform/contracts/dist/generated/enums';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Undo2 } from 'lucide-react';
import { useRef, useState } from 'react';
import { PageHeader } from '@/components/shell/StaffShell';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { RadioGroup } from '@/components/ui/Choice';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { Dialog } from '@/components/ui/Dialog';
import { ErrorState } from '@/components/ui/ErrorState';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { CursorPager } from '@/components/ui/Pagination';
import { Select } from '@/components/ui/Select';
import { useToast } from '@/components/ui/Toast';
import { useReauth } from '@/features/account/useReauth';
import { isCode } from '@/features/auth/fields';
import { minorFrom } from '@/features/economy/money';
import { useI18n } from '@/i18n/provider';
import { useSession } from '@/lib/session/provider';
import { newId } from '@/lib/utils/id';
import { useCursorPages } from '@/lib/utils/useCursorPages';
import { api, financeKeys } from './api';
import { DateField } from './DateField';
import { DAY } from './labels';
import {
  BasisBadge,
  MetaLine,
  MoneyCard,
  ReportFilters,
  ReportState,
  Section,
  useReportFilters,
} from './report-parts';
import { financeWord } from './text';
import { useFinanceText } from './useFinanceText';

type Bookable = Exclude<ExpenseCategory, 'MARKETING_ADS' | 'MARKETING_OTHER'>;
const BOOKABLE = (ExpenseCategorySchema.options as ExpenseCategory[]).filter(
  (value): value is Bookable => value !== 'MARKETING_ADS' && value !== 'MARKETING_OTHER',
);
const CURRENCIES = ['USD', 'KGS', 'KZT', 'EUR', 'RUB'] as const;

/** A25. The report (owner) and the booked records (finance). Records are append-only; a mistake is cancelled. */
export function Expenses() {
  const f = useFinanceText();
  const { can } = useSession();
  const [adding, setAdding] = useState(false);
  return (
    <>
      <PageHeader
        title={f('expensesTitle')}
        body={f('expensesBody')}
        bodyVisible
        actions={
          can('finance.expense.record') ? (
            <Button
              label={f('expNew')}
              iconStart={Plus}
              onClick={() => setAdding(true)}
              testId="app-expense-new"
            />
          ) : undefined
        }
      />
      {can('finance.report.read') && <ExpenseReport />}
      {can('finance.operations.read') && <Records />}
      {adding && <NewExpense onClose={() => setAdding(false)} />}
    </>
  );
}

function ExpenseReport() {
  const filters = useReportFilters();
  const { confirmed, dialog } = useReauth();
  const report = useQuery({
    queryKey: [...financeKeys.expenseReport, filters.query],
    queryFn: ({ signal }) =>
      confirmed(() =>
        api.finance.getExpenses(
          {
            query: {
              from: filters.query.from,
              to: filters.query.to,
              timeZone: filters.query.timeZone,
              includeTest: filters.query.includeTest,
            },
          },
          { signal },
        ),
      ),
    placeholderData: keepPreviousData,
    retry: false,
    refetchOnWindowFocus: false,
  });
  return (
    <>
      <ReportFilters filters={filters} countries={false} days={30} />
      <ReportState query={report}>{report.data && <ReportBody data={report.data} />}</ReportState>
      {dialog}
    </>
  );
}

function ReportBody({ data }: { data: FinanceExpenseReport }) {
  const f = useFinanceText();
  const measured = data.measured.reduce((total, row) => total + row.amountMicrosUsd, 0);
  const estimated = data.estimated.reduce((total, row) => total + row.estimate.amountMicrosUsd, 0);
  return (
    <div data-testid="app-expense-report">
      <MetaLine meta={data.meta} />
      <Section title={f('expensesBlock')}>
        <div className="grid gap-3 sm:grid-cols-2">
          <MoneyCard
            label={f('expMeasured')}
            micros={data.measured.length ? measured : null}
            missing={f('srcExpenses')}
            emphasis
          />
          <MoneyCard
            label={f('expEstimated')}
            micros={data.estimated.length ? estimated : null}
            missing={f('srcExpenses')}
            method={f('methodExpenses')}
          />
        </div>
        {data.measured.length + data.estimated.length === 0 ? (
          <p className="mt-3 text-body-md text-fg-muted">{f('expReportEmpty')}</p>
        ) : (
          <ul className="mt-3 divide-y divide-(--vy-card-border) rounded-card border border-(--vy-card-border) bg-(--vy-card-bg)">
            {[
              ...data.measured.map((row) => ({ ...row, basis: 'MEASURED' as const })),
              ...data.estimated.map((row) => ({
                category: row.category,
                amountMicrosUsd: row.estimate.amountMicrosUsd,
                basis: 'ESTIMATED' as const,
              })),
            ].map((row) => (
              <CategoryRow key={`${row.category}-${row.basis}`} {...row} />
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
}

function CategoryRow({
  category,
  amountMicrosUsd,
  basis,
}: {
  category: string;
  amountMicrosUsd: number;
  basis: 'MEASURED' | 'ESTIMATED';
}) {
  const f = useFinanceText();
  const { format } = useI18n();
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
      <span className="flex items-center gap-2 text-body-md">
        {financeWord(f, 'category_', category)}
        {/* Facts are the rule in this list, so only an estimate is marked. */}
        {basis === 'ESTIMATED' && <BasisBadge basis={basis} />}
      </span>
      <span className="type-title-md tabular-nums">{format.usdMicros(amountMicrosUsd)}</span>
    </li>
  );
}

function Records() {
  const f = useFinanceText();
  const { format } = useI18n();
  const { can } = useSession();
  const [category, setCategory] = useState('');
  const [reversing, setReversing] = useState<FinanceExpenseRecord | null>(null);
  const pages = useCursorPages(category);
  const records = useQuery({
    queryKey: [...financeKeys.expenseRecords, category, pages.cursor],
    queryFn: ({ signal }) =>
      api.finance.listExpenseRecords(
        { query: { category: category ? [category as ExpenseCategory] : undefined, cursor: pages.cursor } },
        { signal },
      ),
    placeholderData: keepPreviousData,
  });
  const canReverse = (row: FinanceExpenseRecord) =>
    can('finance.expense.record') &&
    row.reversesId === null &&
    row.reversedById === null &&
    row.source !== 'AI_COST_ROLLUP';
  const columns: Column<FinanceExpenseRecord>[] = [
    {
      id: 'day',
      header: f('expWhen'),
      mono: true,
      cell: (row) => format.date(`${row.incurredOn}T12:00:00Z`, 'date', 'UTC'),
    },
    { id: 'category', header: f('expCategory'), cell: (row) => financeWord(f, 'category_', row.category) },
    {
      id: 'vendor',
      header: f('expVendor'),
      cell: (row) => (
        <span className="flex flex-wrap items-center gap-1">
          <bdi>{row.vendor}</bdi>
          {row.reversesId && <Badge variant="warning" label={f('expReversal')} />}
          {row.reversedById && <Badge variant="neutral" label={f('expReversed')} />}
          {row.isTest && <Badge variant="info" label={f('testRow')} />}
        </span>
      ),
    },
    {
      id: 'amount',
      header: f('expAmount'),
      align: 'end',
      cell: (row) => <span className="tabular-nums">{format.money(row.amount)}</span>,
    },
    {
      id: 'usd',
      header: f('expUsd'),
      align: 'end',
      cell: (row) => <span className="tabular-nums">{format.usdMicros(row.usdMicros)}</span>,
    },
    {
      id: 'basis',
      header: f('expBasis'),
      cell: (row) => (row.basis === 'MEASURED' ? f('basis_MEASURED') : <BasisBadge basis={row.basis} />),
    },
    {
      id: 'actions',
      header: '',
      cell: (row) =>
        canReverse(row) ? (
          <Button
            size="sm"
            variant="ghost"
            iconStart={Undo2}
            label={f('expReverse')}
            onClick={() => setReversing(row)}
          />
        ) : null,
    },
  ];
  return (
    <Section
      title={f('expRecords')}
      aside={
        <div className="w-56">
          <FormField label={f('expCategory')}>
            <Select
              value={category}
              onChange={setCategory}
              options={[
                { value: '', label: f('anyCategory') },
                ...(ExpenseCategorySchema.options as string[]).map((value) => ({
                  value,
                  label: financeWord(f, 'category_', value),
                })),
              ]}
            />
          </FormField>
        </div>
      }
    >
      <DataTable
        caption={f('expRecords')}
        columns={columns}
        rows={records.data?.items}
        rowKey={(row) => row.id}
        rowLabel={(row) => `${row.vendor} ${format.money(row.amount)}`}
        renderCard={(row) => (
          <span className="grid gap-1">
            <span className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-label-lg tabular-nums">{format.money(row.amount)}</span>
              {row.basis !== 'MEASURED' && <BasisBadge basis={row.basis} />}
            </span>
            <span className="text-body-sm text-fg-muted">
              <bdi>{row.vendor}</bdi> · {financeWord(f, 'category_', row.category)} ·{' '}
              {format.usdMicros(row.usdMicros)}
            </span>
            <span className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-caption text-fg-subtle">
                {format.date(`${row.incurredOn}T12:00:00Z`, 'date', 'UTC')}
              </span>
              {canReverse(row) && (
                <Button
                  size="sm"
                  variant="ghost"
                  iconStart={Undo2}
                  label={f('expReverse')}
                  onClick={() => setReversing(row)}
                />
              )}
              {row.reversesId && <Badge variant="warning" label={f('expReversal')} />}
              {row.reversedById && <Badge variant="neutral" label={f('expReversed')} />}
            </span>
          </span>
        )}
        loading={records.isFetching}
        error={records.isError ? records.error : undefined}
        onRetry={() => void records.refetch()}
        empty={{ title: f('expEmptyTitle'), body: f('expEmptyBody'), variant: 'first-use' }}
        footer={
          <CursorPager
            page={pages.page}
            hasPrevious={pages.hasPrevious}
            hasNext={Boolean(records.data?.nextCursor)}
            loading={records.isFetching}
            onPrevious={pages.previous}
            onNext={() => pages.next(records.data?.nextCursor)}
          />
        }
      />
      {reversing && <ReverseDialog record={reversing} onClose={() => setReversing(null)} />}
    </Section>
  );
}

function NewExpense({ onClose }: { onClose: () => void }) {
  const f = useFinanceText();
  const toast = useToast();
  const client = useQueryClient();
  const key = useRef(newId());
  const [category, setCategory] = useState<Bookable>('AI_GENERATION');
  const [vendor, setVendor] = useState('');
  const [description, setDescription] = useState('');
  const [incurredOn, setDay] = useState('');
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState<string>('USD');
  const [basis, setBasis] = useState<'MEASURED' | 'ESTIMATED'>('MEASURED');
  const [invoiceRef, setInvoice] = useState('');
  const [checked, setChecked] = useState(false);
  const amountMinor = minorFrom(amount, currency);
  const valid = vendor.trim().length > 0 && DAY.test(incurredOn) && amountMinor !== null && amountMinor > 0;
  const save = useMutation({
    mutationFn: () =>
      api.finance.createExpenseRecord({
        body: {
          category,
          vendor: vendor.trim(),
          description: description.trim() || null,
          incurredOn,
          amountMinor: amountMinor!,
          currency,
          basis,
          invoiceRef: invoiceRef.trim() || null,
        },
        idempotencyKey: key.current,
      }),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: financeKeys.all });
      toast.show({ variant: 'success', message: f('expSaved') });
      onClose();
    },
    onError: () => {
      key.current = newId();
    },
  });
  return (
    <Dialog
      open
      onClose={onClose}
      dismissible={!save.isPending}
      title={f('expNewTitle')}
      description={f('expNewBody')}
      size="lg"
      testId="app-expense-dialog"
      secondaryAction={{ label: f('cancel'), onClick: onClose }}
      primaryAction={{
        label: f('expSave'),
        loading: save.isPending,
        onClick: () => {
          setChecked(true);
          if (valid) save.mutate();
        },
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField label={f('expCategory')} required>
          <Select
            value={category}
            onChange={(value) => setCategory(value as Bookable)}
            options={BOOKABLE.map((value) => ({ value, label: financeWord(f, 'category_', value) }))}
          />
        </FormField>
        <FormField
          label={f('expVendor')}
          required
          error={checked && !vendor.trim() ? f('expVendor') : undefined}
        >
          <Input value={vendor} onChange={setVendor} maxLength={100} />
        </FormField>
        <DateField label={f('expWhen')} value={incurredOn} onChange={setDay} />
        <div className="grid grid-cols-[1fr_7rem] gap-2">
          <FormField
            label={f('expAmount')}
            required
            error={checked && (amountMinor === null || amountMinor <= 0) ? f('expAmount') : undefined}
          >
            <Input value={amount} onChange={setAmount} placeholder="0.00" />
          </FormField>
          <FormField label={f('expCurrency')}>
            <Select
              value={currency}
              onChange={setCurrency}
              options={CURRENCIES.map((value) => ({ value, label: value }))}
            />
          </FormField>
        </div>
        <RadioGroup
          label={f('expBasis')}
          value={basis}
          onChange={(value) => setBasis(value as 'MEASURED' | 'ESTIMATED')}
          options={[
            { value: 'MEASURED', label: f('basis_MEASURED') },
            { value: 'ESTIMATED', label: f('basis_ESTIMATED') },
          ]}
        />
        <FormField label={f('expInvoice')}>
          <Input value={invoiceRef} onChange={setInvoice} maxLength={200} />
        </FormField>
        <div className="sm:col-span-2">
          <FormField label={f('expDescription')}>
            <Input value={description} onChange={setDescription} multiline maxLength={500} />
          </FormField>
        </div>
        {save.isError && (
          <div className="sm:col-span-2">
            {isCode(save.error, 'INVALID_STATE') ? (
              <p className="text-body-sm text-danger" role="alert">
                {f('expNoRate')}
              </p>
            ) : (
              <ErrorState error={save.error} compact />
            )}
          </div>
        )}
      </div>
    </Dialog>
  );
}

function ReverseDialog({ record, onClose }: { record: FinanceExpenseRecord; onClose: () => void }) {
  const f = useFinanceText();
  const { format } = useI18n();
  const toast = useToast();
  const client = useQueryClient();
  const key = useRef(newId());
  const [reason, setReason] = useState('');
  const [checked, setChecked] = useState(false);
  const ok = reason.trim().length >= 10;
  const reverse = useMutation({
    mutationFn: () =>
      api.finance.reverseExpenseRecord({
        params: { expenseId: record.id },
        body: { reasonText: reason.trim() },
        idempotencyKey: key.current,
      }),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: financeKeys.all });
      toast.show({ variant: 'success', message: f('expReverseDone') });
      onClose();
    },
  });
  return (
    <Dialog
      open
      onClose={onClose}
      dismissible={!reverse.isPending}
      title={f('expReverseTitle')}
      description={f('expReverseBody', { amount: format.money(record.amount) })}
      testId="app-expense-reverse"
      secondaryAction={{ label: f('cancel'), onClick: onClose }}
      primaryAction={{
        label: f('expReverseConfirm'),
        variant: 'danger',
        loading: reverse.isPending,
        onClick: () => {
          setChecked(true);
          if (ok) reverse.mutate();
        },
      }}
    >
      <FormField
        label={f('recResolution')}
        required
        helper={f('recResolutionHelp')}
        error={checked && !ok ? f('recResolutionHelp') : undefined}
      >
        <Input value={reason} onChange={setReason} multiline maxLength={500} />
      </FormField>
      {reverse.isError && <ErrorState error={reverse.error} compact />}
    </Dialog>
  );
}
