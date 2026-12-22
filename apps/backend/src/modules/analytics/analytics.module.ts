import { Module } from '@nestjs/common';
import { ANALYTICS_TRACKER } from '../../kernel/ports/ports';
import { AlertsService } from './alerts.service';
import { AnalyticsAdminController } from './analytics-admin.controller';
import { AnalyticsController } from './analytics.controller';
import { AnalyticsService } from './analytics.service';
import { AttributionService } from './attribution.service';
import { ContentReportsService } from './content-reports.service';
import { MonetizationReportsService } from './monetization-reports.service';
import { ReportFrames } from './report-frame';
import { ReportsService } from './reports.service';
import { DailyMetricsRollup } from './rollup.job';
import { SeriesStatsStore } from './series-stats';
import { RollupHandler } from './series-stats.handler';
import { ViewerFunnelService } from './viewer-funnel.service';

/** Event intake, the statistics per title and the reports of the admin panel (BI-001..007). */
@Module({
  controllers: [AnalyticsController, AnalyticsAdminController],
  providers: [
    AnalyticsService,
    { provide: ANALYTICS_TRACKER, useExisting: AnalyticsService },
    RollupHandler,
    SeriesStatsStore,
    DailyMetricsRollup,
    ReportFrames,
    ReportsService,
    ContentReportsService,
    MonetizationReportsService,
    AlertsService,
    AttributionService,
    ViewerFunnelService,
  ],
  exports: [AnalyticsService],
})
export class AnalyticsModule {}
