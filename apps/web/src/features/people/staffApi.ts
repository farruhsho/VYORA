import type { AdminRoleMatrix } from '@platform/contracts';
import { adminRoutes } from '@platform/contracts/dist/routes/admin.routes';
import { securityRoutes } from '@platform/contracts/dist/routes/security.routes';
import { useConfirmedQuery } from '@/features/account/useConfirmedQuery';
import { apiFor } from '@/lib/api/client';

/** The routes of A04 (staff and roles) and the staff actions of A45 (second factor, sessions). */
export const peopleApi = apiFor({ admin: adminRoutes, security: securityRoutes });

export const STAFF_KEY = ['admin', 'staff'] as const;
export const ROLES_KEY = ['admin', 'roles'] as const;

/**
 * The roles and the permission catalogue. Changes rarely: one fetch serves the filter, the dialog and the matrix.
 * `dialog` must be rendered: the API may ask for the password first.
 */
export function useRoleMatrix() {
  return useConfirmedQuery<AdminRoleMatrix>({
    queryKey: ROLES_KEY,
    queryFn: ({ signal }) => peopleApi.admin.listRoles(undefined, { signal }),
    staleTime: 60_000,
  });
}
