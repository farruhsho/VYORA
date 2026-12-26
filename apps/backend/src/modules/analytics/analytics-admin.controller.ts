import {
  routes,
  type AnalyticsAdsReport,
  type AnalyticsAlert,
  type AnalyticsEpisodeReport,
  type AnalyticsFunnel,
  type AnalyticsOverview,
  type AnalyticsRetention,
  type AnalyticsRewardedUnlockReport,
  type AnalyticsSeriesReport,
  type AnalyticsSeriesRow,
  type AnalyticsSubscriptionsReport,
  type AnalyticsTimeseries,
  type AnalyticsViewerFunnel,
  type Page,
} from '@platform/contracts';
import { Controller } from '@nestjs/common';
import type { UserActor } from '../../kernel/context/actor';
import { CurrentUser } from '../../kernel/context/request-context';
import { Input, Route, type RouteInput } from '../../kernel/http/route.decorator';
import { AlertsService } from './alerts.service';
import { ContentReportsService } from './content-reports.service';
import { MonetizationReportsService } from './monetization-reports.service';
import { ReportsService } from './reports.service';
import { ViewerFunnelService } from './viewer-funnel.service';

const api = routes.analytics;

/** Reports of the admin panel (A01, A05, A20, A21, A30). Read-only: nothing here changes data. */
@Controller()
export class AnalyticsAdminController {
  constructor(
    private readonly reports: ReportsService,
    private readonly content: ContentReportsService,
    private readonly monetization: MonetizationReportsService,
    private readonly alerts: AlertsService,
    private readonly viewerFunnel: ViewerFunnelService,
  ) {}

  @Route(api.getOverview)
  getOverview(
    @CurrentUser() actor: UserActor,
    @Input() { query }: RouteInput<typeof api.getOverview>,
  ): Promise<AnalyticsOverview> {
    return this.reports.overview(actor, query);
  }

  @Route(api.listAlerts)
  listAlerts(@CurrentUser() actor: UserActor): Promise<{ items: AnalyticsAlert[] }> {
    return this.alerts.list(actor);
  }

  @Route(api.getTimeseries)
  getTimeseries(
    @CurrentUser() actor: UserActor,
    @Input() { query }: RouteInput<typeof api.getTimeseries>,
  ): Promise<AnalyticsTimeseries> {
    return this.reports.timeseries(actor, query);
  }

  @Route(api.getRetention)
  getRetention(
    @CurrentUser() actor: UserActor,
    @Input() { query }: RouteInput<typeof api.getRetention>,
  ): Promise<AnalyticsRetention> {
    return this.reports.retention(actor, query);
  }

  @Route(api.getFunnel)
  getFunnel(
    @CurrentUser() actor: UserActor,
    @Input() { params, query }: RouteInput<typeof api.getFunnel>,
  ): Promise<AnalyticsFunnel> {
    return this.reports.funnel(actor, params.funnelKey, query);
  }

  @Route(api.getViewerFunnel)
  getViewerFunnel(
    @CurrentUser() actor: UserActor,
    @Input() { query }: RouteInput<typeof api.getViewerFunnel>,
  ): Promise<AnalyticsViewerFunnel> {
    return this.viewerFunnel.report(actor, query);
  }

  @Route(api.listSeriesPerformance)
  listSeriesPerformance(
    @CurrentUser() actor: UserActor,
    @Input() { query }: RouteInput<typeof api.listSeriesPerformance>,
  ): Promise<Page<AnalyticsSeriesRow>> {
    return this.content.listSeries(actor, query);
  }

  @Route(api.getSeriesReport)
  getSeriesReport(
    @CurrentUser() actor: UserActor,
    @Input() { params, query }: RouteInput<typeof api.getSeriesReport>,
  ): Promise<AnalyticsSeriesReport> {
    return this.content.seriesReport(actor, params.seriesId, query);
  }

  @Route(api.getEpisodeReport)
  getEpisodeReport(
    @CurrentUser() actor: UserActor,
    @Input() { params, query }: RouteInput<typeof api.getEpisodeReport>,
  ): Promise<AnalyticsEpisodeReport> {
    return this.content.episodeReport(actor, params.episodeId, query);
  }

  @Route(api.getRewardedUnlockReport)
  getRewardedUnlockReport(
    @CurrentUser() actor: UserActor,
    @Input() { query }: RouteInput<typeof api.getRewardedUnlockReport>,
  ): Promise<AnalyticsRewardedUnlockReport> {
    return this.monetization.rewardedUnlocks(actor, query);
  }

  @Route(api.getAdsReport)
  getAdsReport(
    @CurrentUser() actor: UserActor,
    @Input() { query }: RouteInput<typeof api.getAdsReport>,
  ): Promise<AnalyticsAdsReport> {
    return this.monetization.ads(actor, query);
  }

  @Route(api.getSubscriptionsReport)
  getSubscriptionsReport(
    @CurrentUser() actor: UserActor,
    @Input() { query }: RouteInput<typeof api.getSubscriptionsReport>,
  ): Promise<AnalyticsSubscriptionsReport> {
    return this.monetization.subscriptions(actor, query);
  }
}
