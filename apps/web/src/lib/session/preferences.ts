'use client';

import type { Preferences, UpdatePreferencesRequest } from '@platform/contracts';
import { usersRoutes } from '@platform/contracts/dist/routes/users.routes';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFor } from '@/lib/api/client';
import { useSession } from './provider';

const api = apiFor({ users: usersRoutes });
export const PREFERENCES_KEY = ['me', 'preferences'] as const;

/** Viewing preferences of the account or of the guest. `update` sends only what changed. */
export function usePreferences(): {
  preferences: Preferences | undefined;
  update: (change: UpdatePreferencesRequest) => void;
} {
  const { ready } = useSession();
  const client = useQueryClient();
  const query = useQuery({
    queryKey: PREFERENCES_KEY,
    queryFn: ({ signal }) => api.users.getPreferences(undefined, { signal }),
    enabled: ready,
    staleTime: 5 * 60_000,
  });
  const { mutate } = useMutation({
    mutationFn: (change: UpdatePreferencesRequest) => api.users.updatePreferences({ body: change }),
    onSuccess: (saved) => client.setQueryData(PREFERENCES_KEY, saved),
  });
  return { preferences: query.data, update: mutate };
}
