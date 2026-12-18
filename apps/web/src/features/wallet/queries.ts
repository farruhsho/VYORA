'use client';

import type {
  LedgerFilter,
  LedgerPage,
  UnlockSeriesPage,
  UnlockedEpisodePage,
  Wallet,
} from '@platform/contracts';
import { walletRoutes } from '@platform/contracts/dist/routes/wallet.routes';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useI18n } from '@/i18n/provider';
import { apiFor } from '@/lib/api/client';
import { useSession } from '@/lib/session/provider';

export const walletApi = apiFor({ wallet: walletRoutes });

/**
 * Everything that a payment, a refund or an unlock can change: balance, history, unlocks, plans, payments. One prefix,
 * so that one invalidation after money moved reloads all of it.
 */
export const MONEY_KEY = ['money'] as const;
export const WALLET_KEY = [...MONEY_KEY, 'wallet'] as const;

/** The balance of the account. Guests have none (BR-203). Always the number of the server (WAL-003). */
export function useWallet(enabled = true) {
  const { status } = useSession();
  return useQuery<Wallet>({
    queryKey: WALLET_KEY,
    queryFn: ({ signal }) => walletApi.wallet.getWallet(undefined, { signal }),
    enabled: status === 'user' && enabled,
    staleTime: 15_000,
  });
}

const PAGE = 20;

/** The history, newest first; `filter` undefined = every row. */
export function useLedger(filter: LedgerFilter | undefined, limit = PAGE) {
  const { locale } = useI18n();
  const { status } = useSession();
  return useInfiniteQuery<LedgerPage>({
    queryKey: [...MONEY_KEY, 'ledger', filter ?? 'ALL', limit, locale.code],
    queryFn: ({ pageParam, signal }) =>
      walletApi.wallet.listLedger(
        { query: { type: filter, locale: locale.code, limit, cursor: pageParam as string | undefined } },
        { signal },
      ),
    initialPageParam: undefined,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    enabled: status === 'user',
    staleTime: 0,
  });
}

/** Series with unlocked episodes, last unlocked first (V19). */
export function useUnlockedSeries() {
  const { locale } = useI18n();
  const { status } = useSession();
  return useInfiniteQuery<UnlockSeriesPage>({
    queryKey: [...MONEY_KEY, 'unlocks', locale.code],
    queryFn: ({ pageParam, signal }) =>
      walletApi.wallet.listUnlockedSeries(
        { query: { locale: locale.code, limit: PAGE, cursor: pageParam as string | undefined } },
        { signal },
      ),
    initialPageParam: undefined,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    enabled: status === 'user',
    staleTime: 0,
  });
}

export function useUnlockedEpisodes(seriesId: string, enabled: boolean) {
  const { locale } = useI18n();
  return useInfiniteQuery<UnlockedEpisodePage>({
    queryKey: [...MONEY_KEY, 'unlocks', locale.code, seriesId],
    queryFn: ({ pageParam, signal }) =>
      walletApi.wallet.listUnlockedEpisodes(
        {
          params: { seriesId },
          query: { locale: locale.code, limit: 100, cursor: pageParam as string | undefined },
        },
        { signal },
      ),
    initialPageParam: undefined,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    enabled,
  });
}
