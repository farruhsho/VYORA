import type { AccessResult, AdSession, AdSessionCreated, AdUnlock, Wallet } from '@platform/contracts';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { episodeId, episodePage, id, listItem, TITLES } from '../../../e2e/stub-catalog.mts';
import { apiError, json, stubApi, type Call } from '../../../test/network';
import { person, renderAs } from '@/features/account/testing';
import { WatchScreen } from '@/features/watch/WatchScreen';
import { TEST_AD_SECONDS } from './TestAdModal';
import { UnlockProvider } from './UnlockProvider';

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock('next/navigation', () => ({
  usePathname: () => window.location.pathname,
  useSearchParams: () => new URLSearchParams(window.location.search),
  useRouter: () => ({ ...router, refresh: vi.fn(), back: vi.fn(), prefetch: vi.fn() }),
}));

const SERIES = TITLES[0]!;
const EPISODE = episodeId(SERIES, 11);
const NEXT = episodeId(SERIES, 12);
const SESSION = id(900);
const RESETS = '2026-12-21T00:00:00.000Z';

const wallet: Wallet = { status: 'ACTIVE', balance: 0, purchased: 0, bonus: 0, test: 0, debt: 0, nextExpiry: null };
const quota = (used: number) => ({
  dailyLimit: 15,
  usedToday: used,
  remainingToday: 15 - used,
  resetsAt: RESETS,
  remainingThisWeek: null,
});

const locked = (): AccessResult => ({
  episodeId: EPISODE,
  seriesId: id(100),
  number: 11,
  decision: {
    status: 'LOCKED',
    requiresAccount: false,
    offers: [
      {
        type: 'REWARDED_AD',
        scope: 'EPISODE',
        duration: { mode: 'PERIOD', hours: 72 },
        quota: quota(0),
        blockedBy: null,
        consentRequired: false,
        retryAt: null,
      },
    ],
  },
  spendableCoins: 0,
  isWalletFrozen: false,
});

const session = (status: AdUnlock['status']): AdSession => ({
  id: SESSION,
  purpose: 'CONTENT_UNLOCK',
  status: status === 'UNLOCKED' ? 'CREDITED' : 'OPEN',
  rewardCoins: 0,
  unlock: {
    id: id(901),
    status,
    scope: 'EPISODE',
    series: null,
    episodeId: EPISODE,
    failureCode: null,
    quota: quota(status === 'UNLOCKED' ? 1 : 0),
    unlockedAt: status === 'UNLOCKED' ? '2026-12-20T10:00:00.000Z' : null,
    accessUntil: status === 'UNLOCKED' ? '2026-12-23T10:00:00.000Z' : null,
  },
  expiresAt: '2026-12-20T10:30:00.000Z',
  creditedAt: null,
  wallet: null,
});

const created = (network: 'TEST_WEB' | 'YANDEX_WEB'): AdSessionCreated => ({
  ...session('AD_REQUESTED'),
  placement: { key: 'episode_unlock', format: 'REWARDED', network, adUnitId: 'dastovia-test/rewarded-web', isTestUnit: true },
  ssv: { userId: id(1), customData: SESSION },
});

/** The server of the test: the access of episode 11 stays locked until the ad was proven. */
function server(network: 'TEST_WEB' | 'YANDEX_WEB' = 'TEST_WEB') {
  const state = { unlocked: false };
  const calls = stubApi(({ route, body }) => {
    if (route.startsWith('POST') && route.endsWith('/ads/rewarded/sessions')) return json(created(network), 201);
    if (route.includes(`/ads/rewarded/sessions/${SESSION}/report`)) {
      const event = (body as { event: string }).event;
      if (event === 'EARNED') state.unlocked = true;
      return json(session(event === 'EARNED' ? 'UNLOCKED' : event === 'SHOWN' ? 'AD_SHOWN' : 'FAILED'));
    }
    if (route.includes(`/episodes/${EPISODE}/access`)) {
      return json(
        state.unlocked
          ? { ...locked(), decision: { status: 'ALLOW', source: 'AD_UNLOCK', until: '2026-12-23T10:00:00.000Z' } }
          : locked(),
      );
    }
    if (route.includes('/access')) {
      // The next closed episode. Its count of today is the same count: one ad less after the unlock.
      const [offer] = (locked().decision as { offers: object[] }).offers;
      return json({
        ...locked(),
        episodeId: NEXT,
        number: 12,
        decision: {
          status: 'LOCKED',
          requiresAccount: false,
          offers: [{ ...offer, quota: quota(state.unlocked ? 1 : 0) }],
        },
      });
    }
    if (route.includes('/wallet')) return json(wallet);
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
  return calls;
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
const slide = () => within(document.querySelector<HTMLElement>('li[data-index]:not([inert])')!);
const reports = (calls: Call[]) =>
  calls.filter(({ route }) => route.includes('/report')).map(({ body }) => (body as { event: string }).event);

beforeEach(() => {
  router.push.mockReset();
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'], shouldAdvanceTime: true });
});
afterEach(() => {
  vi.useRealTimers();
  window.history.replaceState(null, '', '/en');
});

describe('unlocking an episode with the TEST ad of a development stand', () => {
  it('shows the labelled test ad to its end, then the episode opens', async () => {
    const calls = server();
    open();
    const button = await slide().findByTestId('app-unlock-rewarded_ad');
    expect(button).toHaveTextContent('Watch an ad to unlock the episode');
    expect(button).toHaveTextContent('15 of 15 ad unlocks left today');
    fireEvent.click(button);

    const ad = await screen.findByTestId('app-test-ad');
    expect(ad).toHaveTextContent('Test ad');
    expect(ad).toHaveTextContent('no real ad is shown');
    expect(reports(calls)).toEqual(['SHOWN']);
    expect(screen.getByTestId('app-test-ad-countdown')).toHaveTextContent(`in ${TEST_AD_SECONDS} seconds`);

    await act(async () => {
      await vi.advanceTimersByTimeAsync((TEST_AD_SECONDS + 1) * 1000);
    });
    await waitFor(() => expect(screen.queryByTestId('app-test-ad')).toBeNull());
    expect(reports(calls)).toEqual(['SHOWN', 'EARNED']);
    expect(await screen.findByTestId('app-toast')).toHaveTextContent('Left today: 14 of 15');
    await waitFor(() => expect(slide().queryByTestId('app-locked-sheet')).toBeNull());
  });

  it('counts the ad on the next closed episode too, which was asked for before the ad', async () => {
    server();
    open();
    const next = () => document.querySelector<HTMLElement>('li[data-index="11"]');
    await waitFor(() => expect(next()).toHaveTextContent('15 of 15 ad unlocks left today'));
    fireEvent.click(await slide().findByTestId('app-unlock-rewarded_ad'));
    await screen.findByTestId('app-test-ad');
    await act(async () => {
      await vi.advanceTimersByTimeAsync((TEST_AD_SECONDS + 1) * 1000);
    });
    await waitFor(() => expect(next()).toHaveTextContent('14 of 15 ad unlocks left today'));
  });

  it('starts the ad on plain http too, where the browser has no crypto.randomUUID (a phone in the local network)', async () => {
    vi.stubGlobal('crypto', { getRandomValues: crypto.getRandomValues.bind(crypto) });
    try {
      const calls = server();
      open();
      fireEvent.click(await slide().findByTestId('app-unlock-rewarded_ad'));
      expect(await screen.findByTestId('app-test-ad')).toBeInTheDocument();
      const start = calls.find(({ route }) => route.startsWith('POST') && route.endsWith('/ads/rewarded/sessions'));
      expect(start?.headers.get('Idempotency-Key')).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('opens nothing when the ad is closed before its end', async () => {
    const calls = server();
    open();
    fireEvent.click(await slide().findByTestId('app-unlock-rewarded_ad'));
    await screen.findByTestId('app-test-ad');
    fireEvent.click(screen.getByTestId('app-test-ad-close'));
    await waitFor(() => expect(reports(calls)).toEqual(['SHOWN', 'DISMISSED']));
    expect(screen.queryByTestId('app-test-ad')).toBeNull();
    expect(slide().getByTestId('app-locked-sheet')).toBeInTheDocument();
  });

  it('shows no ad for a network that has no player in the browser yet', async () => {
    const calls = server('YANDEX_WEB');
    open();
    fireEvent.click(await slide().findByTestId('app-unlock-rewarded_ad'));
    await waitFor(() => expect(reports(calls)).toEqual(['NO_FILL']));
    expect(screen.queryByTestId('app-test-ad')).toBeNull();
    expect(await screen.findByTestId('app-toast')).toHaveTextContent('No ad is available right now');
  });
});
