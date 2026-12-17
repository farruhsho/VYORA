'use client';

import { catalogRoutes } from '@platform/contracts/dist/routes/catalog.routes';
import { useQuery, type QueryKey } from '@tanstack/react-query';
import { useI18n } from '@/i18n/provider';
import { apiFor } from '@/lib/api/client';
import { useSession } from '@/lib/session/provider';
import { useUrlFilters } from '@/lib/utils/useUrlFilters';
import { FILTERS, readFilters } from './filters';

export const browseApi = apiFor({ catalog: catalogRoutes });

/** The filters of the address, read the same way as on the server. */
export function useBrowseFilters() {
  const url = useUrlFilters(FILTERS);
  return { ...url, filters: readFilters((name) => url.values[name]) };
}

/**
 * A public list as the server rendered it, replaced by the answer for this person: their languages, and titles that are
 * shown only in their country. When that answer does not come, the public list stays.
 */
export function usePersonal<T>(key: QueryKey, published: T, load: (signal: AbortSignal) => Promise<T>): T {
  const { locale } = useI18n();
  const { ready } = useSession();
  const { data } = useQuery<T>({
    queryKey: ['catalog', ...key, locale.code],
    queryFn: ({ signal }) => load(signal),
    enabled: ready,
  });
  return data ?? published;
}
