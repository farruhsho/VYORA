'use client';

import type {
  AccessResult,
  EpisodeAccessState,
  EpisodeListItem,
  FeedItem,
  FeedPage,
  UnlockResult,
} from '@platform/contracts';
import { newIdempotencyKey } from '@platform/contracts/dist/client';
import { useMutation, useQueryClient, type InfiniteData } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  LockedSheetActionsContext,
  type LockedSheetActions,
  type LockedSheetState,
} from '@/components/media/lockedSheetActions';
import { useToast } from '@/components/ui/Toast';
import { authPaths } from '@/features/auth/addresses';
import type { Episodes } from '@/features/series/useEpisodes';
import { MONEY_KEY, WALLET_KEY, walletApi } from '@/features/wallet/queries';
import { useI18n } from '@/i18n/provider';
import { track } from '@/lib/analytics/track';
import { ApiError, describeError, isTransient } from '@/lib/api/errors';
import { moneyPaths, unlockReturn } from './paths';

/** The answer of `playback.getEpisodeAccess` that the player of an episode keeps (features/watch/EpisodeStage). */
export const accessKey = (episodeId: string) => ['playback', 'access', episodeId] as const;

/** How long the open shackle and the new balance stay before the player takes the frame (QUALITY_BAR 1, `slow`). */
const OPEN_MS = 400;

interface Unlock {
  access: AccessResult;
  price: number;
  key: string;
  here: string;
}

/**
 * The ways in of every locked sheet below it (V11): coins at once, and the shop, the plans and the sign-up as a detour
 * that comes back to the episode. The server decides about every coin; this only shows what it answered.
 */
export function UnlockProvider({ children }: { children: ReactNode }) {
  const { t, path } = useI18n();
  const router = useRouter();
  const toast = useToast();
  const client = useQueryClient();
  const [states, setStates] = useState<Readonly<Record<string, LockedSheetState>>>({});
  const patch = useCallback(
    (episodeId: string, state: LockedSheetState) =>
      setStates((all) => ({ ...all, [episodeId]: { ...all[episodeId], ...state } })),
    [],
  );

  /**
   * One key per episode and price, kept until the server gave a final answer: a double click, a retry after a lost
   * connection and a reload of the sheet send the same key, so the server debits once (BR-354). A new price is a new
   * request and needs a new key.
   */
  const keys = useRef(new Map<string, string>());
  const keyFor = (episodeId: string, price: number) => {
    const name = `${episodeId}:${price}`;
    let key = keys.current.get(name);
    if (!key) keys.current.set(name, (key = newIdempotencyKey()));
    return key;
  };
  const running = useRef(new Set<string>());

  const refresh = useCallback(
    (access: AccessResult) =>
      Promise.all([
        client.invalidateQueries({ queryKey: accessKey(access.episodeId) }),
        client.invalidateQueries({ queryKey: MONEY_KEY }),
      ]),
    [client],
  );

  const opened = useCallback(
    (access: AccessResult, result: UnlockResult) => {
      const { episodeId, seriesId, number } = access;
      client.setQueryData(WALLET_KEY, result.wallet);
      client.setQueryData<AccessResult>(accessKey(episodeId), {
        ...access,
        spendableCoins: result.wallet.balance,
      });
      patch(episodeId, { pending: undefined, priceChanged: false, opened: true });
      const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
      setTimeout(
        () => {
          client.setQueryData<AccessResult>(accessKey(episodeId), {
            ...access,
            spendableCoins: result.wallet.balance,
            decision: { status: 'ALLOW', source: 'COIN_UNLOCK', until: null },
          });
          // The strip of the series opens the episode at once; the lists that know prices load again.
          client.setQueriesData<Episodes>(
            { queryKey: ['series', 'episodes', seriesId] },
            (list) =>
              list && {
                ...list,
                items: list.items.map((item): EpisodeListItem =>
                  item.id === episodeId ? { ...item, access: opens(item.access) } : item,
                ),
              },
          );
          // The feed is changed in place and never loaded again: a new answer is a new order, and the episode that
          // was just paid for would leave the screen (FeedScreen).
          client.setQueriesData<InfiniteData<FeedPage>>(
            { queryKey: ['feed'] },
            (feed) =>
              feed && {
                ...feed,
                pages: feed.pages.map((page) => ({
                  ...page,
                  items: page.items.map((item): FeedItem =>
                    item.episode.id === episodeId
                      ? {
                          ...item,
                          kind: item.kind === 'LOCKED' ? 'VIDEO' : item.kind,
                          access: opens(item.access),
                        }
                      : item,
                  ),
                })),
              },
          );
          patch(episodeId, { opened: false });
          void client.invalidateQueries({ queryKey: ['series', 'episodes', seriesId] });
          void client.invalidateQueries({ queryKey: MONEY_KEY, refetchType: 'none' });
        },
        calm ? 100 : OPEN_MS,
      );
      toast.show({
        variant: 'success',
        message: t(number === null ? 'access.unlockedFilmToast' : 'access.unlockedToast', {
          n: number ?? 0,
          coins: t('common.coins', { n: result.wallet.balance }),
        }),
      });
    },
    [client, patch, t, toast],
  );

  const unlock = useMutation({
    networkMode: 'always',
    meta: { handlesError: true },
    mutationFn: ({ access, price, key }: Unlock) =>
      walletApi.wallet.unlockEpisode({
        params: { episodeId: access.episodeId },
        body: { expectedPrice: price },
        idempotencyKey: key,
      }),
    onSuccess: (result, { access, price }) => {
      keys.current.delete(`${access.episodeId}:${price}`);
      opened(access, result);
    },
    onError: (error, { access, price, here }) => {
      const { episodeId, seriesId } = access;
      const code = error instanceof ApiError ? error.code : 'UNKNOWN';
      track('unlock_failed', { seriesId, episodeId, code });
      patch(episodeId, { pending: undefined });
      // A lost connection or a failure of the server says nothing about the debit: the next tap repeats the same key.
      if (!isTransient(error)) keys.current.delete(`${episodeId}:${price}`);
      if (error instanceof ApiError && error.is('PRICE_CHANGED')) {
        const current = error.details?.currentPrice;
        patch(episodeId, { priceChanged: true });
        if (current === undefined) {
          void refresh(access);
          return;
        }
        // The unlock read the price under the lock of the wallet. The access is read through a cache of the server
        // (up to 30 s), so asking it again could bring back the old price and a second refusal.
        client.setQueryData<AccessResult>(accessKey(episodeId), (before) =>
          withPrice(before ?? access, current),
        );
        return;
      }
      if (error instanceof ApiError && error.is('LEGAL_ACCEPTANCE_REQUIRED')) {
        router.push(path(authPaths.acceptLegal(unlockReturn(here))));
        return;
      }
      // Too few coins, a frozen wallet, an episode that closed: the sheet shows what the server says now.
      if (error instanceof ApiError && (error.is('INSUFFICIENT_COINS') || error.is('WALLET_FROZEN'))) {
        void refresh(access);
        return;
      }
      const { message, reference } = describeError(t, error);
      toast.show({ variant: 'error', message: reference ? `${message} ${reference}` : message });
      if (!isTransient(error)) void refresh(access);
    },
    // Here and not in `mutate`, whose callbacks run only for the latest call.
    onSettled: (_result, _error, { access }) => running.current.delete(access.episodeId),
  });

  const actions = useMemo<LockedSheetActions>(() => {
    const tap = (access: AccessResult, offer: 'COINS' | 'GET_COINS' | 'PREMIUM' | 'SIGN_UP') =>
      track('unlock_offer_tap', { seriesId: access.seriesId, episodeId: access.episodeId, offer });
    return {
      stateOf: (episodeId) => states[episodeId] ?? {},
      unlockCoins: (access, price, here) => {
        if (running.current.has(access.episodeId)) return;
        running.current.add(access.episodeId);
        tap(access, 'COINS');
        patch(access.episodeId, { pending: 'COINS', priceChanged: false });
        unlock.mutate({ access, price, here, key: keyFor(access.episodeId, price) });
      },
      getCoins: (access, shortfall, here) => {
        tap(access, 'GET_COINS');
        router.push(path(moneyPaths.coinStore({ shortfall, returnTo: unlockReturn(here) })));
      },
      getPremium: (access, here) => {
        tap(access, 'PREMIUM');
        router.push(path(moneyPaths.premium({ returnTo: unlockReturn(here) })));
      },
      signUp: (access, here) => {
        tap(access, 'SIGN_UP');
        router.push(path(authPaths.register(unlockReturn(here), 'unlock')));
      },
      signIn: (_access, here) => router.push(path(authPaths.login(unlockReturn(here), 'unlock'))),
    };
    // `keyFor` reads a ref, and `unlock.mutate` is stable.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [states, patch, path, router, unlock.mutate]);

  return <LockedSheetActionsContext value={actions}>{children}</LockedSheetActionsContext>;
}

/** What a list says about an episode once its coins were taken: an unlock by coins is permanent (BR-250). */
const opens = (access: EpisodeAccessState): EpisodeAccessState => ({
  ...access,
  label: 'UNLOCKED',
  canWatch: true,
});

/** The answer with the price that the server now asks. Nothing else changes before the access loads again. */
function withPrice(access: AccessResult, price: number): AccessResult {
  const { decision } = access;
  if (decision.status !== 'LOCKED' && decision.status !== 'LOCKED_PREMIUM') return access;
  return {
    ...access,
    decision: {
      ...decision,
      offers: decision.offers.map((offer) => (offer.type === 'COINS' ? { ...offer, price } : offer)),
    },
  };
}
