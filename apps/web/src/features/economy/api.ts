import { adminRoutes } from '@platform/contracts/dist/routes/admin.routes';
import { apiFor } from '@/lib/api/client';

export const api = apiFor({ admin: adminRoutes });

/** Query keys of the owner's screens; a save invalidates the group it changed. */
export const keys = {
  settings: ['admin', 'settings'] as const,
  versions: (key: string) => ['admin', 'settings', key, 'versions'] as const,
  flags: ['admin', 'flags'] as const,
  integrations: ['admin', 'integrations'] as const,
  rewardPolicies: ['admin', 'reward-policies'] as const,
  products: ['admin', 'products'] as const,
  plans: ['admin', 'plans'] as const,
  paymentProviders: ['admin', 'payment-providers'] as const,
  ads: ['admin', 'ads'] as const,
  audit: ['admin', 'audit'] as const,
};
