import type { AccessOffer, AccessResult } from '@platform/contracts';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { renderApp } from '../../../test/render';
import { CoinBalance } from './CoinBalance';
import { EpisodeTile, type EpisodeTileProps } from './EpisodeTile';
import { LockedEpisodeSheet, type LockedEpisodeSheetProps } from './LockedEpisodeSheet';

type Ad = Extract<AccessOffer, { type: 'REWARDED_AD' }>;
const COINS: AccessOffer = { type: 'COINS', price: 30, approximateMoney: null };
const PREMIUM: AccessOffer = { type: 'PREMIUM', fromTier: 'STANDARD' };
const ad = (overrides: Partial<Ad> = {}): Ad => ({
  type: 'REWARDED_AD',
  scope: 'EPISODE',
  duration: { mode: 'PERIOD', hours: 48 },
  quota: {
    dailyLimit: 15,
    usedToday: 1,
    remainingToday: 14,
    resetsAt: '2026-12-18T00:00:00.000Z',
    remainingThisWeek: null,
  },
  blockedBy: null,
  retryAt: null,
  ...overrides,
});

const locked = (offers: AccessOffer[], overrides: Partial<AccessResult> = {}, requiresAccount = false) =>
  ({
    episodeId: 'e',
    seriesId: 's',
    number: 9,
    isWalletFrozen: false,
    spendableCoins: 120,
    decision: { status: 'LOCKED', requiresAccount, offers },
    ...overrides,
  }) as AccessResult;

function openSheet(
  access: AccessResult | undefined,
  props: Partial<LockedEpisodeSheetProps> = {},
  locale = 'en',
) {
  const calls = {
    onClose: vi.fn(),
    onUnlockCoins: vi.fn(),
    onGetCoins: vi.fn(),
    onWatchAd: vi.fn(),
    onGetPremium: vi.fn(),
    onSignUp: vi.fn(),
    onSignIn: vi.fn(),
  };
  renderApp(<LockedEpisodeSheet open episodeNumber={9} access={access} {...calls} {...props} />, locale);
  return calls;
}
const buttons = () =>
  screen
    .getAllByRole('button')
    .map((button) => button.textContent)
    .filter(Boolean);
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));

describe('LockedEpisodeSheet', () => {
  it('offers what the server allows, in the order coins, ad, plan, and hands the shown price over', () => {
    const calls = openSheet(locked([PREMIUM, ad(), COINS]));
    expect(screen.getByRole('dialog', { name: 'Episode 9 is locked' })).toBeVisible();
    expect(buttons()).toEqual(['Unlock for 30 coins', 'Watch one ad to unlock', 'See plans', 'Not now']);
    expect(screen.getByRole('button', { name: /one ad/ })).toHaveAccessibleDescription(
      'Opens for 48 hours · 14 of 15 ad unlocks left today',
    );
    click('Unlock for 30 coins');
    click('Watch one ad to unlock');
    click('See plans');
    expect(calls.onUnlockCoins).toHaveBeenCalledExactlyOnceWith(30);
    expect(calls.onWatchAd).toHaveBeenCalledTimes(1);
    expect(calls.onGetPremium).toHaveBeenCalledTimes(1);
  });
  it('sends somebody with too few coins to the shop with the missing amount', () => {
    const calls = openSheet(locked([COINS], { spendableCoins: 12 }));
    expect(screen.getByText('You have 12 coins. This episode needs 30 coins.')).toBeVisible();
    click('Get coins');
    expect(calls.onGetCoins).toHaveBeenCalledWith(18);
    expect(calls.onUnlockCoins).not.toHaveBeenCalled();
  });
  it('asks a guest for an account and for nothing else', () => {
    openSheet(locked([COINS, ad()], { spendableCoins: null }, true));
    expect(buttons()).toEqual(['Create a free account', 'Sign in', 'Not now']);
    // The price is information, not an offer (BR-203).
    expect(
      screen.getByText('With an account, you can unlock it for 30 coins or by watching one ad.'),
    ).toBeVisible();
  });
  it.each<[Ad['blockedBy'], RegExp]>([
    ['LIMIT_DAILY', /All 15 ad unlocks for today are used\. The next ones open Dec 18, 2026/],
    ['LIMIT_WEEKLY', /this week/],
    ['LIMIT_TITLE', /this title/],
    ['COOLDOWN', /Available at/],
    ['ATTEMPT_IN_PROGRESS', /.+/],
  ])('explains the ad that %s blocks', (blockedBy, text) => {
    openSheet(locked([ad({ blockedBy, retryAt: '2026-12-17T10:00:00.000Z' })]));
    const button = screen.getByRole('button', { name: /one ad/ });
    expect(button).toBeDisabled();
    expect(button).toHaveAccessibleDescription(text);
  });
  it('does not block the ad for a missing consent: the click asks for it', () => {
    const calls = openSheet(locked([ad({ blockedBy: 'CONSENT_REQUIRED' })]));
    click(/one ad/);
    expect(calls.onWatchAd).toHaveBeenCalled();
  });
  it('stops every other offer while one is running', () => {
    const calls = openSheet(locked([COINS, ad(), PREMIUM]), { pending: 'COINS' });
    click(/Unlock for/);
    expect(calls.onUnlockCoins).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /one ad/ })).toBeDisabled();
  });
  it('says that a changed price charged nothing, and hides coins of a frozen wallet', () => {
    openSheet(locked([COINS, PREMIUM], { isWalletFrozen: true }), { priceChanged: true });
    expect(screen.getByText('The price changed to 30 coins. Nothing was charged.')).toBeVisible();
    expect(buttons()).toEqual(['See plans', 'Not now']);
  });
  it('speaks Russian with the right plural forms', () => {
    openSheet(locked([COINS, ad()], { spendableCoins: 121 }), {}, 'ru');
    expect(screen.getByText(/121 монета/)).toBeVisible();
    expect(screen.getByRole('button', { name: /30 монет/ })).toBeVisible();
  });
  it('shows a retry when the answer did not arrive', () => {
    const onRetry = vi.fn();
    openSheet(undefined, { error: new Error('x'), onRetry });
    click('Try again');
    expect(onRetry).toHaveBeenCalled();
  });
});

describe('EpisodeTile', () => {
  const episode = (access: Partial<EpisodeTileProps['episode']['access']>, number = 9) =>
    ({
      number,
      title: 'The letter',
      durationMs: 90_000,
      thumbnail: null,
      progress: null,
      access: { label: 'LOCKED', canWatch: false, price: 30, opensAt: null, until: null, ...access },
    }) as EpisodeTileProps['episode'];

  it.each([
    [{}, 'Episode 9, locked, 30 coins'],
    [{ label: 'FREE', canWatch: true, price: null }, 'Episode 9, Free'],
    [
      { label: 'EARLY', price: null, opensAt: '2026-12-24T09:00:00Z' },
      'Episode 9, Early access, From Dec 24',
    ],
  ] as const)('says everything in its name: %o', (access, name) => {
    const onSelect = vi.fn();
    renderApp(<EpisodeTile episode={episode(access)} onSelect={onSelect} />);
    fireEvent.click(screen.getByRole('button', { name }));
    // Also a locked one: the screen opens the unlock sheet.
    expect(onSelect).toHaveBeenCalledTimes(1);
  });
  it('marks the current episode and the watched part', () => {
    const half = { ...episode({ label: 'UNLOCKED', canWatch: true, price: null }) };
    half.progress = { positionMs: 45_000, durationMs: 90_000, completed: false } as typeof half.progress;
    renderApp(<EpisodeTile variant="number" isCurrent episode={half} onSelect={() => {}} />);
    const tile = screen.getByRole('button', { name: 'Episode 9, Unlocked, Playing, 50% watched' });
    expect(tile).toHaveAttribute('aria-current', 'true');
  });
});

describe('CoinBalance', () => {
  const wallet = {
    balance: 1250,
    purchased: 1000,
    bonus: 250,
    debt: 0,
    status: 'ACTIVE',
    nextExpiry: null,
  } as const;

  it('shows the number of the server and tells a screen reader about a change', async () => {
    const view = renderApp(<CoinBalance wallet={wallet} />);
    await waitFor(() => expect(screen.getByText('1,250')).toBeVisible());
    view.rerender(<CoinBalance wallet={{ ...wallet, balance: 1220 }} />);
    expect(screen.getByText('Balance 1,220 coins')).toHaveAttribute('aria-live', 'polite');
    await waitFor(() => expect(screen.getByText('1,220')).toBeVisible());
  });
  it('never invents a balance', () => {
    const onRetry = vi.fn();
    renderApp(<CoinBalance wallet={undefined} error onRetry={onRetry} />);
    fireEvent.click(screen.getByRole('button', { name: 'Balance unavailable' }));
    expect(onRetry).toHaveBeenCalled();
    expect(screen.queryByText('0')).toBeNull();
  });
});
