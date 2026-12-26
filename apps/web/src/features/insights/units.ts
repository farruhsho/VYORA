import type { MetricUnit } from '@platform/contracts';
import type { Formatter } from '@/i18n/format';

/** A number of a report in its unit, as text. Null is the caller's "no data". */
export function formatMetric(format: Formatter, unit: MetricUnit, value: number): string {
  switch (unit) {
    case 'RATIO':
      return format.percent(value, 1);
    case 'SECONDS':
      return formatSeconds(format, value);
    case 'USD_MICROS':
      return format.usdMicros(value);
    case 'COUNT':
      return format.number(value, { maximumFractionDigits: Number.isInteger(value) ? 0 : 1 });
  }
}

/** A count that a filter can leave unknown (contract PERFORMANCE_SHAPE): a dash, not zero. */
export const formatCount = (format: Formatter, value: number | null): string =>
  value === null ? '—' : format.number(value);

/** 45 s, 12 min, 3.5 h: watch time reads best in the largest whole unit. */
export function formatSeconds(format: Formatter, seconds: number): string {
  const [amount, unit] =
    seconds >= 3600
      ? [seconds / 3600, 'hour']
      : seconds >= 60
        ? [seconds / 60, 'minute']
        : [seconds, 'second'];
  return format.number(amount, { style: 'unit', unit, unitDisplay: 'short', maximumFractionDigits: 1 });
}

/** Change against the period before, as StatCard shows it. Null when there is nothing to compare. */
export function changeOf(
  format: Formatter,
  unit: MetricUnit,
  value: number | null,
  previous: number | null,
  points: (value: string) => string,
): { value: string; direction: 'up' | 'down' | 'flat' } | null {
  if (value === null || previous === null) return null;
  const difference = value - previous;
  const direction = difference > 0 ? 'up' : difference < 0 ? 'down' : 'flat';
  if (unit === 'RATIO') {
    return {
      value: points(format.number(difference * 100, { maximumFractionDigits: 1, signDisplay: 'exceptZero' })),
      direction,
    };
  }
  if (previous === 0)
    return {
      value: format.number(difference, { signDisplay: 'exceptZero', maximumFractionDigits: 1 }),
      direction,
    };
  return {
    value: format.number(difference / previous, {
      style: 'percent',
      maximumFractionDigits: 0,
      signDisplay: 'exceptZero',
    }),
    direction,
  };
}
