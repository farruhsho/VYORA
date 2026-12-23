'use client';

import type { AnalyticsMeta, MetricBasis } from '@platform/contracts';
import { clsx } from 'clsx';
import { Lock } from 'lucide-react';
import type { ReactNode } from 'react';
import { Badge } from '@/components/ui/Badge';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { Checkbox } from '@/components/ui/Choice';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { FormField } from '@/components/ui/FormField';
import { Select } from '@/components/ui/Select';
import { LoadingRegion, Skeleton } from '@/components/ui/Skeleton';
import { ReauthCancelled } from '@/features/account/useReauth';
import { isCode } from '@/features/auth/fields';
import { useI18n } from '@/i18n/provider';
import { useUrlFilters } from '@/lib/utils/useUrlFilters';
import { DateField } from './DateField';
import { FilterLine } from './FilterLine';
import { DAY } from './labels';
import type { FinanceText } from './text';
import { useFinanceText } from './useFinanceText';

export const REPORT_FILTERS = ['from', 'to', 'test', 'country', 'step'] as const;

/** Time zone of the browser: the founder reads his own days. Falls back to UTC. */
export function browserZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

/** Filters of a money report, kept in the address. */
export function useReportFilters() {
  const { values, set } = useUrlFilters(REPORT_FILTERS);
  const query = {
    from: DAY.test(values.from) ? values.from : undefined,
    to: DAY.test(values.to) ? values.to : undefined,
    timeZone: browserZone(),
    includeTest: values.test === '1',
    countryCode: /^[A-Z]{2}$/.test(values.country) ? [values.country] : undefined,
  };
  return { values, set, query };
}

/** The countries of the filter, by name: a code says nothing to the owner. */
const COUNTRIES = ['KG', 'KZ', 'UZ', 'TJ', 'RU', 'US'] as const;

export function ReportFilters({
  filters,
  countries = true,
  step = false,
  days = 7,
}: {
  filters: ReturnType<typeof useReportFilters>;
  countries?: boolean;
  step?: boolean;
  /** The days the server counts when no date is chosen (the default of this report's route). */
  days?: number;
}) {
  const f = useFinanceText();
  const { format, locale } = useI18n();
  const { values, set, query } = filters;
  const filtered = REPORT_FILTERS.some((name) => values[name]);
  const day = (value: string) => format.date(`${value}T12:00:00Z`, 'date', 'UTC');
  const countryName = (code: string) =>
    new Intl.DisplayNames([locale.code], { type: 'region', fallback: 'code' }).of(code) ?? code;
  const { from, to } = query;
  const chosen = [
    from && to
      ? f('filterRange', { from: day(from), to: day(to) })
      : from
        ? f('filterFrom', { day: day(from) })
        : to
          ? f('filterTo', { day: day(to) })
          : f('filterLastDays', { n: days }),
    ...(countries ? [query.countryCode ? countryName(query.countryCode[0]!) : f('filterAllCountries')] : []),
    ...(step && (values.step === 'WEEK' || values.step === 'MONTH') ? [f(`filterStep_${values.step}`)] : []),
    ...(query.includeTest ? [f('filterTest')] : []),
  ];
  return (
    <FilterLine chosen={chosen} testId="app-report-filters">
      <DateField label={f('dateFrom')} value={values.from} onChange={(from) => set({ from })} />
      <DateField label={f('dateTo')} value={values.to} onChange={(to) => set({ to })} />
      {countries && (
        <FormField label={f('country')}>
          <Select
            value={values.country}
            onChange={(country) => set({ country })}
            options={[
              { value: '', label: f('anyCountry') },
              ...COUNTRIES.map((code) => ({ value: code, label: countryName(code) })),
            ]}
          />
        </FormField>
      )}
      {step && (
        <FormField label={f('granularity')}>
          <Select
            value={values.step || 'DAY'}
            onChange={(next) => set({ step: next === 'DAY' ? '' : next })}
            options={(['DAY', 'WEEK', 'MONTH'] as const).map((value) => ({
              value,
              label: f(`gran_${value}`),
            }))}
          />
        </FormField>
      )}
      <div className="flex flex-wrap items-end gap-3 sm:col-span-2 lg:col-span-4">
        <Checkbox
          checked={values.test === '1'}
          onChange={(on) => set({ test: on ? '1' : '' })}
          label={f('includeTest')}
        />
        {filtered && (
          <Button
            variant="ghost"
            label={f('clearFilters')}
            onClick={() => set(Object.fromEntries(REPORT_FILTERS.map((name) => [name, ''])))}
          />
        )}
      </div>
    </FilterLine>
  );
}

/** Period, time zone and the rule of conversion, next to every report (W3-1 acceptance 5). */
export function MetaLine({ meta }: { meta: AnalyticsMeta }) {
  const f = useFinanceText();
  const { format } = useI18n();
  return (
    <div className="mb-4 grid gap-2">
      <p className="text-body-sm text-fg-muted" data-testid="app-report-meta">
        {f('metaLine', {
          from: format.date(`${meta.from}T12:00:00Z`, 'date', 'UTC'),
          to: format.date(`${meta.to}T12:00:00Z`, 'date', 'UTC'),
          zone: meta.timeZone,
        })}
      </p>
      <TestDataNotice meta={meta} />
    </div>
  );
}

/** Numbers with test data in them are never shown without this. */
export function TestDataNotice({ meta }: { meta: AnalyticsMeta }) {
  const f = useFinanceText();
  return meta.includesTest ? <Banner variant="warning" body={f('metaTest')} /> : null;
}

/** «Asia/Bishkek» as a person says it. A city without a translation keeps the name it has in the zone. */
export function zoneCity(f: FinanceText, zone: string): string {
  const city = zone.split('/').at(-1)!;
  const key = `city_${city}`;
  return f.has(key) ? f(key) : city.replaceAll('_', ' ');
}

export function BasisBadge({ basis }: { basis: MetricBasis }) {
  const f = useFinanceText();
  return <Badge variant={basis === 'MEASURED' ? 'success' : 'info'} label={f(`basis_${basis}`)} />;
}

/**
 * One amount in USD. Facts and estimates never share a group: the heading of the group says which one it is, once
 * (SIMPLE_UI, Admin). A null amount shows the missing source, never zero (BR-890). The method of an estimate opens under
 * the number.
 */
export function MoneyCard({
  label,
  micros,
  missing,
  missingText,
  method,
  note,
  emphasis,
  testId,
}: {
  label: string;
  micros: number | null;
  /** Name of the source that would make the number. */
  missing?: string;
  /** The whole sentence shown instead of the number when it is not a missing source but a choice (for example a filter). */
  missingText?: string;
  method?: string;
  note?: string;
  emphasis?: boolean;
  testId?: string;
}) {
  const f = useFinanceText();
  const { format } = useI18n();
  return (
    <div
      className="rounded-card border border-(--vy-card-border) bg-(--vy-card-bg) p-(--vy-card-padding)"
      data-testid={testId}
    >
      <span className="text-label-lg text-fg-muted">{label}</span>
      {micros === null ? (
        <p className="mt-2 text-body-md text-warning" data-missing="true">
          {missingText ?? (missing ? f('missingSource', { source: missing }) : f('missing'))}
        </p>
      ) : (
        <p className={clsx('mt-2 tabular-nums', emphasis ? 'type-numeric-md' : 'type-title-md')}>
          {format.usdMicros(micros)}
        </p>
      )}
      {note && <p className="mt-1 text-body-sm text-fg-subtle">{note}</p>}
      {method && micros !== null && (
        <details className="mt-2 text-body-sm text-fg-muted">
          <summary className="cursor-pointer">{f('howCalculated')}</summary>
          <p className="mt-1">{method}</p>
        </details>
      )}
    </div>
  );
}

/** Loading, error, refused and cancelled confirmation of a report. */
export function ReportState({
  query,
  children,
}: {
  query: { isPending: boolean; isError: boolean; error: unknown; refetch: () => unknown };
  children: ReactNode;
}) {
  const f = useFinanceText();
  if (query.isPending) {
    return (
      <LoadingRegion className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 8 }, (_, index) => (
          <Skeleton key={index} shape="stat" />
        ))}
      </LoadingRegion>
    );
  }
  if (query.isError) {
    if (query.error instanceof ReauthCancelled) {
      return (
        <EmptyState
          variant="permission"
          icon={Lock}
          title={f('lockedTitle')}
          body={f('lockedBody')}
          action={{ label: f('lockedAction'), onClick: () => void query.refetch() }}
        />
      );
    }
    if (isCode(query.error, 'FORBIDDEN')) {
      return <EmptyState variant="permission" title={f('noMoneyTitle')} body={f('noMoneyBody')} />;
    }
    return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  }
  return <>{children}</>;
}

/** Section heading inside a report. `basis` marks the whole group as facts, once, instead of a badge on every card. */
export function Section({
  title,
  basis,
  aside,
  children,
}: {
  title: string;
  basis?: MetricBasis;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="mb-8">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <h2 className="type-title-lg">{title}</h2>
          {basis && <BasisBadge basis={basis} />}
        </div>
        {aside}
      </div>
      {children}
    </section>
  );
}

export const statusVariant = (status: string) =>
  status === 'OK'
    ? 'success'
    : status === 'PARTIAL'
      ? 'warning'
      : status === 'AWAITING_CONFIGURATION'
        ? 'danger'
        : 'neutral';

export const statusLabel = (f: FinanceText, status: string) =>
  f.has(`status_${status}`) ? f(`status_${status}` as never) : status;
