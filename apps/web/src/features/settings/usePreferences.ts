'use client';

import type { Preferences, UpdatePreferencesRequest } from '@platform/contracts';
import { usersRoutes } from '@platform/contracts/dist/routes/users.routes';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useToast } from '@/components/ui/Toast';
import { asAction } from '@/features/account/request';
import { useI18n } from '@/i18n/provider';
import { track } from '@/lib/analytics/track';
import { apiFor } from '@/lib/api/client';
import { PREFERENCES_KEY } from '@/lib/session/preferences';
import { useSession } from '@/lib/session/provider';

const api = apiFor({ users: usersRoutes });
const CHANGE = ['preferences'] as const;

/** Preferences of the account or of the guest. A change shows at once and goes back when the server refuses it. */
export function usePreferences() {
  const { t } = useI18n();
  const { ready } = useSession();
  const toast = useToast();
  const client = useQueryClient();
  const query = useQuery({
    queryKey: PREFERENCES_KEY,
    queryFn: ({ signal }) => api.users.getPreferences(undefined, { signal }),
    enabled: ready,
  });
  const change = useMutation({
    ...asAction,
    mutationKey: CHANGE,
    // Two quick changes are sent one after the other, so the last one is the one that stays.
    scope: { id: 'preferences' },
    mutationFn: (body: UpdatePreferencesRequest) => api.users.updatePreferences({ body }),
    onMutate: async (body) => {
      await client.cancelQueries({ queryKey: PREFERENCES_KEY });
      const before = client.getQueryData<Preferences>(PREFERENCES_KEY);
      if (before) client.setQueryData<Preferences>(PREFERENCES_KEY, { ...before, ...body });
      return { before };
    },
    onError: (_error, _body, context) => {
      if (context?.before) client.setQueryData(PREFERENCES_KEY, context.before);
    },
    onSuccess: (saved, body) => {
      for (const key of Object.keys(body)) track('settings_change', { key });
      // This one still counts. Another one means that a newer choice is already on the screen.
      if (client.isMutating({ mutationKey: CHANGE }) <= 1) client.setQueryData(PREFERENCES_KEY, saved);
      toast.show({ variant: 'success', message: t('account.saved') });
    },
  });
  return { query, change: change.mutate };
}
