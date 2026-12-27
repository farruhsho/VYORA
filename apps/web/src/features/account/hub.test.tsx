import type { PremiumOverview } from '@platform/contracts';
import { fireEvent, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { json, stubApi, type Call } from '../../../test/network';
import { overview, wallet } from '@/features/store/fixtures';
import { maskEmail } from './hub';
import { Profile } from './Profile';
import { person, renderAs } from './testing';

const page = (n: number, more = false) => ({
  items: Array.from({ length: n }, (_, i) => ({ id: String(i) })),
  nextCursor: more ? 'next' : null,
});
const watching = {
  items: [
    {
      series: {
        id: 's1',
        contentType: 'SERIES',
        slug: 'letters-s1',
        title: 'Letters to Osh',
        poster: null,
        isAiGenerated: false,
      },
      episode: { id: 'e2', number: 2, title: null, thumbnail: null, durationMs: 90_000 },
      resume: { episodeId: 'e2', number: 2, positionMs: 30_000, reason: 'IN_PROGRESS' },
      access: { canWatch: true, price: null },
      lastWatchedAt: '2026-12-20T00:00:00.000Z',
    },
  ],
  nextCursor: null,
};
const quota = {
  dailyLimit: 15,
  usedToday: 1,
  remainingToday: 14,
  resetsAt: '2026-12-21T00:00:00.000Z',
  remainingThisWeek: null,
};

function start(premium: PremiumOverview = overview()): Call[] {
  return stubApi(({ route }) => {
    const path = route.split(' ')[1]!.split('?')[0]!;
    if (path.endsWith('/wallet')) return json(wallet(120, { bonus: 30 }));
    if (path.endsWith('/ads/rewarded/eligibility'))
      return json({ isEligible: false, reason: 'NOT_OFFERED', retryAt: null, rewardCoins: 0, quota });
    if (path.endsWith('/me/entitlements')) return json(premium);
    if (path.endsWith('/me/sessions')) return json({ items: [{}, {}], limit: 5 });
    if (path.endsWith('/history')) return json(page(24, true));
    if (path.endsWith('/continue-watching')) return json(watching);
    if (path.endsWith('/me/favorites')) return json(page(3));
    if (path.endsWith('/me/unlocks')) return json(page(1));
    if (path.endsWith('/wallet/ledger')) return json(page(0));
    return json(page(0));
  });
}

describe('maskEmail', () => {
  it('keeps two characters of the name and the domain', () => {
    expect(maskEmail('qa-money-1@dastovia.test')).toBe('qa•••@dastovia.test');
    expect(maskEmail('ab@x.kg')).toBe('a•••@x.kg');
  });
});

describe('Profile hub', () => {
  it('shows the server balance, bonuses, ad unlocks left and live counts', async () => {
    start();
    renderAs(person(), <Profile />);
    expect(await screen.findByText('30 coins')).toBeInTheDocument();
    expect(screen.getByTestId('app-profile-balance')).toHaveTextContent('120');
    expect(screen.getByRole('link', { name: 'Balance: 120 coins. Open the wallet' })).toHaveAttribute(
      'href',
      '/en/wallet',
    );
    expect(await screen.findByText('14 of 15')).toBeInTheDocument();
    expect(screen.getByTestId('app-profile-plan')).toHaveTextContent('Free');
    expect(screen.getByText('ai•••@example.com')).toBeInTheDocument();
    expect(screen.getByTestId('app-profile-top-up')).toHaveAttribute('href', '/en/wallet/coins');
    expect(await within(screen.getByTestId('app-profile-history')).findByText('24+')).toBeInTheDocument();
    expect(await within(screen.getByTestId('app-profile-favorites')).findByText('3')).toBeInTheDocument();
    expect(await screen.findByText('2 devices')).toBeInTheDocument();
  });

  it('shows no number for an empty list', async () => {
    stubApi(({ route }) => (route.includes('/me/entitlements') ? json(overview()) : json(page(0))));
    renderAs(null, <Profile />);
    const history = await screen.findByTestId('app-profile-history');
    expect(history).toHaveTextContent(/^Watch history$/);
    expect(screen.queryByRole('heading', { name: 'Continue watching' })).toBeNull();
  });

  it('locks downloads behind VIP for a free plan', async () => {
    start();
    renderAs(person(), <Profile />);
    const downloads = await screen.findByTestId('app-profile-downloads');
    expect(downloads).toHaveAttribute('href', '/en/premium');
    expect(downloads).toHaveTextContent('For VIP');
  });

  it('explains where downloads go when the plan has them', async () => {
    const vip: PremiumOverview = {
      ...overview(),
      isActive: true,
      tier: 'PREMIUM',
      accessUntil: '2027-01-20T00:00:00.000Z',
      benefits: { ...overview().benefits, downloadsAllowed: true },
    };
    start(vip);
    renderAs(
      person({ premium: { isActive: true, state: 'ACTIVE', accessUntil: vip.accessUntil } }),
      <Profile />,
    );
    const downloads = await screen.findByTestId('app-profile-downloads');
    expect(downloads.tagName).toBe('BUTTON');
    fireEvent.click(downloads);
    expect(screen.getByText(/Download an episode in the player/)).toBeInTheDocument();
    expect(screen.getByTestId('app-profile-plan')).toHaveTextContent('VIP');
    expect(await screen.findByText(/Active until/)).toBeInTheDocument();
  });

  it('gives a guest a quiet sign-in line and only what works without an account', async () => {
    const calls = start();
    renderAs(null, <Profile />);
    // One way in: the sign-in page links to sign-up.
    expect(await screen.findByRole('link', { name: 'Sign in' })).toHaveAttribute(
      'href',
      `/en/login?next=${encodeURIComponent('/profile')}`,
    );
    expect(screen.queryByRole('link', { name: 'Create account' })).toBeNull();
    expect(screen.queryByTestId('app-profile-wallet')).toBeNull();
    // Downloads are shown locked: a guest has no plan, and the plans are open to guests.
    expect(screen.getByTestId('app-profile-downloads')).toHaveAttribute('href', '/en/premium');
    expect(calls.some(({ route }) => route.includes('/me/entitlements'))).toBe(false);
    expect(screen.queryByTestId('app-profile-sign-out')).toBeNull();
    expect(screen.getByTestId('app-profile-history')).toBeInTheDocument();
    expect(screen.getByTestId('app-profile-language')).toBeInTheDocument();
    expect(calls.some(({ route }) => route.includes('/wallet') || route.includes('/ads/'))).toBe(false);
    // What a guest can use comes first; the locked VIP feature comes last.
    // What was started stands above as pictures.
    expect(await screen.findByRole('heading', { name: 'Continue watching' })).toBeInTheDocument();
    const mine = screen.getByRole('region', { name: 'Mine' });
    const rows = within(mine)
      .getAllByRole('listitem')
      .map((item) => item.firstElementChild?.getAttribute('data-testid'));
    expect(rows).toEqual([
      'app-profile-history',
      'app-profile-favorites',
      'app-profile-vip',
      'app-profile-downloads',
    ]);
  });

  it('has one way into the money history: the wallet card', async () => {
    start();
    renderAs(person(), <Profile />);
    const wallet = await screen.findByTestId('app-profile-wallet');
    expect(within(wallet).getByRole('link', { name: 'Coin history' })).toHaveAttribute(
      'href',
      '/en/wallet/history',
    );
    expect(screen.queryByTestId('app-profile-ledger')).toBeNull();
    expect(screen.queryByTestId('app-profile-payments')).toBeNull();
    expect(screen.getByTestId('app-profile-vip')).toHaveAttribute('href', '/en/premium');
  });
});
