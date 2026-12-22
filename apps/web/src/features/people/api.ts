import { adminRoutes } from '@platform/contracts/dist/routes/admin.routes';
import { apiFor } from '@/lib/api/client';

export const api = apiFor({ admin: adminRoutes });

/** Query keys of users and guests. A change of one account reloads its list and its detail. */
export const keys = {
  users: ['admin', 'people', 'users'] as const,
  user: (userId: string) => ['admin', 'people', 'users', userId] as const,
  sessions: (userId: string) => ['admin', 'people', 'users', userId, 'sessions'] as const,
  guest: (guestSessionId: string) => ['admin', 'people', 'guests', guestSessionId] as const,
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isId = (value: string): boolean => UUID.test(value.trim());
