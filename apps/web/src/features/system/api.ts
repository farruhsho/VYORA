import { securityRoutes } from '@platform/contracts/dist/routes/security.routes';
import { apiFor } from '@/lib/api/client';

export const api = apiFor({ security: securityRoutes });

/** Query keys of A45 and A46; a decision or a replay invalidates its group. */
export const systemKeys = {
  overview: ['admin', 'security', 'overview'] as const,
  events: ['admin', 'security', 'events'] as const,
  risk: ['admin', 'security', 'risk'] as const,
  riskFlag: (id: string) => ['admin', 'security', 'risk', id] as const,
  webhookSources: ['admin', 'security', 'webhooks', 'sources'] as const,
  webhookEvents: ['admin', 'security', 'webhooks', 'events'] as const,
  health: ['admin', 'system', 'health'] as const,
  queues: ['admin', 'system', 'queues'] as const,
  deadLetters: ['admin', 'system', 'dead-letters'] as const,
};
