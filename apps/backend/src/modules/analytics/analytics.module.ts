import { Module } from '@nestjs/common';
import { ANALYTICS_TRACKER } from '../../kernel/ports/ports';
import { AnalyticsController } from './analytics.controller';
import { AnalyticsService } from './analytics.service';

/** Event intake (layer 1). Rollups and dashboards are added here by the analytics engineer. */
@Module({
  controllers: [AnalyticsController],
  providers: [AnalyticsService, { provide: ANALYTICS_TRACKER, useExisting: AnalyticsService }],
  exports: [AnalyticsService],
})
export class AnalyticsModule {}
