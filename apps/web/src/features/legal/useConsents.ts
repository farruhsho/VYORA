'use client';

import type { ConsentState, RecordConsentsRequest } from '@platform/contracts';
import { usersRoutes } from '@platform/contracts/dist/routes/users.routes';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { asAction } from '@/features/account/request';
import { linkLanding } from '@/lib/analytics/landing';
import { apiFor } from '@/lib/api/client';
import { useSession } from '@/lib/session/provider';

const api = apiFor({ users: usersRoutes });
export const CONSENTS_KEY = ['account', 'consents'] as const;

type Choices = RecordConsentsRequest['consents'];
type Purpose = Choices[number]['purpose'];

/** Where a consent dialog applies, silence means no. Elsewhere it means yes until the person says no (NFR-PRIV-02). */
export function allows(state: ConsentState | undefined, purpose: Purpose): boolean {
  if (!state) return false;
  return state.consents.find((entry) => entry.purpose === purpose)?.granted ?? !state.cmpRequired;
}

export const hasAnswered = (state: ConsentState, purpose: Purpose): boolean =>
  state.consents.some((entry) => entry.purpose === purpose);

/**
 * The choices about data of this visitor, guest or account. A tracker asks `allows(state, 'ANALYTICS')` before every
 * optional event; the API checks it once more.
 */
export function useConsents({ enabled = true }: { enabled?: boolean } = {}) {
  const { ready } = useSession();
  const client = useQueryClient();
  const query = useQuery({
    queryKey: CONSENTS_KEY,
    queryFn: ({ signal }) => api.users.getConsents(undefined, { signal }),
    enabled: ready && enabled,
    staleTime: 5 * 60_000,
  });
  const record = useMutation({
    ...asAction,
    scope: { id: 'consents' },
    mutationFn: ({
      choices,
      source = 'SETTINGS',
    }: {
      choices: Choices;
      source?: 'SETTINGS' | 'GPC_SIGNAL';
    }) => api.users.recordConsents({ body: { source, consents: choices } }),
    onSuccess: (state) => {
      client.setQueryData(CONSENTS_KEY, state);
      // The sender remembers the last answer for minutes. A "no" has to count from this moment.
      void import('@/lib/analytics/sender').then(({ forgetConsent }) => forgetConsent());
      if (state.cmpRequired && allows(state, 'ANALYTICS')) void linkLanding();
    },
  });
  return { query, record };
}
