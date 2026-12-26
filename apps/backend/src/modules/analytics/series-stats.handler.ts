import { Injectable } from '@nestjs/common';
import { JobHandler, type JobContext, type JobHandlerOf } from '../../kernel/jobs/job-handler';
import { DailyMetricsRollup } from './rollup.job';
import { SeriesStatsStore } from './series-stats';

/** Every hour: statistics per title and episode for the ranking and the reports (S-7), and the daily dashboard totals. */
@Injectable()
@JobHandler('analytics.rollup')
export class RollupHandler implements JobHandlerOf<'analytics.rollup'> {
  constructor(
    private readonly stats: SeriesStatsStore,
    private readonly daily: DailyMetricsRollup,
  ) {}

  async handle(_data: object, { logger }: JobContext): Promise<void> {
    const result = await this.stats.rollup();
    logger.log(result, 'Statistics per title and episode computed');
    const totals = await this.daily.run();
    logger.log(totals, 'Daily dashboard totals computed');
  }
}
