import { analyticsRoutes } from '@platform/contracts/dist/routes/analytics.routes';
import { apiFor } from '@/lib/api/client';

export const api = apiFor({ analytics: analyticsRoutes });

/** Query keys of the reports; every report of a period shares the first three parts. */
export const insightsKeys = {
  all: ['admin', 'insights'] as const,
  overview: (query: object) => ['admin', 'insights', 'overview', query] as const,
  alerts: ['admin', 'insights', 'alerts'] as const,
  timeseries: (query: object) => ['admin', 'insights', 'timeseries', query] as const,
  retention: (query: object) => ['admin', 'insights', 'retention', query] as const,
  funnel: (key: string, query: object) => ['admin', 'insights', 'funnel', key, query] as const,
  series: (query: object) => ['admin', 'insights', 'series', query] as const,
  seriesReport: (id: string, query: object) => ['admin', 'insights', 'series', id, query] as const,
  episodeReport: (id: string, query: object) => ['admin', 'insights', 'episode', id, query] as const,
  rewarded: (query: object) => ['admin', 'insights', 'rewarded', query] as const,
  ads: (query: object) => ['admin', 'insights', 'ads', query] as const,
  plans: (query: object) => ['admin', 'insights', 'plans', query] as const,
};
