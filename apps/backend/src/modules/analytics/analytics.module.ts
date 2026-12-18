import { Module } from '@nestjs/common';
import { ANALYTICS_TRACKER } from '../../kernel/ports/ports';
import { AnalyticsController } from './analytics.controller';
import { AnalyticsService } from './analytics.service';
import { SeriesStatsStore } from './series-stats';
import { RollupHandler } from './series-stats.handler';

/** Event intake and the statistics per title (layer 1). Dashboards are added here by the analytics engineer. */
@Module({
  controllers: [AnalyticsController],
  providers: [
    AnalyticsService,
    { provide: ANALYTICS_TRACKER, useExisting: AnalyticsService },
    RollupHandler,
    SeriesStatsStore,
  ],
  exports: [AnalyticsService],
})
export class AnalyticsModule {}
