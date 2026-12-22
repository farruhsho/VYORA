'use client';

import type { FinanceFxRate, FinanceTaxRate, TaxKind } from '@platform/contracts';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { PageHeader } from '@/components/shell/StaffShell';
import { Button } from '@/components/ui/Button';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { Dialog } from '@/components/ui/Dialog';
import { ErrorState } from '@/components/ui/ErrorState';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { CursorPager } from '@/components/ui/Pagination';
import { Select } from '@/components/ui/Select';
import { useToast } from '@/components/ui/Toast';
import { useReauth, visibleError } from '@/features/account/useReauth';
import { isCode } from '@/features/auth/fields';
import { useI18n } from '@/i18n/provider';
import { useSession } from '@/lib/session/provider';
import { useCursorPages } from '@/lib/utils/useCursorPages';
import { api, financeKeys } from './api';
import { DateField } from './DateField';
import { DAY } from './labels';
import { Section } from './report-parts';
import { financeWord } from './text';
import { useFinanceText } from './useFinanceText';

const TAX_KINDS: readonly TaxKind[] = ['VAT', 'SALES_TAX', 'TURNOVER_TAX', 'INCOME_TAX', 'WITHHOLDING_TAX', 'OTHER'];
const CURRENCIES = ['KGS', 'KZT', 'UZS', 'RUB', 'EUR', 'TJS'] as const;

/** BR-894 and BR-415: rates entered by a person with their source. Stored rates are never edited. */
export function TaxRates() {
  const f = useFinanceText();
  const { can } = useSession();
  const manage = can('finance.reconciliation.manage');
  return (
    <>
      <PageHeader title={f('ratesTitle')} body={f('ratesBody')} />
      <TaxTable manage={manage} />
      <FxTable manage={manage} />
    </>
  );
}

function TaxTable({ manage }: { manage: boolean }) {
  const f = useFinanceText();
  const { format } = useI18n();
  const [adding, setAdding] = useState(false);
  const rates = useQuery({
    queryKey: financeKeys.taxRates,
    queryFn: ({ signal }) => api.finance.listTaxRates(undefined, { signal }),
  });
  const day = (value: string) => format.date(`${value}T12:00:00Z`, 'date', 'UTC');
  const columns: Column<FinanceTaxRate>[] = [
    { id: 'country', header: f('taxCountry'), mono: true, cell: (row) => row.countryCode },
    { id: 'kind', header: f('taxKind'), cell: (row) => financeWord(f, 'taxKind_', row.kind) },
    { id: 'rate', header: f('taxRate'), align: 'end', cell: (row) => <span className="tabular-nums">{format.number(row.rateBps / 100)}</span> },
    { id: 'from', header: f('taxFrom'), cell: (row) => day(row.effectiveFrom) },
    { id: 'to', header: f('taxTo'), cell: (row) => (row.effectiveTo ? day(row.effectiveTo) : f('taxOpen')) },
    { id: 'source', header: f('taxSource'), cell: (row) => <span className="[overflow-wrap:anywhere]">{row.source}</span> },
  ];
  return (
    <Section
      title={f('taxTitle')}
      aside={manage ? <Button label={f('taxAdd')} iconStart={Plus} variant="secondary" onClick={() => setAdding(true)} /> : undefined}
    >
      <DataTable
        caption={f('taxTitle')}
        columns={columns}
        rows={rates.data?.items}
        rowKey={(row) => row.id}
        rowLabel={(row) => `${row.countryCode} ${row.kind}`}
        renderCard={(row) => (
          <span className="grid gap-1">
            <span className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-label-lg">
                {row.countryCode} · {financeWord(f, 'taxKind_', row.kind)}
              </span>
              <span className="type-title-md tabular-nums">{format.number(row.rateBps / 100)} %</span>
            </span>
            <span className="text-body-sm text-fg-muted">
              {day(row.effectiveFrom)} – {row.effectiveTo ? day(row.effectiveTo) : f('taxOpen')}
            </span>
            <span className="text-caption text-fg-subtle [overflow-wrap:anywhere]">{row.source}</span>
          </span>
        )}
        loading={rates.isFetching}
        error={rates.isError ? rates.error : undefined}
        onRetry={() => void rates.refetch()}
        empty={{ title: f('taxEmptyTitle'), body: f('taxEmptyBody'), variant: 'first-use' }}
      />
      {adding && <TaxDialog onClose={() => setAdding(false)} />}
    </Section>
  );
}

function TaxDialog({ onClose }: { onClose: () => void }) {
  const f = useFinanceText();
  const toast = useToast();
  const client = useQueryClient();
  const { confirmed, dialog } = useReauth();
  const [countryCode, setCountry] = useState('KG');
  const [kind, setKind] = useState<TaxKind>('VAT');
  const [rate, setRate] = useState('');
  const [effectiveFrom, setFrom] = useState('');
  const [source, setSource] = useState('');
  const [checked, setChecked] = useState(false);
  const rateBps = Math.round(Number(rate.replace(',', '.')) * 100);
  const valid =
    /^\d{1,3}([.,]\d{1,2})?$/.test(rate.trim()) && rateBps <= 10_000 && DAY.test(effectiveFrom) && source.trim().length >= 5;
  const save = useMutation({
    mutationFn: () =>
      confirmed(() =>
        api.finance.createTaxRate({ body: { countryCode, kind, rateBps, effectiveFrom, source: source.trim() } }),
      ),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: financeKeys.all });
      toast.show({ variant: 'success', message: f('taxSaved') });
      onClose();
    },
  });
  const error = visibleError(save.error);
  return (
    <>
      <Dialog
        open
        onClose={onClose}
        dismissible={!save.isPending}
        title={f('taxAdd')}
        testId="app-tax-dialog"
        secondaryAction={{ label: f('cancel'), onClick: onClose }}
        primaryAction={{
          label: f('taxAdd'),
          loading: save.isPending,
          onClick: () => {
            setChecked(true);
            if (valid) save.mutate();
          },
        }}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <FormField label={f('taxCountry')} required>
            <Input value={countryCode} onChange={(value) => setCountry(value.toUpperCase().slice(0, 2))} maxLength={2} />
          </FormField>
          <FormField label={f('taxKind')} required>
            <Select
              value={kind}
              onChange={(value) => setKind(value as TaxKind)}
              options={TAX_KINDS.map((value) => ({ value, label: financeWord(f, 'taxKind_', value) }))}
            />
          </FormField>
          <FormField label={f('taxRate')} required error={checked && !/^\d{1,3}([.,]\d{1,2})?$/.test(rate.trim()) ? f('taxRate') : undefined}>
            <Input value={rate} onChange={setRate} placeholder="12" />
          </FormField>
          <DateField label={f('taxFrom')} value={effectiveFrom} onChange={setFrom} />
          <div className="sm:col-span-2">
            <FormField
              label={f('taxSource')}
              required
              helper={f('taxSourceHelp')}
              error={checked && source.trim().length < 5 ? f('taxSourceHelp') : undefined}
            >
              <Input value={source} onChange={setSource} multiline maxLength={500} />
            </FormField>
          </div>
          {error !== null && error !== undefined && (
            <div className="sm:col-span-2">
              {isCode(error, 'CONFLICT') || isCode(error, 'UNIQUE_CONSTRAINT') ? (
                <p className="text-body-sm text-danger" role="alert">
                  {f('taxConflict')}
                </p>
              ) : (
                <ErrorState error={error} compact />
              )}
            </div>
          )}
        </div>
      </Dialog>
      {dialog}
    </>
  );
}

function FxTable({ manage }: { manage: boolean }) {
  const f = useFinanceText();
  const { format } = useI18n();
  const [currency, setCurrency] = useState('');
  const [adding, setAdding] = useState(false);
  const pages = useCursorPages(currency);
  const rates = useQuery({
    queryKey: [...financeKeys.fxRates, currency, pages.cursor],
    queryFn: ({ signal }) =>
      api.finance.listFxRates({ query: { currency: currency || undefined, cursor: pages.cursor } }, { signal }),
    placeholderData: keepPreviousData,
  });
  const columns: Column<FinanceFxRate>[] = [
    { id: 'date', header: f('fxDate'), mono: true, cell: (row) => format.date(`${row.rateDate}T12:00:00Z`, 'date', 'UTC') },
    { id: 'currency', header: f('fxCurrency'), mono: true, cell: (row) => row.currency },
    { id: 'value', header: f('fxValue'), align: 'end', mono: true, cell: (row) => row.usdPerUnit },
    { id: 'source', header: f('fxSource'), cell: (row) => row.source },
  ];
  return (
    <Section
      title={f('fxTitle')}
      aside={
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-48">
            <FormField label={f('fxCurrency')}>
              <Select
                value={currency}
                onChange={setCurrency}
                options={[{ value: '', label: f('anyCurrency') }, ...CURRENCIES.map((value) => ({ value, label: value }))]}
              />
            </FormField>
          </div>
          {manage && <Button label={f('fxAdd')} iconStart={Plus} variant="secondary" onClick={() => setAdding(true)} />}
        </div>
      }
    >
      <DataTable
        caption={f('fxTitle')}
        columns={columns}
        rows={rates.data?.items}
        rowKey={(row) => row.id}
        rowLabel={(row) => `${row.currency} ${row.rateDate}`}
        renderCard={(row) => (
          <span className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-label-lg">
              {row.currency} · {format.date(`${row.rateDate}T12:00:00Z`, 'date', 'UTC')}
            </span>
            <span className="font-mono tabular-nums">{row.usdPerUnit}</span>
          </span>
        )}
        loading={rates.isFetching}
        error={rates.isError ? rates.error : undefined}
        onRetry={() => void rates.refetch()}
        empty={{ title: f('fxEmptyTitle'), body: f('fxEmptyBody'), variant: 'first-use' }}
        footer={
          <CursorPager
            page={pages.page}
            hasPrevious={pages.hasPrevious}
            hasNext={Boolean(rates.data?.nextCursor)}
            loading={rates.isFetching}
            onPrevious={pages.previous}
            onNext={() => pages.next(rates.data?.nextCursor)}
          />
        }
      />
      {adding && <FxDialog onClose={() => setAdding(false)} />}
    </Section>
  );
}

function FxDialog({ onClose }: { onClose: () => void }) {
  const f = useFinanceText();
  const toast = useToast();
  const client = useQueryClient();
  const [rateDate, setDate] = useState('');
  const [currency, setCurrency] = useState<string>('KGS');
  const [usdPerUnit, setValue] = useState('');
  const [source, setSource] = useState('');
  const [checked, setChecked] = useState(false);
  const valueOk = /^\d{1,10}(\.\d{1,10})?$/.test(usdPerUnit.trim()) && Number(usdPerUnit) > 0;
  const valid = valueOk && DAY.test(rateDate) && source.trim().length >= 2;
  const save = useMutation({
    mutationFn: () => api.finance.createFxRate({ body: { rateDate, currency, usdPerUnit: usdPerUnit.trim(), source: source.trim() } }),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: financeKeys.all });
      toast.show({ variant: 'success', message: f('fxSaved') });
      onClose();
    },
  });
  return (
    <Dialog
      open
      onClose={onClose}
      dismissible={!save.isPending}
      title={f('fxAdd')}
      testId="app-fx-dialog"
      secondaryAction={{ label: f('cancel'), onClick: onClose }}
      primaryAction={{
        label: f('fxAdd'),
        loading: save.isPending,
        onClick: () => {
          setChecked(true);
          if (valid) save.mutate();
        },
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <DateField label={f('fxDate')} value={rateDate} onChange={setDate} />
        <FormField label={f('fxCurrency')} required>
          <Select value={currency} onChange={setCurrency} options={CURRENCIES.map((value) => ({ value, label: value }))} />
        </FormField>
        <FormField label={f('fxValue')} required error={checked && !valueOk ? f('fxInvalid') : undefined}>
          <Input value={usdPerUnit} onChange={setValue} placeholder="0.0114" />
        </FormField>
        <FormField label={f('fxSource')} required helper={f('fxSourceHelp')}>
          <Input value={source} onChange={setSource} maxLength={64} />
        </FormField>
        {save.isError && (
          <div className="sm:col-span-2">
            {isCode(save.error, 'UNIQUE_CONSTRAINT') ? (
              <p className="text-body-sm text-danger" role="alert">
                {f('fxDuplicate')}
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
