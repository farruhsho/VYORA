import type { AccessOffer, AccessResult } from '@platform/contracts';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { setOnline } from '../../../test/offline';
import { card, TITLES } from '../../../e2e/stub-catalog.mts';
import { renderApp } from '../../../test/render';
import { commonBadges } from './badges';
import { CoinBalance } from './CoinBalance';
import { EpisodeTile, type EpisodeTileProps } from './EpisodeTile';
import { coverSize, faceOf, placeFace } from './framing';
import { LockedEpisodeSheet, type LockedEpisodeSheetProps } from './LockedEpisodeSheet';
import { SeriesPoster } from './SeriesPoster';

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
  consentRequired: false,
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
    onOpenChange: vi.fn(),
    onUnlockCoins: vi.fn(),
    onGetCoins: vi.fn(),
    onWatchAd: vi.fn(),
    onGetPremium: vi.fn(),
    onSignUp: vi.fn(),
    onSignIn: vi.fn(),
  };
  renderApp(
    <LockedEpisodeSheet
      open
      cover={null}
      title="The letter"
      episodeNumber={9}
      access={access}
      {...calls}
      {...props}
    />,
    locale,
  );
  return calls;
}
/** Names of the buttons in the sheet, as a screen reader says them. */
const buttons = () =>
  within(screen.getByRole('dialog'))
    .getAllByRole('button')
    .map((button) => {
      const label = button.getAttribute('aria-labelledby');
      return (label ? document.getElementById(label) : button)?.textContent;
    });
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));

describe('LockedEpisodeSheet', () => {
  it('offers what the server allows, in the order coins, ad, plan, and hands the shown price over', () => {
    const calls = openSheet(locked([PREMIUM, ad(), COINS]));
    expect(screen.getByRole('dialog', { name: 'Episode\u00a09 is locked The letter' })).toBeVisible();
    expect(buttons()).toEqual([
      'Unlock for 30 coins',
      'Watch an ad to unlock the episode',
      'See plans',
      'Not now',
    ]);
    expect(screen.getByRole('button', { name: /Watch an ad/ })).toHaveAccessibleDescription(
      'Opens for 48 hours 14 of 15 ad unlocks left today',
    );
    // What is left is said before the tap, next to the price.
    expect(screen.getByRole('button', { name: 'Unlock for 30 coins' })).toHaveAccessibleDescription(
      'Stays open for good. Balance after: 90 coins',
    );
    click('Unlock for 30 coins');
    click('Watch an ad to unlock the episode');
    click('See plans');
    expect(calls.onUnlockCoins).toHaveBeenCalledExactlyOnceWith(30);
    expect(calls.onWatchAd).toHaveBeenCalledTimes(1);
    expect(calls.onGetPremium).toHaveBeenCalledTimes(1);
  });
  it('sends somebody with too few coins to the shop with the missing amount', () => {
    const calls = openSheet(locked([COINS], { spendableCoins: 12 }));
    expect(screen.getByText('Price: 30 coins. You need 18 coins more')).toBeVisible();
    expect(screen.getByText('You have 12 coins')).toBeVisible();
    click('Get coins');
    expect(calls.onGetCoins).toHaveBeenCalledWith(18);
    expect(calls.onUnlockCoins).not.toHaveBeenCalled();
  });
  it('asks a guest for an account and for nothing else', () => {
    // The server says "with an account" with an ad offer without a quota (BR-757).
    openSheet(locked([COINS, ad({ quota: null })], { spendableCoins: null }, true));
    expect(buttons()).toEqual(['Create a free account', 'Sign in', 'Not now']);
    // The price is information, not an offer (BR-203).
    expect(screen.getByText('Episode price: 30 coins or one ad')).toBeVisible();
  });
  it('lets a guest open the episode with an ad when the owner allows it, an account only for purchases (D-035)', () => {
    const calls = openSheet(locked([COINS, ad(), PREMIUM], { spendableCoins: null }, true));
    expect(buttons()).toEqual([
      'Watch an ad to unlock the episode',
      'Sign in',
      'Create an account',
      'Not now',
    ]);
    expect(screen.getByRole('button', { name: /Watch an ad/ })).toHaveAccessibleDescription(
      'Opens for 48 hours 14 of 15 ad unlocks left today',
    );
    // Nobody has to register to watch: the account is a quiet line, not an offer.
    expect(screen.getByText('An account is optional. You need one only to buy.')).toBeVisible();
    click('Watch an ad to unlock the episode');
    expect(calls.onWatchAd).toHaveBeenCalledTimes(1);
    expect(calls.onSignUp).not.toHaveBeenCalled();
  });
  it('says so when a guest used all ad unlocks of the day', () => {
    openSheet(
      locked(
        [ad({ blockedBy: 'LIMIT_DAILY', quota: { ...ad().quota!, usedToday: 15, remainingToday: 0 } })],
        {
          spendableCoins: null,
        },
        true,
      ),
    );
    expect(screen.getByRole('button', { name: /Watch an ad/ })).toBeDisabled();
    expect(screen.queryByText('Purchases need an account')).toBeNull();
  });
  it('promises nothing while no way to open the episode exists', () => {
    openSheet(locked([], { spendableCoins: null }, true), { freeEpisodeCount: 8, seriesHref: '/series/a' });
    expect(screen.getByTestId('app-locked-reason')).toHaveTextContent(
      "This episode can't be opened yet. Episodes 1–8: free to watch.",
    );
    // An account would not open it, so nobody is asked for one.
    expect(buttons()).toEqual(['Not now']);
    expect(screen.getByRole('link', { name: 'All episodes' })).toHaveAttribute('href', '/series/a');
  });
  it('leaves an offer out when this build has no screen for it', () => {
    openSheet(locked([COINS, ad(), PREMIUM]), { onWatchAd: undefined, onGetPremium: undefined });
    expect(buttons()).toEqual(['Unlock for 30 coins', 'Not now']);
  });
  it('closes with Escape and with "Not now", and offers to come back', () => {
    const calls = openSheet(locked([COINS]));
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    click('Not now');
    expect(calls.onOpenChange.mock.calls).toEqual([[false], [false]]);
    click('Open episode\u00a09');
    expect(calls.onOpenChange).toHaveBeenLastCalledWith(true);
  });
  it('names a film without a number', () => {
    openSheet(locked([COINS]), { episodeNumber: null, title: 'The last tram' });
    expect(screen.getByRole('dialog', { name: 'This film is locked The last tram' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Open the film' })).toBeInTheDocument();
  });
  it.each<[Ad['blockedBy'], RegExp]>([
    ['LIMIT_DAILY', /All 15 ad unlocks for today are used\. The next ones open Dec 18, 2026/],
    ['LIMIT_WEEKLY', /this week/],
    ['LIMIT_TITLE', /this title/],
    ['COOLDOWN', /Available at/],
    ['ATTEMPT_IN_PROGRESS', /.+/],
  ])('explains the ad that %s blocks', (blockedBy, text) => {
    openSheet(locked([ad({ blockedBy, retryAt: '2026-12-17T10:00:00.000Z' })]));
    const button = screen.getByRole('button', { name: /Watch an ad/ });
    expect(button).toBeDisabled();
    expect(button).toHaveAccessibleDescription(text);
  });
  it('does not block the ad for a missing consent: the click asks for it', () => {
    const calls = openSheet(locked([ad({ consentRequired: true })]));
    expect(screen.getByRole('button', { name: /Watch an ad/ })).toBeEnabled();
    click(/Watch an ad/);
    expect(calls.onWatchAd).toHaveBeenCalled();
  });
  it('stops every other offer while one is running', () => {
    const calls = openSheet(locked([COINS, ad(), PREMIUM]), { pending: 'COINS' });
    click(/Unlock for/);
    expect(calls.onUnlockCoins).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /Watch an ad/ })).toBeDisabled();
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
  it('closes every way in without a network, says why, and opens them again when it is back', () => {
    const calls = openSheet(locked([COINS, ad(), PREMIUM]), {
      autoUnlock: { enabled: false, onChange: vi.fn() },
    });
    setOnline(false);
    expect(screen.getByTestId('app-locked-offline')).toHaveTextContent(
      "You're offline. The ways to open this episode come back with the connection.",
    );
    for (const name of [/Unlock for/, /Watch an ad/, /See plans/]) {
      expect(screen.getByRole('button', { name })).toBeDisabled();
    }
    expect(screen.getByRole('switch')).toBeDisabled();
    click(/Unlock for/);
    expect(calls.onUnlockCoins).not.toHaveBeenCalled();
    // "Not now" stays: leaving never needs a network.
    expect(screen.getByRole('button', { name: 'Not now' })).toBeEnabled();
    setOnline(true);
    expect(screen.queryByTestId('app-locked-offline')).toBeNull();
    click(/Unlock for/);
    expect(calls.onUnlockCoins).toHaveBeenCalledWith(30);
  });
  it('shows a retry when the answer did not arrive', () => {
    const onRetry = vi.fn();
    openSheet(undefined, { error: new Error('x'), onRetry });
    click('Try again');
    expect(onRetry).toHaveBeenCalled();
  });
});

describe('placeFace', () => {
  const PHONES = [
    [320, 568],
    [360, 640],
    [390, 664],
    [390, 844],
    [430, 932],
  ] as const;
  it.each(PHONES)('keeps the eyes free and covers the frame on %i x %i', (width, height) => {
    const frame = { width, height, sheet: 392 };
    const size = coverSize(frame, 9 / 16);
    const { scale, shift } = placeFace(frame, size, faceOf(null));
    const shown = size.height * scale;
    const eye = shift + 0.3 * shown;
    expect(eye).toBeGreaterThan(40);
    expect(eye).toBeLessThan(height - frame.sheet);
    // No empty stripe at the top or between the picture and the sheet.
    expect(shift).toBeLessThanOrEqual(0);
    expect(shift + shown).toBeGreaterThanOrEqual(height - frame.sheet);
    expect(size.width * scale).toBeGreaterThanOrEqual(width);
  });

  it('follows the face that an editor marked, also when only a part of it is known', () => {
    const frame = { width: 390, height: 844, sheet: 392 };
    const size = coverSize(frame, 9 / 16);
    // A face low in the picture: without the mark its chin would lie under the sheet.
    const { scale, shift } = placeFace(frame, size, faceOf({ brows: 0.42, lips: 0.6, chin: 0.68 }));
    const shown = size.height * scale;
    expect(shift + 0.68 * shown).toBeLessThanOrEqual(frame.height - frame.sheet);
    expect(shift + 0.42 * shown).toBeGreaterThanOrEqual(40);
    const face = faceOf({ lips: 0.6 });
    expect(face.brow).toBeCloseTo(0.4);
    expect(face.chin).toBeCloseTo(0.68);
    expect(face.eye).toBeGreaterThan(face.brow);
    expect(face.eye).toBeLessThan(face.lip);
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
    [{}, 'Episode 9, The letter, locked, 30 coins'],
    [{ label: 'FREE', canWatch: true, price: null }, 'Episode 9, The letter, Free'],
    [
      { label: 'EARLY', price: null, opensAt: '2026-12-24T09:00:00Z' },
      'Episode 9, The letter, Early access, From Dec 24',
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
  it('names the test coins of a test account, which the split of real coins leaves out', () => {
    renderApp(<CoinBalance variant="header" wallet={{ ...wallet, balance: 1750, test: 500 }} />);
    expect(screen.getByText('Purchased 1,000 · Bonus 250')).toBeVisible();
    expect(screen.getByText('Of which test coins: 500. They work only for testing.')).toBeVisible();
  });
  it('never invents a balance', () => {
    const onRetry = vi.fn();
    renderApp(<CoinBalance wallet={undefined} error onRetry={onRetry} />);
    fireEvent.click(screen.getByRole('button', { name: 'Balance unavailable' }));
    expect(onRetry).toHaveBeenCalled();
    expect(screen.queryByText('0')).toBeNull();
  });
});

describe('SeriesPoster badges', () => {
  const hot = { ...card(TITLES[0]!), badges: ['HOT', 'NEW'] as const };

  it('shows one badge, the first the list does not hide, and no AI line', () => {
    const view = renderApp(<SeriesPoster series={{ ...hot, badges: [...hot.badges] }} href="/en/series/x" />);
    const link = screen.getByRole('link');
    expect(link).toHaveTextContent(/Hot/);
    expect(link).not.toHaveTextContent(/New/);
    // The AI label is on the series page and in the player (AGE_CONTENT_RULES §6), not on the poster.
    expect(link).not.toHaveTextContent(/AI/);
    view.rerender(
      <SeriesPoster
        series={{ ...hot, badges: [...hot.badges] }}
        href="/en/series/x"
        hiddenBadges={new Set(['HOT'])}
      />,
    );
    expect(screen.getByRole('link')).toHaveTextContent(/New/);
    view.rerender(
      <SeriesPoster
        series={{ ...hot, badges: [...hot.badges] }}
        href="/en/series/x"
        hiddenBadges={new Set(['HOT', 'NEW'])}
      />,
    );
    expect(screen.getByRole('link')).not.toHaveTextContent(/Hot|New/);
  });

  it('hides NEW and HOT when more than half of a list carries them, never a price badge or in a short list', () => {
    const list = [
      { badges: ['NEW', 'HOT', 'PREMIUM'] },
      { badges: ['NEW', 'PREMIUM'] },
      { badges: ['NEW', 'FREE', 'PREMIUM'] },
      { badges: ['PREMIUM'] },
    ] as const;
    const of = (items: readonly { badges: readonly ('NEW' | 'HOT' | 'FREE' | 'PREMIUM')[] }[]) =>
      [...commonBadges(items.map(({ badges }) => ({ badges: [...badges] })))];
    expect(of(list)).toEqual(['NEW']);
    // A search with one premium title, or a short genre: every badge stays.
    expect(of(list.slice(0, 1))).toEqual([]);
    expect(of(list.slice(0, 3))).toEqual([]);
    expect(commonBadges([]).size).toBe(0);
  });
});
