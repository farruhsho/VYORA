import { adminRoutes } from '@platform/contracts/dist/routes/admin.routes';
import { financeRoutes } from '@platform/contracts/dist/routes/finance.routes';
import { moderationRoutes } from '@platform/contracts/dist/routes/moderation.routes';
import { apiFor } from '@/lib/api/client';

export const api = apiFor({ moderation: moderationRoutes, admin: adminRoutes, finance: financeRoutes });

/** Query keys of the trust screens. A change invalidates its whole group. */
export const trustKeys = {
  cases: ['admin', 'moderation', 'cases'] as const,
  case: (id: string) => ['admin', 'moderation', 'cases', id] as const,
  notices: ['admin', 'copyright', 'notices'] as const,
  notice: (id: string) => ['admin', 'copyright', 'notices', id] as const,
  tickets: ['admin', 'support', 'tickets'] as const,
  ticket: (id: string) => ['admin', 'support', 'tickets', id] as const,
  refundRequests: ['admin', 'finance', 'refund-requests'] as const,
};
