'use client';

import type { AnalyticsMeta } from '@platform/contracts';
import { hasPermission } from '@platform/contracts/dist/permissions';
import { useMemo } from 'react';
import { Banner } from '@/components/ui/Banner';
import { Checkbox } from '@/components/ui/Choice';
import { FormField } from '@/components/ui/FormField';
import { Select } from '@/components/ui/Select';
import { DateField } from '@/features/finance/DateField';
import { FilterLine } from '@/features/finance/FilterLine';
import { useI18n } from '@/i18n/provider';
import { useSession } from '@/lib/session/provider';
import { useUrlFilters } from '@/lib/utils/useUrlFilters';
import { useInsightsText } from './text';

export const REPORT_FILTERS = ['period', 'from', 'to', 'test'] as const;
const PRESETS = ['7', '30', '90'] as const;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The period and test-data switch that every report sends. */
export interface ReportQuery {
  from: string;
  to: string;
  timeZone: string;
  includeTest: boolean;
}

/** A day of the calendar of the browser, `2026-12-18`. */
export function localDay(at: Date = new Date()): string {
  const shifted = new Date(at.getTime() - at.getTimezoneOffset() * 60_000);
  return shifted.toISOString().slice(0, 10);
}

export const shiftDay = (day: string, days: number): string =>
  new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** Days are the days of the person who reads the report: the owner in Bishkek sees Bishkek days. */
export const browserTimeZone = (): string => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
};

/** The filters of the address as the query of the API. Without a choice: the last 7 days, today included. */
export function useReportQuery() {
  const filters = useUrlFilters(REPORT_FILTERS);
  const { period, from, to, test } = filters.values;
  const query = useMemo<ReportQuery>(() => {
    const today = localDay();
    const custom = period === 'custom' && DAY.test(from) && DAY.test(to) && from <= to;
    const days = PRESETS.includes(period as (typeof PRESETS)[number]) ? Number(period) : 7;
    return {
      from: custom ? from : shiftDay(today, -(days - 1)),
      to: custom ? to : today,
      timeZone: browserTimeZone(),
      includeTest: test === '1',
    };
  }, [period, from, to, test]);
  return { ...filters, query };
}

export function ReportFilters({ filters }: { filters: ReturnType<typeof useReportQuery> }) {
  const r = useInsightsText();
  const { format } = useI18n();
  const { me } = useSession();
  const { values, set, query } = filters;
  const mayTest = hasPermission(me?.permissions ?? [], 'analytics.test_data.read');
  const period = values.period || '7';
  const day = (value: string) => format.date(`${value}T12:00:00Z`, 'date', 'UTC');
  const chosen = [
    period === '30' || period === '90'
      ? r(`period${period}`)
      : period === 'custom'
        ? `${day(query.from)} – ${day(query.to)}`
        : r('period7'),
    ...(query.includeTest ? [r('filterTest')] : []),
  ];
  return (
    <FilterLine chosen={chosen}>
      <FormField label={r('period')}>
        <Select
          value={period}
          onChange={(next) =>
            set(
              next === 'custom'
                ? { period: next, from: query.from, to: query.to }
                : { period: next === '7' ? '' : next, from: '', to: '' },
            )
          }
          options={[
            { value: '7', label: r('period7') },
            { value: '30', label: r('period30') },
            { value: '90', label: r('period90') },
            { value: 'custom', label: r('periodCustom') },
          ]}
        />
      </FormField>
      {period === 'custom' && (
        <>
          <DateField label={r('from')} value={values.from} onChange={(from) => set({ from })} />
          <DateField label={r('to')} value={values.to} onChange={(to) => set({ to })} />
        </>
      )}
      {mayTest && (
        <div className="flex items-end">
          <Checkbox
            checked={values.test === '1'}
            onChange={(on) => set({ test: on ? '1' : '' })}
            label={r('includeTest')}
          />
        </div>
      )}
    </FilterLine>
  );
}

/** What a report covers: test data, an unfinished day and how fresh the events are. */
export function ReportMeta({ meta }: { meta: AnalyticsMeta | undefined }) {
  const r = useInsightsText();
  const { format } = useI18n();
  if (!meta) return null;
  return (
    <div className="mb-4 grid gap-2">
      {meta.includesTest && <Banner variant="warning" body={r('testBanner')} />}
      <p className="text-body-sm text-fg-muted">
        {meta.dataUntil
          ? r('dataUntil', { when: format.date(meta.dataUntil, 'dateTime') })
          : r('noEventsYet')}
        {meta.to >= localDay() && <> · {r('todayPartial')}</>}
      </p>
    </div>
  );
}
