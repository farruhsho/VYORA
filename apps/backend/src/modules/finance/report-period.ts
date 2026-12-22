import type { AnalyticsGranularity } from '@platform/contracts';
import { AppError } from '../../common/errors/app-error';
import { dateInZone } from '../../kernel/util/time';

/** Days of a report in the time zone of the caller (BI-006). Without dates: the last 7 days, today included. */
export interface ReportPeriod {
  from: string;
  to: string;
  timeZone: string;
  /** Today in the zone. */
  today: string;
}

const MAX_DAYS = 366;

export const addDays = (day: string, days: number): string => {
  const at = new Date(`${day}T00:00:00Z`);
  at.setUTCDate(at.getUTCDate() + days);
  return at.toISOString().slice(0, 10);
};

export const daysBetween = (from: string, to: string): number =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

export function reportPeriod(
  query: { from?: string; to?: string; timeZone?: string },
  now: Date,
  defaultDays = 7,
): ReportPeriod {
  const timeZone = query.timeZone ?? 'UTC';
  const today = dateInZone(now, timeZone);
  const to = query.to ?? (query.from && query.from > today ? query.from : today);
  const from = query.from ?? addDays(to, -(defaultDays - 1));
  if (from > to) {
    throw new AppError('VALIDATION_FAILED', [
      { path: 'from', code: 'too_big', message: 'The period must not start after it ends' },
    ]);
  }
  if (daysBetween(from, to) >= MAX_DAYS) {
    throw new AppError('VALIDATION_FAILED', [
      { path: 'to', code: 'too_big', message: `A report covers at most ${MAX_DAYS} days` },
    ]);
  }
  return { from, to, timeZone, today };
}

/** First day of the bucket that holds `day`: the day, the Monday of its ISO week, or the first of its month. */
export function bucketStart(day: string, granularity: AnalyticsGranularity): string {
  if (granularity === 'DAY') return day;
  if (granularity === 'MONTH') return `${day.slice(0, 7)}-01`;
  const weekday = new Date(`${day}T00:00:00Z`).getUTCDay(); // 0 = Sunday
  return addDays(day, -((weekday + 6) % 7));
}

/** The buckets of a period, in order, each with its first and last day inside the period. */
export function buckets(
  period: { from: string; to: string },
  granularity: AnalyticsGranularity,
): { start: string; first: string; last: string; fullEnd: string }[] {
  const out: { start: string; first: string; last: string; fullEnd: string }[] = [];
  let day = period.from;
  while (day <= period.to) {
    const start = bucketStart(day, granularity);
    const fullEnd =
      granularity === 'DAY'
        ? start
        : granularity === 'WEEK'
          ? addDays(start, 6)
          : addDays(bucketStart(addDays(`${start.slice(0, 7)}-28`, 4), 'MONTH'), -1);
    const last = fullEnd < period.to ? fullEnd : period.to;
    out.push({ start, first: day, last, fullEnd });
    day = addDays(last, 1);
  }
  return out;
}
