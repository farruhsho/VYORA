/** Routes of the analytics domain. Schemas: ../analytics.ts. Files of these reports: admin.createExport. */
import {
  AnalyticsAdsReportSchema,
  AnalyticsAlertListSchema,
  AnalyticsBreakdownQuerySchema,
  AnalyticsBreakdownSchema,
  AnalyticsEpisodeReportSchema,
  AnalyticsEventListQuerySchema,
  AnalyticsEventPageSchema,
  AnalyticsFilterSchema,
  AnalyticsFunnelParamsSchema,
  AnalyticsFunnelSchema,
  AnalyticsGuestReportSchema,
  AnalyticsOverviewSchema,
  AnalyticsProductionQuerySchema,
  AnalyticsProductionReportSchema,
  AnalyticsRetentionQuerySchema,
  AnalyticsRetentionSchema,
  AnalyticsRewardedUnlockReportSchema,
  AnalyticsRewardsReportSchema,
  AnalyticsSeriesListQuerySchema,
  AnalyticsSeriesPageSchema,
  AnalyticsSeriesReportSchema,
  AnalyticsSubscriptionsReportSchema,
  AnalyticsTimeseriesQuerySchema,
  AnalyticsTimeseriesSchema,
  AnalyticsTrustReportSchema,
  AnalyticsViewerFunnelQuerySchema,
  AnalyticsViewerFunnelSchema,
} from '../analytics';
import { idParams } from '../common';
import { ClientEventBatchResultSchema, ClientEventBatchSchema } from '../events';
import { defineRoutes } from '../route';

/** Metrics of two groups: people (platform) and money (the owner). The answer holds what the caller may see now. */
const DASHBOARD = { permission: ['analytics.platform.read', 'finance.report.read'] } as const;
const PLATFORM = { permission: 'analytics.platform.read' } as const;
const CONTENT = { permission: 'analytics.content.read' } as const;

export const analyticsRoutes = defineRoutes('analytics', {
  ingestEvents: {
    method: 'POST',
    path: '/events',
    auth: 'guest',
    description: 'Send up to 100 client events. An event id that was sent before is ignored (BI-001)',
    body: ClientEventBatchSchema,
    response: ClientEventBatchResultSchema,
    status: 202,
    rateLimit: 'telemetry',
  },

  // ---- dashboard (A01) ----
  getOverview: {
    method: 'GET',
    path: '/admin/analytics/overview',
    auth: DASHBOARD,
    description: 'Executive dashboard: measured values and estimates in separate lists (ADM-001, brief 3.6)',
    query: AnalyticsFilterSchema,
    response: AnalyticsOverviewSchema,
  },
  listAlerts: {
    method: 'GET',
    path: '/admin/analytics/alerts',
    auth: {
      permission: [
        'analytics.platform.read',
        'finance.operations.read',
        'analytics.trust.read',
        'content.publish',
        'system.health.read',
        'security.center',
      ],
    },
    description: 'Open problems in the areas the caller works in, most urgent first',
    response: AnalyticsAlertListSchema,
  },
  getTimeseries: {
    method: 'GET',
    path: '/admin/analytics/timeseries',
    auth: DASHBOARD,
    description: 'Up to six metrics over time',
    query: AnalyticsTimeseriesQuerySchema,
    response: AnalyticsTimeseriesSchema,
  },
  getBreakdown: {
    method: 'GET',
    path: '/admin/analytics/breakdown',
    auth: DASHBOARD,
    description: 'One metric by platform, country, language, title or kind of viewer',
    query: AnalyticsBreakdownQuerySchema,
    response: AnalyticsBreakdownSchema,
  },
  getRetention: {
    method: 'GET',
    path: '/admin/analytics/retention',
    auth: PLATFORM,
    description: 'Retention of first-session cohorts',
    query: AnalyticsRetentionQuerySchema,
    response: AnalyticsRetentionSchema,
  },
  getFunnel: {
    method: 'GET',
    path: '/admin/analytics/funnels/:funnelKey',
    auth: { permission: ['analytics.platform.read', 'users.read'] },
    description: 'Steps from a locked episode to an unlock, or from the first play to an account',
    params: AnalyticsFunnelParamsSchema,
    query: AnalyticsFilterSchema,
    response: AnalyticsFunnelSchema,
  },
  getViewerFunnel: {
    method: 'GET',
    path: '/admin/analytics/viewer-funnel',
    auth: PLATFORM,
    description:
      'New people from the first visit to a payment, by day, title, source or campaign, from the records of the platform',
    query: AnalyticsViewerFunnelQuerySchema,
    response: AnalyticsViewerFunnelSchema,
  },
  listEvents: {
    method: 'GET',
    path: '/admin/analytics/events',
    auth: PLATFORM,
    description: 'Events behind a number, without the people who caused them (BI-006)',
    query: AnalyticsEventListQuerySchema,
    response: AnalyticsEventPageSchema,
  },

  // ---- content (A05, A30, studio) ----
  listSeriesPerformance: {
    method: 'GET',
    path: '/admin/analytics/series',
    auth: CONTENT,
    description: 'Most watched series and films with views by access method, completion and revenue (BI-003)',
    query: AnalyticsSeriesListQuerySchema,
    response: AnalyticsSeriesPageSchema,
  },
  getSeriesReport: {
    method: 'GET',
    path: '/admin/analytics/series/:seriesId',
    auth: CONTENT,
    description: 'One series or film by day, episode, language, country and platform',
    params: idParams('seriesId'),
    query: AnalyticsFilterSchema.omit({ seriesId: true }),
    response: AnalyticsSeriesReportSchema,
  },
  getEpisodeReport: {
    method: 'GET',
    path: '/admin/analytics/episodes/:episodeId',
    auth: CONTENT,
    description: 'One episode with its drop-off curve',
    params: idParams('episodeId'),
    query: AnalyticsFilterSchema.omit({ seriesId: true }),
    response: AnalyticsEpisodeReportSchema,
  },

  // ---- reports of single areas ----
  getProductionReport: {
    method: 'GET',
    path: '/admin/analytics/production',
    auth: { permission: ['analytics.production.read', 'finance.report.read'] },
    description: 'Cost, failures, duration and ratings by provider, model, task or title (BI-005)',
    query: AnalyticsProductionQuerySchema,
    response: AnalyticsProductionReportSchema,
  },
  getGuestReport: {
    method: 'GET',
    path: '/admin/analytics/guests',
    auth: { permission: ['analytics.platform.read', 'users.read'] },
    description: 'Guest sessions and how many become accounts (A03)',
    query: AnalyticsFilterSchema,
    response: AnalyticsGuestReportSchema,
  },
  getTrustReport: {
    method: 'GET',
    path: '/admin/analytics/trust',
    auth: { permission: 'analytics.trust.read' },
    description: 'Moderation queue, deadlines, decisions, appeals and copyright notices',
    query: AnalyticsFilterSchema,
    response: AnalyticsTrustReportSchema,
  },
  getRewardsReport: {
    method: 'GET',
    path: '/admin/analytics/rewards',
    auth: { permission: ['economy.config.read', 'economy.config.edit', 'finance.operations.read'] },
    description: 'Claims, issued bonus coins and reached caps (A19)',
    query: AnalyticsFilterSchema,
    response: AnalyticsRewardsReportSchema,
  },
  getRewardedUnlockReport: {
    method: 'GET',
    path: '/admin/analytics/rewarded-unlocks',
    auth: { permission: ['platform.ads.edit', 'economy.reward_limit.edit', 'finance.operations.read'] },
    description:
      'Rewarded unlocks: requests, proofs, limits reached, titles, countries and ad revenue (brief 6)',
    query: AnalyticsFilterSchema,
    response: AnalyticsRewardedUnlockReportSchema,
  },
  getAdsReport: {
    method: 'GET',
    path: '/admin/analytics/ads',
    auth: { permission: ['platform.ads.edit', 'finance.operations.read'] },
    description: 'Requests, views, verified rewards and the earnings that the networks report (A20)',
    query: AnalyticsFilterSchema,
    response: AnalyticsAdsReportSchema,
  },
  getSubscriptionsReport: {
    method: 'GET',
    path: '/admin/analytics/subscriptions',
    auth: { permission: ['economy.config.read', 'economy.config.edit', 'finance.operations.read'] },
    description: 'Subscribers by state, new, ended and recovered subscriptions (A21)',
    query: AnalyticsFilterSchema,
    response: AnalyticsSubscriptionsReportSchema,
  },
});
