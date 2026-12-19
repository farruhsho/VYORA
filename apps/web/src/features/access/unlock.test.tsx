import type {
  AccessResult,
  FeedItem,
  FeedPage,
  PlaybackGrant,
  UnlockResult,
  Wallet,
} from '@platform/contracts';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  accessState,
  card,
  episodeId,
  episodePage,
  id,
  listItem,
  ref,
  TITLES,
} from '../../../e2e/stub-catalog.mts';
import { apiError, json, stubApi, type Call } from '../../../test/network';
import { person, renderAs } from '@/features/account/testing';
import { FeedScreen } from '@/features/feed/FeedScreen';
import { WatchScreen } from '@/features/watch/WatchScreen';
import { UnlockProvider } from './UnlockProvider';

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock('next/navigation', () => ({
  usePathname: () => window.location.pathname,
  useSearchParams: () => new URLSearchParams(window.location.search),
  useRouter: () => ({ ...router, refresh: vi.fn(), back: vi.fn(), prefetch: vi.fn() }),
}));

const SERIES = TITLES[0]!;
const EPISODE = episodeId(SERIES, 11);

const wallet = (balance: number): Wallet => ({
  status: 'ACTIVE',
  balance,
  purchased: 0,
  bonus: 0,
  test: balance,
  debt: 0,
  nextExpiry: null,
});
const access = (price: number, balance: number): AccessResult => ({
  episodeId: EPISODE,
  seriesId: id(100),
  number: 11,
  decision: {
    status: 'LOCKED',
    requiresAccount: false,
    offers: [{ type: 'COINS', price, approximateMoney: null }],
  },
  spendableCoins: balance,
  isWalletFrozen: false,
});
const unlocked = (status: UnlockResult['status'], debited: number, balance: number): UnlockResult => ({
  status,
  debited,
  wallet: wallet(balance),
  playback: null,
});

const feedItem = (number: number): FeedItem => ({
  kind: number <= SERIES.free ? 'VIDEO' : 'LOCKED',
  series: card(SERIES, 'en-US'),
  episode: { ...ref(SERIES, number), isTrailer: false },
  caption: null,
  access: accessState(SERIES, number),
  resumePositionMs: null,
  nextEpisodeNumber: number + 1,
  likeCount: 0,
  isLiked: false,
  freeEpisodeCount: SERIES.free,
  isFavorite: false,
  isFollowing: false,
});

/** The server of the test: `price` and `balance` may change between calls, as they would on a real one. */
function server(
  state: { price: number; balance: number },
  unlock: (call: Call) => Response | undefined,
  other: (call: Call) => Response | undefined = () => undefined,
) {
  return stubApi((call) => {
    const { route } = call;
    const answer = other(call);
    if (answer) return answer;
    if (route.includes('/unlock')) return unlock(call);
    if (route.includes(`/episodes/${EPISODE}/access`)) return json(access(state.price, state.balance));
    if (route.includes('/access')) {
      return json({
        ...access(0, state.balance),
        decision: { status: 'LOCKED', requiresAccount: false, offers: [] },
      });
    }
    if (route.includes('/wallet')) return json(wallet(state.balance));
    if (route.includes('/episodes?') || route.endsWith('/episodes')) {
      return json({
        items: Array.from({ length: 12 }, (_, n) => listItem(SERIES, n + 1, 'en-US', undefined)),
        nextCursor: null,
        totalCount: 12,
        freeEpisodeCount: 10,
      });
    }
    return apiError('NOT_FOUND', 404);
  });
}

const open = () => {
  window.history.replaceState(null, '', `/en/series/${SERIES.slug}/ep/11`);
  return renderAs(
    person(),
    <UnlockProvider>
      <WatchScreen page={episodePage(SERIES, 11, 'en-US')} />
    </UnlockProvider>,
  );
};
/** The episode on screen; its neighbours are drawn too, inert. */
const slide = () => within(document.querySelector<HTMLElement>('li[data-index]:not([inert])')!);
const unlocks = (calls: Call[]) =>
  calls.filter(({ route }) => route.startsWith('POST') && route.includes('/unlock'));
const tokens = (calls: Call[]) => calls.filter(({ route }) => route.includes('/playback-token'));
const feeds = (calls: Pick<Call, 'route'>[]) => calls.filter(({ route }) => /^GET \S+\/feed\?/.test(route));
const keyOf = (call: Call) => call.headers.get('Idempotency-Key');

beforeEach(() => {
  router.push.mockReset();
  router.replace.mockReset();
});
afterEach(() => window.history.replaceState(null, '', '/en'));

describe('unlocking an episode with coins', () => {
  it('debits once on a double click, opens the lock and plays', async () => {
    const state = { price: 60, balance: 100 };
    const calls = server(state, () => {
      state.balance = 40;
      return json(unlocked('UNLOCKED', 60, 40));
    });
    open();
    const button = await slide().findByTestId('app-unlock-coins');
    expect(button).toHaveTextContent('Unlock for 60 coins');
    expect(slide().getByTestId('app-locked-sheet')).toHaveTextContent('You have 100 coins');
    fireEvent.click(button);
    fireEvent.click(button);
    await slide().findByTestId('app-locked-opening');
    await waitFor(() => expect(slide().queryByTestId('app-locked-sheet')).toBeNull());
    await waitFor(() => expect(tokens(calls).length).toBeGreaterThan(0));
    expect(unlocks(calls)).toHaveLength(1);
    expect(unlocks(calls)[0]!.body).toEqual({ expectedPrice: 60 });
    expect(await screen.findByTestId('app-toast')).toHaveTextContent(
      'Episode 11 is yours. Balance: 40 coins',
    );
  });

  it('plays without a second debit when another tab unlocked it first', async () => {
    const state = { price: 60, balance: 40 + 60 };
    const calls = server(state, () => json(unlocked('ALREADY_ENTITLED', 0, 40)));
    open();
    fireEvent.click(await slide().findByTestId('app-unlock-coins'));
    await waitFor(() => expect(slide().queryByTestId('app-locked-sheet')).toBeNull());
    await waitFor(() => expect(tokens(calls).length).toBeGreaterThan(0));
    expect(unlocks(calls)).toHaveLength(1);
  });

  it('repeats the same key after a lost connection, so the server debits once', async () => {
    const state = { price: 60, balance: 100 };
    let answered = 0;
    const calls = server(state, () => (answered++ === 0 ? undefined : json(unlocked('UNLOCKED', 60, 40))));
    open();
    const button = await slide().findByTestId('app-unlock-coins');
    fireEvent.click(button);
    await waitFor(() => expect(unlocks(calls)).toHaveLength(1));
    await waitFor(() => expect(slide().getByTestId('app-unlock-coins')).toBeEnabled());
    fireEvent.click(slide().getByTestId('app-unlock-coins'));
    await waitFor(() => expect(unlocks(calls)).toHaveLength(2));
    expect(keyOf(unlocks(calls)[1]!)).toBe(keyOf(unlocks(calls)[0]!));
    await waitFor(() => expect(slide().queryByTestId('app-locked-sheet')).toBeNull());
  });

  it('shows the new price when it changed and takes nothing', async () => {
    const state = { price: 60, balance: 100 };
    const calls = server(state, ({ body }) => {
      if ((body as { expectedPrice: number }).expectedPrice !== state.price) {
        return apiError('PRICE_CHANGED', 409, { details: { currentPrice: state.price } });
      }
      return json(unlocked('UNLOCKED', state.price, state.balance - state.price));
    });
    open();
    const button = await slide().findByTestId('app-unlock-coins');
    state.price = 80;
    fireEvent.click(button);
    const sheet = slide().getByTestId('app-locked-sheet');
    await waitFor(() =>
      expect(sheet).toHaveTextContent('The price changed to 80 coins. Nothing was charged.'),
    );
    expect(within(sheet).getByTestId('app-unlock-coins')).toHaveTextContent('Unlock for 80 coins');
    expect(sheet).toHaveTextContent('You have 100 coins');
    expect(slide().getByTestId('app-locked-sheet')).toBeVisible();

    fireEvent.click(within(sheet).getByTestId('app-unlock-coins'));
    await waitFor(() => expect(unlocks(calls)).toHaveLength(2));
    expect(unlocks(calls)[1]!.body).toEqual({ expectedPrice: 80 });
    expect(keyOf(unlocks(calls)[1]!)).not.toBe(keyOf(unlocks(calls)[0]!));
  });

  it('keeps the price of the refusal while the access still answers from an older cache', async () => {
    // As on the real API: the unlock reads the price under the lock, the access through a cache of up to 30 s.
    const state = { price: 60, balance: 100 };
    const current = 80;
    const calls = server(state, ({ body }) =>
      (body as { expectedPrice: number }).expectedPrice === current
        ? json(unlocked('UNLOCKED', current, state.balance - current))
        : apiError('PRICE_CHANGED', 409, { details: { currentPrice: current } }),
    );
    open();
    fireEvent.click(await slide().findByTestId('app-unlock-coins'));
    const sheet = slide().getByTestId('app-locked-sheet');
    await waitFor(() =>
      expect(sheet).toHaveTextContent('The price changed to 80 coins. Nothing was charged.'),
    );
    expect(within(sheet).getByTestId('app-unlock-coins')).toHaveTextContent('Unlock for 80 coins');
    expect(calls.filter(({ route }) => route.includes(`/episodes/${EPISODE}/access`))).toHaveLength(1);

    fireEvent.click(within(sheet).getByTestId('app-unlock-coins'));
    await waitFor(() => expect(slide().queryByTestId('app-locked-sheet')).toBeNull());
    expect(unlocks(calls).map((call) => call.body)).toEqual([{ expectedPrice: 60 }, { expectedPrice: 80 }]);
  });

  it('names the shortfall and leads to the shop, which brings the person back to the episode', async () => {
    const calls = server({ price: 60, balance: 40 }, () => undefined);
    open();
    const button = await slide().findByTestId('app-unlock-get_coins');
    expect(button).toHaveTextContent('Get coins');
    expect(button).toHaveTextContent('You need 20 coins more');
    fireEvent.click(button);
    const back = encodeURIComponent(`/en/series/${SERIES.slug}/ep/11?sheet=unlock`);
    expect(router.push).toHaveBeenCalledWith(`/en/wallet/coins?shortfall=20&return=${back}`);
    expect(unlocks(calls)).toEqual([]);
  });

  it('drops the refusal of the token once the unlock opened the episode, and plays (CR5)', async () => {
    // The list still says the episode can be watched (an older answer), so the stage asks for a token first and is
    // refused; only then does it ask why, and the sheet sells the episode.
    const state = { price: 60, balance: 100, open: false };
    const grant: PlaybackGrant = {
      playbackSessionId: id(950),
      episodeId: EPISODE,
      seriesId: id(100),
      accessSource: 'COIN_UNLOCK',
      manifestUrl: 'https://media.test/m.m3u8',
      token: 't-1',
      expiresAt: new Date(Date.now() + 600_000).toISOString(),
      maxHeight: 720,
      qualities: [],
      audioTracks: [],
      subtitleTracks: [],
      selectedAudioTrackId: null,
      selectedSubtitleTrackId: null,
      missingAudioLanguage: null,
      startPositionMs: 0,
      durationMs: 90_000,
      creditsStartMs: null,
      poster: null,
      thumbnailsUrl: null,
    };
    const calls = server(
      state,
      () => {
        state.open = true;
        state.balance = 40;
        return json(unlocked('UNLOCKED', 60, 40));
      },
      ({ route }) => {
        if (route.includes('/playback-token')) {
          return state.open ? json(grant) : apiError('ENTITLEMENT_REQUIRED', 403);
        }
        if (state.open && route.includes(`/episodes/${EPISODE}/access`)) {
          return json({
            ...access(60, 40),
            decision: { status: 'ALLOW', source: 'COIN_UNLOCK', until: null },
          } satisfies AccessResult);
        }
        if (route.includes('/episodes?') || route.endsWith('/episodes')) {
          return json({
            items: Array.from({ length: 12 }, (_, n) => {
              const item = listItem(SERIES, n + 1, 'en-US', undefined);
              return n === 10 ? { ...item, access: { ...item.access, canWatch: true } } : item;
            }),
            nextCursor: null,
            totalCount: 12,
            freeEpisodeCount: 10,
          });
        }
        return undefined;
      },
    );
    window.history.replaceState(null, '', `/en/series/${SERIES.slug}/ep/11`);
    renderAs(
      person(),
      <UnlockProvider>
        <WatchScreen page={{ ...episodePage(SERIES, 11, 'en-US'), isFree: true }} />
      </UnlockProvider>,
    );
    const button = await slide().findByTestId('app-unlock-coins');
    expect(tokens(calls).length).toBeGreaterThan(0);
    fireEvent.click(button);
    await waitFor(() => expect(slide().queryByTestId('app-locked-sheet')).toBeNull());
    // The stage asks for the token again by itself and shows no refusal of the old one.
    await waitFor(() => expect(tokens(calls).length).toBeGreaterThanOrEqual(2));
    await waitFor(() => expect(slide().queryByText('This episode is locked.')).toBeNull());
    // The grant reached the player: jsdom cannot play HLS, so the player itself says so.
    expect(slide().getByText(/can't play our video format/)).toBeVisible();
    expect(unlocks(calls)).toHaveLength(1);
  });

  it(
    'shows the lock again when a later grant is refused after the unlock (CR5)',
    { timeout: 20_000 },
    async () => {
      // The refusal is cleared once the grant came: a refusal of the renewal of that grant is a new one, so the stage
      // asks why again and shows the lock, instead of keeping the ALLOW of the unlock and a player without a grant.
      const state = { price: 60, balance: 100, open: false };
      const grant: PlaybackGrant = {
        playbackSessionId: id(951),
        episodeId: EPISODE,
        seriesId: id(100),
        accessSource: 'COIN_UNLOCK',
        manifestUrl: 'https://media.test/m.m3u8',
        token: 't-1',
        // Renewed after the shortest wait of usePlayback (5 seconds).
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
        maxHeight: 720,
        qualities: [],
        audioTracks: [],
        subtitleTracks: [],
        selectedAudioTrackId: null,
        selectedSubtitleTrackId: null,
        missingAudioLanguage: null,
        startPositionMs: 0,
        durationMs: 90_000,
        creditsStartMs: null,
        poster: null,
        thumbnailsUrl: null,
      };
      const calls = server(
        state,
        () => {
          state.open = true;
          state.balance = 40;
          return json(unlocked('UNLOCKED', 60, 40));
        },
        ({ route }) => {
          if (route.includes('/playback-token')) {
            return state.open ? json(grant) : apiError('ENTITLEMENT_REQUIRED', 403);
          }
          if (state.open && route.includes(`/episodes/${EPISODE}/access`)) {
            return json({
              ...access(60, 40),
              decision: { status: 'ALLOW', source: 'COIN_UNLOCK', until: null },
            } satisfies AccessResult);
          }
          if (route.includes('/episodes?') || route.endsWith('/episodes')) {
            return json({
              items: Array.from({ length: 12 }, (_, n) => {
                const item = listItem(SERIES, n + 1, 'en-US', undefined);
                return n === 10 ? { ...item, access: { ...item.access, canWatch: true } } : item;
              }),
              nextCursor: null,
              totalCount: 12,
              freeEpisodeCount: 10,
            });
          }
          return undefined;
        },
      );
      window.history.replaceState(null, '', `/en/series/${SERIES.slug}/ep/11`);
      renderAs(
        person(),
        <UnlockProvider>
          <WatchScreen page={{ ...episodePage(SERIES, 11, 'en-US'), isFree: true }} />
        </UnlockProvider>,
      );
      fireEvent.click(await slide().findByTestId('app-unlock-coins'));
      await waitFor(() => expect(slide().getByText(/can't play our video format/)).toBeVisible());
      expect(slide().queryByTestId('app-locked-sheet')).toBeNull();
      const granted = tokens(calls).length;

      // The unlock ends on the server (a refund, an expiry): the renewal of the grant is refused.
      state.open = false;
      await waitFor(() => expect(tokens(calls).length).toBeGreaterThan(granted), { timeout: 8000 });
      const sheet = await slide().findByTestId('app-locked-sheet', {}, { timeout: 5000 });
      expect(sheet).toBeVisible();
      expect(sheet).toHaveTextContent('Episode 11 is locked');
      expect(sheet).toHaveTextContent('Price: 60 coins.');
    },
  );

  it('keeps the order of the feed and plays the episode that was unlocked there', async () => {
    const state = { price: 60, balance: 100 };
    // Every answer of the feed is a new feed session, and with it a new order (feed.service.ts).
    let sessions = 0;
    const calls = server(
      state,
      () => {
        state.balance = 40;
        return json(unlocked('UNLOCKED', 60, 40));
      },
      ({ route }) => {
        if (feeds([{ route }]).length === 0) return undefined;
        sessions += 1;
        return json({
          items: (sessions === 1 ? [11, 2] : [2, 11]).map(feedItem),
          nextCursor: null,
          mode: 'FOR_YOU',
          feedSessionId: id(800 + sessions),
          weightsVersion: 1,
          isPersonalized: false,
        } satisfies FeedPage);
      },
    );
    window.history.replaceState(null, '', '/en/feed');
    renderAs(
      person(),
      <UnlockProvider>
        <FeedScreen />
      </UnlockProvider>,
    );
    // The strip is drawn once the feed has answered.
    fireEvent.click(await waitFor(() => slide().getByTestId('app-unlock-coins')));
    await waitFor(() => expect(slide().queryByTestId('app-locked-sheet')).toBeNull());
    await waitFor(() => expect(tokens(calls).some(({ route }) => route.includes(EPISODE))).toBe(true));
    expect(slide().getByTestId('app-player')).toHaveAccessibleName(/Episode 11$/);
    expect(feeds(calls)).toHaveLength(1);
    expect(unlocks(calls)).toHaveLength(1);
  });

  it('loads the balance again when the server says it is too low', async () => {
    const state = { price: 60, balance: 100 };
    server(state, () => {
      state.balance = 30;
      return apiError('INSUFFICIENT_COINS', 409, { details: { shortfall: 30 } });
    });
    open();
    fireEvent.click(await slide().findByTestId('app-unlock-coins'));
    const more = await slide().findByTestId('app-unlock-get_coins');
    expect(more).toHaveTextContent('You need 30 coins more');
  });
});
