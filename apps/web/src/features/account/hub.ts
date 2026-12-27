'use client';

import type { AccessRewardQuota, SessionList } from '@platform/contracts';
import { usersRoutes } from '@platform/contracts/dist/routes/users.routes';
import { walletRoutes } from '@platform/contracts/dist/routes/wallet.routes';
import { useQuery } from '@tanstack/react-query';
import { MONEY_KEY } from '@/features/wallet/queries';
import type { Translator } from '@/i18n/translator';
import { apiFor } from '@/lib/api/client';
import { useSession } from '@/lib/session/provider';
import { SESSIONS_KEY } from './security-keys';

const api = apiFor({ wallet: walletRoutes, users: usersRoutes });

/**
 * The e-mail on a screen that others may see over the shoulder: the first two characters of the name and the domain.
 * `qa-money-1@dastovia.test` → `qa•••@dastovia.test`.
 */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf('@');
  if (at <= 0) return email;
  const name = email.slice(0, at);
  const kept = [...name].slice(0, name.length > 2 ? 2 : 1).join('');
  return `${kept}•••${email.slice(at)}`;
}

/**
 * The number of a list from its first page. The lists have no total, so a full first page with more behind it reads
 * "24+": never a number the server did not give. Undefined while the list is not loaded, and for an empty list: a column
 * of zeros tells nobody anything.
 */
export function listCount(
  t: Translator,
  page: { items: readonly unknown[]; nextCursor: string | null } | undefined,
): string | undefined {
  if (!page) return undefined;
  const n = page.items.length;
  if (n === 0) return undefined;
  return page.nextCursor ? t('account.hubCountMore', { n }) : String(n);
}

/**
 * Today's rewarded-ad unlocks (BR-216). The eligibility route answers the quota for any purpose; COINS asks about no
 * episode, so it is the cheap question. Under MONEY_KEY: an unlock invalidates it.
 */
export function useAdQuota() {
  const { status } = useSession();
  return useQuery<AccessRewardQuota>({
    queryKey: [...MONEY_KEY, 'ad-quota', status],
    queryFn: async ({ signal }) =>
      (await api.wallet.getAdEligibility({ query: { purpose: 'COINS' } }, { signal })).quota,
    enabled: status === 'user',
    staleTime: 30_000,
  });
}

/** The signed-in devices, the same cache as the security page. */
export function useSessionList() {
  const { status } = useSession();
  return useQuery<SessionList>({
    queryKey: SESSIONS_KEY,
    queryFn: ({ signal }) => api.users.listSessions(undefined, { signal }),
    enabled: status === 'user',
  });
}
