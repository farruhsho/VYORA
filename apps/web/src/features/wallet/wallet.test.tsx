import type { LedgerEntry, UnlockedEpisode } from '@platform/contracts';
import { onlineManager } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { card, id, ref, TITLES } from '../../../e2e/stub-catalog.mts';
import { apiError, json, stubApi } from '../../../test/network';
import { person, renderAs } from '@/features/account/testing';
import { overview, wallet } from '@/features/store/fixtures';
import { HistoryScreen } from './HistoryScreen';
import { UnlockedList } from './UnlockedList';
import { WalletScreen } from './WalletScreen';

const SERIES = TITLES[0]!;
const row = (n: number, change: Partial<LedgerEntry>): LedgerEntry => ({
  id: id(700 + n),
  operationId: id(800 + n),
  operationType: 'PURCHASE_CREDIT',
  type: 'PURCHASE_CREDIT',
  source: 'PURCHASE',
  amount: 550,
  balanceAfter: 550,
  currency: 'VYC',
  parts: [{ bucket: 'PURCHASED', amount: 550 }],
  debtChange: 0,
  expiresAt: null,
  episode: null,
  paymentId: id(900),
  createdAt: '2026-12-17T18:30:00.000Z',
  ...change,
});
const ROWS = [
  row(2, {
    operationType: 'EPISODE_UNLOCK',
    type: 'SPEND_UNLOCK',
    source: 'EPISODE_UNLOCK',
    amount: -60,
    balanceAfter: 490,
    parts: [
      { bucket: 'BONUS', amount: -20 },
      { bucket: 'PURCHASED', amount: -40 },
    ],
    episode: { series: card(SERIES), episodeId: id(1_001_011), number: 11 },
    paymentId: null,
  }),
  row(1, {}),
  row(0, {
    operationType: 'TEST_CREDIT',
    type: 'TEST_CREDIT',
    source: 'TEST',
    currency: 'VYT',
    amount: 100,
    balanceAfter: 100,
    paymentId: null,
  }),
];

function server(balance = wallet(490), rows = ROWS) {
  return stubApi(({ route }) => {
    if (route.includes('/wallet/ledger')) {
      const type = new URL(route.split(' ')[1]!, 'http://x').searchParams.get('type');
      return json({ items: type === 'EXPIRED' ? [] : rows, nextCursor: null });
    }
    if (route.includes('/wallet')) return json(balance);
    if (route.includes('/me/entitlements')) return json(overview());
    return apiError('NOT_FOUND', 404);
  });
}

describe('WalletScreen', () => {
  it('shows the balance, the way to more coins and the last rows in words', async () => {
    server();
    renderAs(person(), <WalletScreen />);
    await waitFor(() => expect(screen.getByTestId('app-coin-balance')).toHaveTextContent('490'));
    expect(screen.getByTestId('app-wallet-get-coins')).toHaveAttribute('href', '/en/wallet/coins');
    const rows = await screen.findAllByTestId('app-ledger-row');
    expect(rows[0]).toHaveTextContent('Episode 11 unlocked');
    expect(rows[0]).toHaveTextContent('-60');
    expect(rows[1]).toHaveTextContent('Coins bought');
    expect(rows[1]).toHaveTextContent('+550');
    expect(rows[2]).toHaveTextContent('Test coins');
    expect(within(rows[2]!).getByText('Test')).toBeVisible();
    expect(screen.getByTestId('app-wallet-history')).toHaveAttribute('href', '/en/wallet/history');
  });

  it('opens a row with what paid for it, the reference for support and the receipt', async () => {
    server();
    renderAs(person(), <WalletScreen />);
    fireEvent.click((await screen.findAllByTestId('app-ledger-row'))[0]!);
    const detail = await screen.findByTestId('app-ledger-detail');
    expect(detail).toHaveTextContent('Paid with20 bonus + 40 purchased');
    expect(detail).toHaveTextContent(id(802));
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));

    fireEvent.click(screen.getAllByTestId('app-ledger-row')[1]!);
    const receipt = await screen.findByRole('link', { name: 'See the receipt' });
    expect(receipt).toHaveAttribute('href', `/en/wallet/payments/${id(900)}`);
  });

  it('offers no purchase on a frozen wallet and says why', async () => {
    server(wallet(490, { status: 'FROZEN' }));
    renderAs(person(), <WalletScreen />);
    expect(await screen.findByText(/Your wallet is under review/)).toBeVisible();
    expect(screen.queryByTestId('app-wallet-get-coins')).toBeNull();
  });

  it('offers no purchase to a minor', async () => {
    server();
    renderAs(person({ ageBand: 'AGE_16_17' }), <WalletScreen />);
    expect(
      await screen.findByText('Coins and plans can be bought from an adult account only.'),
    ).toBeVisible();
    expect(screen.queryByTestId('app-wallet-get-coins')).toBeNull();
  });

  it('keeps the last balance without a connection, says how old it is and offers no purchase', async () => {
    server();
    renderAs(person(), <WalletScreen />);
    await waitFor(() => expect(screen.getByTestId('app-coin-balance')).toHaveTextContent('490'));
    expect(screen.queryByTestId('app-balance-age')).toBeNull();
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    // The query library keeps what the last event said, for every test after this one.
    onTestFinished(() => onlineManager.setOnline(true));
    act(() => void window.dispatchEvent(new Event('offline')));
    expect(screen.getByTestId('app-balance-age')).toHaveTextContent(/^Updated (now|\d+ seconds? ago)$/);
    expect(screen.getByTestId('app-coin-balance')).toHaveTextContent('490');
    expect(screen.getByTestId('app-wallet-get-coins')).toBeDisabled();
  });

  it('says where coins will show up before there are any', async () => {
    server(wallet(0), []);
    renderAs(person(), <WalletScreen />);
    expect(await screen.findByText('No coin activity yet')).toBeVisible();
  });
});

describe('HistoryScreen', () => {
  it('has a tab per kind of row and an empty state per tab', async () => {
    server();
    renderAs(person(), <HistoryScreen filter="EXPIRED" />);
    expect(await screen.findByText('Nothing here')).toBeVisible();
    expect(screen.getByRole('link', { name: 'See all' })).toHaveAttribute('href', '/en/wallet/history');
    expect(screen.getByRole('link', { name: 'Spent' })).toHaveAttribute(
      'href',
      '/en/wallet/history?type=spent',
    );
    expect(screen.getByRole('link', { name: 'All' })).toHaveAttribute('href', '/en/wallet/history');
  });
});

describe('UnlockedList', () => {
  it('asks a guest to sign in', async () => {
    stubApi(() => undefined);
    renderAs(null, <UnlockedList />);
    expect(await screen.findByText('Your unlocks live in your account')).toBeVisible();
  });

  it('lists the series and, opened, their episodes with how each was unlocked', async () => {
    const episode = (number: number, change: Partial<UnlockedEpisode>): UnlockedEpisode => ({
      episode: ref(SERIES, number, 'en-US'),
      source: 'COINS',
      coinsSpent: 60,
      unlockedAt: '2026-12-17T18:30:00.000Z',
      accessUntil: null,
      ...change,
    });
    stubApi(({ route }) => {
      if (route.includes(`/me/unlocks/${card(SERIES).id}`)) {
        return json({
          items: [episode(11, {}), episode(12, { source: 'PROMO', coinsSpent: 0 })],
          nextCursor: null,
        });
      }
      if (route.includes('/me/unlocks')) {
        return json({
          items: [{ series: card(SERIES), episodeCount: 2, lastUnlockedAt: '2026-12-17T18:30:00.000Z' }],
          nextCursor: null,
        });
      }
      return apiError('NOT_FOUND', 404);
    });
    renderAs(person(), <UnlockedList />);
    const list = await screen.findByTestId('app-unlocked');
    const toggle = within(list).getByRole('button', { name: /The Last Platform/ });
    expect(toggle).toHaveTextContent('2 episodes unlocked');
    fireEvent.click(toggle);
    await waitFor(() => expect(within(list).getAllByRole('link')).toHaveLength(2));
    const [first, second] = within(list).getAllByRole('link');
    expect(first).toHaveAttribute('href', `/en/series/${SERIES.slug}/ep/11`);
    expect(first).toHaveTextContent('Coins');
    expect(second).toHaveTextContent('Code');
  });
});
