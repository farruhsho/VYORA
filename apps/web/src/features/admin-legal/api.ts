import { adminRoutes } from '@platform/contracts/dist/routes/admin.routes';
import { apiFor } from '@/lib/api/client';

/** The admin routes of the legal texts and the tester allowlist (A32). */
export const api = apiFor({ admin: adminRoutes });

/** Query keys; a change invalidates the group it touched. */
export const keys = {
  documents: ['admin', 'legal-documents'] as const,
  document: (id: string) => ['admin', 'legal-documents', 'one', id] as const,
  version: (docType: string, version: string) =>
    ['admin', 'legal-documents', 'version', docType, version] as const,
  testers: ['admin', 'testers'] as const,
};
