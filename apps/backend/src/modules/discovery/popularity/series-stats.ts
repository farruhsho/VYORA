import { Injectable } from '@nestjs/common';
import { AnalyticsService } from '../../analytics/analytics.service';
import { CatalogIndex } from '../catalog-index.service';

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

/** Reads the daily rollup of `analytics` (S-7). A title without rows has no signals, and the ranking uses the others. */
@Injectable()
export class DailySeriesStats extends SeriesStats {
  constructor(
    private readonly analytics: AnalyticsService,
    private readonly index: CatalogIndex,
  ) {
    super();
  }

  async latest(now: Date): Promise<StatsSnapshot> {
    const ids = (await this.index.series('en-US')).map(({ id }) => id);
    const [week, weekBefore, month] = await Promise.all([
      this.analytics.seriesStats(ids, 7, { at: now }),
      this.analytics.seriesStats(ids, 7, { at: now, endingDaysAgo: 1 }),
      this.analytics.seriesStats(ids, 30, { at: now }),
    ]);
    let computedAt: Date | null = null;
    const bySeries: Record<string, SeriesSignals> = {};
    for (const [seriesId, stats] of month) {
      if (computedAt === null || stats.computedAt > computedAt) computedAt = stats.computedAt;
      bySeries[seriesId] = {
        viewers: week.get(seriesId)?.distinctViewers ?? 0,
        previousViewers: weekBefore.get(seriesId)?.distinctViewers ?? 0,
        starts: stats.firstEpisodesStarts,
        completes: stats.firstEpisodesCompletes,
        rewatchRate: stats.distinctViewers === 0 ? 0 : stats.rewatchViewers / stats.distinctViewers,
      };
    }
    return { computedAt, bySeries };
  }
}
