'use client';

import type {
  AccessDecision,
  AccessResult,
  AdSession,
  AdSessionCreated,
  EpisodeAccessState,
  EpisodeListItem,
  FeedItem,
  FeedPage,
  UnlockResult,
} from '@platform/contracts';
import { newId as newIdempotencyKey } from '@/lib/utils/id';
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
import { TestAdModal, type TestAdPhase } from './TestAdModal';

/** The network of the TEST ad of a development stand. The web has no SDK of a real network yet. */
const TEST_NETWORK = 'TEST_WEB';
/** After the ad: the proof of the server is asked for every second, for at most this long (BR-506 says 2 s for 30 s). */
const PROOF_POLL_MS = 1000;
const PROOF_WAIT_MS = 30_000;

interface RunningAd {
  access: AccessResult;
  session: AdSessionCreated;
  here: string;
  phase: TestAdPhase;
  failure?: string;
}

/** The answer of `playback.getEpisodeAccess` that the player of an episode keeps (features/watch/EpisodeStage). */
const ACCESS_KEY = ['playback', 'access'] as const;
export const accessKey = (episodeId: string) => [...ACCESS_KEY, episodeId] as const;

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

  /** The episode is open: the shackle lifts, then the player takes the frame and every list shows it open. */
  const reveal = useCallback(
    (access: AccessResult, decision: AccessDecision, balance: number | null) => {
      const { episodeId, seriesId } = access;
      const spendableCoins = balance ?? access.spendableCoins;
      client.setQueryData<AccessResult>(accessKey(episodeId), { ...access, spendableCoins });
      patch(episodeId, { pending: undefined, priceChanged: false, opened: true });
      // The sheet of the next episode is loaded ahead: its ads left today and its balance are from before this unlock.
      void client.invalidateQueries({
        queryKey: ACCESS_KEY,
        predicate: ({ queryKey }) => queryKey[ACCESS_KEY.length] !== episodeId,
      });
      const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
      setTimeout(
        () => {
          client.setQueryData<AccessResult>(accessKey(episodeId), { ...access, spendableCoins, decision });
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
    },
    [client, patch],
  );

  const opened = useCallback(
    (access: AccessResult, result: UnlockResult) => {
      const { number } = access;
      client.setQueryData(WALLET_KEY, result.wallet);
      reveal(access, { status: 'ALLOW', source: 'COIN_UNLOCK', until: null }, result.wallet.balance);
      toast.show({
        variant: 'success',
        message: t(number === null ? 'access.unlockedFilmToast' : 'access.unlockedToast', {
          n: number ?? 0,
          coins: t('common.coins', { n: result.wallet.balance }),
        }),
      });
    },
    [client, reveal, t, toast],
  );

  // ---- one rewarded ad (BR-214): the ad, the proof of the server, then the episode ----------------------------------

  const [ad, setAd] = useState<RunningAd | null>(null);
  const adRun = useRef(0);

  /** The attempt ended without an unlock: the sheet shows what the server says now. */
  const endAd = useCallback(
    (access: AccessResult) => {
      running.current.delete(access.episodeId);
      patch(access.episodeId, { pending: undefined });
      void refresh(access);
    },
    [patch, refresh],
  );

  const adFailed = useCallback(
    (access: AccessResult, error: unknown, here: string) => {
      track('unlock_failed', {
        seriesId: access.seriesId,
        episodeId: access.episodeId,
        code: error instanceof ApiError ? error.code : 'UNKNOWN',
      });
      endAd(access);
      if (error instanceof ApiError && error.is('LEGAL_ACCEPTANCE_REQUIRED')) {
        router.push(path(authPaths.acceptLegal(unlockReturn(here))));
        return;
      }
      const { message, reference } = describeError(t, error);
      toast.show({ variant: 'error', message: reference ? `${message} ${reference}` : message });
    },
    [endAd, path, router, t, toast],
  );

  const startAd = useCallback(
    async (access: AccessResult, here: string) => {
      const { episodeId } = access;
      if (running.current.has(episodeId)) return;
      running.current.add(episodeId);
      track('unlock_offer_tap', { seriesId: access.seriesId, episodeId, offer: 'REWARDED_AD' });
      patch(episodeId, { pending: 'REWARDED_AD', priceChanged: false });
      let session: AdSessionCreated;
      try {
        // A new tap is a new attempt: the server replaces the one that only started (BR-214).
        session = await walletApi.wallet.createAdSession({
          body: { purpose: 'CONTENT_UNLOCK', episodeId },
          idempotencyKey: newIdempotencyKey(),
        });
      } catch (error) {
        adFailed(access, error, here);
        return;
      }
      if (session.placement.network !== TEST_NETWORK) {
        // No ad SDK of a real network runs in the browser yet: nothing can be shown, and the attempt is freed.
        await report(session.id, 'NO_FILL').catch(() => undefined);
        endAd(access);
        toast.show({ variant: 'error', message: t('access.adUnavailable') });
        return;
      }
      try {
        await report(session.id, 'SHOWN');
      } catch (error) {
        adFailed(access, error, here);
        return;
      }
      adRun.current += 1;
      setAd({ access, session, here, phase: 'PLAYING' });
    },
    [adFailed, endAd, patch, t, toast],
  );

  /** The ad played to its end: EARNED, then the proof of the server, asked for until it comes. */
  const adEnded = useCallback(async () => {
    if (!ad || ad.phase !== 'PLAYING') return;
    const run = adRun.current;
    const { access, session } = ad;
    setAd({ ...ad, phase: 'CHECKING' });
    const fail = (failure?: string) => {
      if (adRun.current === run) setAd((now) => now && { ...now, phase: 'FAILED', ...(failure ? { failure } : {}) });
    };
    try {
      let answer: AdSession = await report(session.id, 'EARNED');
      const until = Date.now() + PROOF_WAIT_MS;
      while (!isFinal(answer) && Date.now() < until && adRun.current === run) {
        await new Promise((resolve) => setTimeout(resolve, PROOF_POLL_MS));
        answer = await walletApi.wallet.getAdSession({ params: { adSessionId: session.id } });
      }
      if (adRun.current !== run) return;
      const unlock = answer.unlock;
      if (unlock?.status !== 'UNLOCKED') {
        const code = unlock?.failureCode;
        fail(
          code === 'ALREADY_ENTITLED'
            ? t('errors.ALREADY_ENTITLED')
            : code === 'LIMIT_REACHED'
              ? t('access.adLimitReached')
              : t('access.testAdFailed'),
        );
        return;
      }
      adRun.current += 1;
      setAd(null);
      running.current.delete(access.episodeId);
      reveal(access, { status: 'ALLOW', source: 'AD_UNLOCK', until: unlock.accessUntil }, null);
      toast.show({
        variant: 'success',
        message: t(access.number === null ? 'access.adUnlockedFilmToast' : 'access.adUnlockedToast', {
          n: access.number ?? 0,
          left: unlock.quota?.remainingToday ?? 0,
          limit: unlock.quota?.dailyLimit ?? 0,
        }),
      });
    } catch (error) {
      const { message } = describeError(t, error);
      fail(message);
    }
  }, [ad, reveal, t, toast]);

  /** Closed before the end: DISMISSED, nothing opens. Closed after a failure: the sheet is shown again. */
  const closeAd = useCallback(() => {
    if (!ad) return;
    adRun.current += 1;
    setAd(null);
    if (ad.phase === 'PLAYING') void report(ad.session.id, 'DISMISSED').catch(() => undefined);
    endAd(ad.access);
  }, [ad, endAd]);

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
      watchAd: (access, here) => void startAd(access, here),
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
  }, [states, patch, path, router, unlock.mutate, startAd]);

  return (
    <LockedSheetActionsContext value={actions}>
      {children}
      {ad && (
        <TestAdModal
          open
          phase={ad.phase}
          target={
            ad.access.number === null ? t('access.testAdTargetFilm') : t('access.episode', { n: ad.access.number })
          }
          {...(ad.failure ? { failure: ad.failure } : {})}
          onEnded={() => void adEnded()}
          onClose={closeAd}
        />
      )}
    </LockedSheetActionsContext>
  );
}

const report = (adSessionId: string, event: 'SHOWN' | 'EARNED' | 'DISMISSED' | 'NO_FILL') =>
  walletApi.wallet.reportAdSession({ params: { adSessionId }, body: { event } });

/** The attempt has its answer: open, or refused for good. */
const isFinal = ({ unlock }: AdSession): boolean =>
  unlock !== null && !['PENDING', 'AD_REQUESTED', 'AD_SHOWN', 'VERIFICATION_PENDING', 'VERIFIED'].includes(unlock.status);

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
