import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Clock } from '../../kernel/clock/clock';
import { SettingsService } from '../../kernel/settings/settings.service';
import { contentHash } from '../../kernel/util/canonical-json';
import { dateInZone } from '../../kernel/util/time';
import { PrismaService } from '../../prisma/prisma.service';
import { DAILY_METRICS, dailyFigures } from './daily-figures';
import type { Frame } from './report-frame';
import { BACKFILL_DAYS, RECOMPUTED_DAYS, shiftDay } from './series-stats';

/** Totals without a dimension: the key of the empty dimension set. */
export const TOTAL_DIMENSIONS_KEY = contentHash({});

export interface DailyMetricsResult {
  from: string;
  to: string;
  rows: number;
  removed: number;
}

/**
 * Part of `analytics.rollup`: the daily totals of the dashboard metrics in `analytics_daily_metrics` (BI-002), in the
 * days of `platform.time_zone`, except `dau`, which counts UTC days as everywhere (PRD 1.1). Test rows are left out. A day on which nothing was recorded gets no rows ("no data"),
 * and rows of a recomputed day that no longer has data are removed. Values come from the same SQL as the dashboard.
 */
@Injectable()
export class DailyMetricsRollup {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly settings: SettingsService,
  ) {}

  async run(): Promise<DailyMetricsResult> {
    const now = this.clock.now();
    const zone = await this.settings.get('platform.time_zone');
    const today = dateInZone(now, zone);
    return this.prisma.inTransaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('analytics.rollup.daily_metrics', 0))`;
        const [last] = await tx.$queryRaw<{ day: string | null }[]>`
          SELECT to_char(max(date), 'YYYY-MM-DD') AS day FROM analytics_daily_metrics
           WHERE dimensions_key = ${TOTAL_DIMENSIONS_KEY} AND NOT is_test`;
        const from = last?.day
          ? minDay(last.day, shiftDay(today, -(RECOMPUTED_DAYS - 1)))
          : shiftDay(today, -(BACKFILL_DAYS - 1));
        const earliest = shiftDay(today, -(BACKFILL_DAYS - 1));
        const first = from < earliest ? earliest : from;
        const [bounds] = await tx.$queryRaw<{ starts_at: Date; ends_at: Date }[]>`
          SELECT (${first}::date)::timestamp AT TIME ZONE ${zone} AS starts_at,
                 (${today}::date + 1)::timestamp AT TIME ZONE ${zone} AS ends_at`;
        const frame: Frame = {
          from: first,
          to: today,
          zone,
          today,
          startsAt: bounds!.starts_at,
          endsAt: bounds!.ends_at,
          includeTest: false,
          now,
          filter: {},
        };
        const days = await dailyFigures(tx, frame, 'DAY');
        const values = days.flatMap((day) =>
          day.hasData
            ? DAILY_METRICS.flatMap((metric) => {
                const value = day.values[metric];
                return value === null
                  ? []
                  : [
                      Prisma.sql`(gen_random_uuid(), ${day.start}::date, ${metric},
                  ${TOTAL_DIMENSIONS_KEY}, '{}'::jsonb, ${value}, 'MEASURED', false, ${now})`,
                    ];
              })
            : [],
        );
        // The days are written again as a whole: a day that lost its data loses its rows.
        const removed = await tx.$executeRaw`
          DELETE FROM analytics_daily_metrics
           WHERE date BETWEEN ${first}::date AND ${today}::date AND dimensions_key = ${TOTAL_DIMENSIONS_KEY}
             AND NOT is_test AND basis = 'MEASURED' AND metric = ANY(${[...DAILY_METRICS]}::text[])`;
        let rows = 0;
        if (values.length > 0) {
          rows = await tx.$executeRaw`
            INSERT INTO analytics_daily_metrics AS t
                   (id, date, metric, dimensions_key, dimensions, value, basis, is_test, computed_at)
            VALUES ${Prisma.join(values)}
            ON CONFLICT (date, metric, dimensions_key, is_test, basis)
            DO UPDATE SET value = excluded.value, computed_at = excluded.computed_at`;
        }
        return { from: first, to: today, rows, removed: Math.max(0, removed - rows) };
      },
      { timeoutMs: 10 * 60_000 },
    );
  }
}

const minDay = (a: string, b: string): string => (a < b ? a : b);
