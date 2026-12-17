import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { DAY, addMs } from '../../../kernel/util/time';

/** Numbers of one series that the ranking needs (BR-903). Test accounts and suspicious views are already left out. */
export interface SeriesSignals {
  /** Distinct viewers of the last 7 days, and of the 7 days that ended a day earlier. */
  viewers: number;
  previousViewers: number;
  /** Episodes 1 to 3 in the last 30 days. */
  starts: number;
  completes: number;
  /** Share of the viewers of the last 30 days who watched an episode twice. */
  rewatchRate: number;
}
export interface StatsSnapshot {
  /** Null: nothing was ever computed. */
  computedAt: Date | null;
  bySeries: Record<string, SeriesSignals>;
}

/** Where the numbers come from. */
export abstract class SeriesStats {
  abstract latest(now: Date): Promise<StatsSnapshot>;
}

interface Row {
  series_id: string;
  viewers: number;
  previous_viewers: number;
  starts: number;
  completes: number;
  viewers_30d: number;
  rewatch_30d: number;
  computed_at: Date;
}

/** Reads the daily rollup of `analytics`. Until its job exists the table is empty and the ranking uses other signals. */
@Injectable()
export class DailySeriesStats extends SeriesStats {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async latest(now: Date): Promise<StatsSnapshot> {
    const today = now.toISOString().slice(0, 10);
    const firstDay = addMs(now, -29 * DAY)
      .toISOString()
      .slice(0, 10);
    const rows = await this.prisma.replica.$queryRaw<Row[]>`
      SELECT series_id,
             coalesce(sum(distinct_viewers) FILTER (WHERE date > ${today}::date - 7), 0)::int AS viewers,
             coalesce(sum(distinct_viewers) FILTER (
               WHERE date > ${today}::date - 8 AND date < ${today}::date), 0)::int AS previous_viewers,
             sum(first_episodes_starts)::int AS starts,
             sum(first_episodes_completes)::int AS completes,
             sum(distinct_viewers)::int AS viewers_30d,
             sum(rewatch_viewers)::int AS rewatch_30d,
             max(computed_at) AS computed_at
        FROM series_stats_daily
       WHERE date BETWEEN ${firstDay}::date AND ${today}::date
       GROUP BY series_id`;
    const computedAt = rows.reduce<Date | null>(
      (latest, { computed_at }) => (latest === null || computed_at > latest ? computed_at : latest),
      null,
    );
    return {
      computedAt,
      bySeries: Object.fromEntries(
        rows.map((row) => [
          row.series_id,
          {
            viewers: row.viewers,
            previousViewers: row.previous_viewers,
            starts: row.starts,
            completes: row.completes,
            rewatchRate: row.viewers_30d === 0 ? 0 : row.rewatch_30d / row.viewers_30d,
          },
        ]),
      ),
    };
  }
}
