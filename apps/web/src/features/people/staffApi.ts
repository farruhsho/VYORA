import type { AdminRoleMatrix } from '@platform/contracts';
import { adminRoutes } from '@platform/contracts/dist/routes/admin.routes';
import { securityRoutes } from '@platform/contracts/dist/routes/security.routes';
import { useQuery } from '@tanstack/react-query';
import { apiFor } from '@/lib/api/client';

/** The routes of A04 (staff and roles) and the staff actions of A45 (second factor, sessions). */
export const peopleApi = apiFor({ admin: adminRoutes, security: securityRoutes });

export const STAFF_KEY = ['admin', 'staff'] as const;
export const ROLES_KEY = ['admin', 'roles'] as const;

/** The roles and the permission catalogue. Changes rarely: one fetch serves the filter, the dialog and the matrix. */
export function useRoleMatrix() {
  return useQuery<AdminRoleMatrix>({
    queryKey: ROLES_KEY,
    queryFn: ({ signal }) => peopleApi.admin.listRoles(undefined, { signal }),
    staleTime: 60_000,
  });
}
