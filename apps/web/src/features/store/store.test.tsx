import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiError, json, stubApi, type Call } from '../../../test/network';
import { person, renderAs } from '@/features/account/testing';
import { CheckoutReturn } from './CheckoutReturn';
import { goToBank, rememberReturn } from './checkout';
import { CoinStore } from './CoinStore';
import { CHECKOUT_ID, checkout, noProvider, PACKS, packList, purchase, wallet } from './fixtures';
import { PaymentDetail } from './PaymentDetail';
import { PaymentsScreen } from './PaymentsScreen';

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock('./checkout', async (original) => ({
  ...(await original<typeof import('./checkout')>()),
  // jsdom cannot leave the page; the address of the bank is checked instead.
  goToBank: vi.fn(),
}));
vi.mock('next/navigation', () => ({
  usePathname: () => window.location.pathname,
  useSearchParams: () => new URLSearchParams(window.location.search),
  useRouter: () => ({ ...router, refresh: vi.fn(), back: vi.fn(), prefetch: vi.fn() }),
}));

const EPISODE = '/en/series/the-last-platform/ep/11?sheet=unlock';
const checkouts = (calls: Call[]) =>
  calls.filter(({ route }) => route.startsWith('POST') && route.includes('/checkout'));

beforeEach(() => {
  router.push.mockReset();
  router.replace.mockReset();
  sessionStorage.clear();
});
afterEach(() => vi.mocked(goToBank).mockReset());

describe('CoinStore', () => {
  it('says that payments open later and offers no way to pay without a provider', async () => {
    stubApi(({ route }) => {
      if (route.includes('/store/coin-packs')) return json(packList(noProvider()));
      if (route.includes('/wallet')) return json(wallet(40));
      return apiError('NOT_FOUND', 404);
    });
    renderAs(person(), <CoinStore />);
    const notice = await screen.findByTestId('app-store-notice');
    expect(notice).toHaveTextContent('Payments open later');
    expect(screen.queryByTestId('app-pay')).toBeNull();
    for (const card of screen.getAllByTestId('app-coin-pack'))
      expect(within(card).getByRole('radio')).toBeDisabled();
    expect(screen.getAllByTestId('app-coin-pack')[0]).toHaveTextContent('KGS 99.00');
  });

  it('chooses the pack that covers the shortfall, asks for the withdrawal tick and opens one checkout', async () => {
    const calls = stubApi(({ route }) => {
      if (route.includes('/store/coin-packs')) return json(packList());
      if (route.includes('/wallet')) return json(wallet(40));
      if (route.includes('/payments/web/checkout')) {
        return json({
          id: CHECKOUT_ID,
          url: 'https://pay.example.test/c/1',
          formFields: null,
          expiresAt: '2026-12-17T19:00:00.000Z',
        });
      }
      return apiError('NOT_FOUND', 404);
    });
    renderAs(person(), <CoinStore shortfall={300} returnTo={EPISODE} />);

    expect(await screen.findByText('You have 40 coins · 300 coins missing')).toBeVisible();
    const covering = screen.getAllByTestId('app-coin-pack')[1]!;
    expect(within(covering).getByRole('radio')).toBeChecked();
    expect(covering).toHaveTextContent('Enough for episode 11');
    expect(covering).toHaveTextContent('including 50 bonus');
    const pay = screen.getByTestId('app-pay');
    expect(pay).toHaveTextContent('Pay KGS 449.00');

    fireEvent.click(pay);
    expect(await screen.findByText('Confirm immediate delivery to continue.')).toBeVisible();
    expect(checkouts(calls)).toEqual([]);

    fireEvent.click(screen.getByTestId('app-withdrawal'));
    fireEvent.click(pay);
    fireEvent.click(pay);
    await waitFor(() =>
      expect(goToBank).toHaveBeenCalledWith(
        expect.objectContaining({ url: 'https://pay.example.test/c/1' }),
        expect.any(Function),
      ),
    );
    expect(goToBank).toHaveBeenCalledTimes(1);
    expect(checkouts(calls)).toHaveLength(1);
    expect(checkouts(calls)[0]!.body).toEqual({
      productId: PACKS[1]!.id,
      paymentOption: 'freedom',
      withdrawalTextVersion: '1',
      returnPath: '/en/wallet/checkout',
    });
    expect(checkouts(calls)[0]!.headers.get('Idempotency-Key')).toMatch(/^[0-9a-f-]{36}$/);
    expect(sessionStorage.getItem(`app_checkout_return:${CHECKOUT_ID}`)).toBe(
      JSON.stringify({ kind: 'coins', to: EPISODE }),
    );
  });

  it('formats prices in the language of the page', async () => {
    stubApi(({ route }) => {
      if (route.includes('/store/coin-packs')) return json(packList());
      if (route.includes('/wallet')) return json(wallet(40));
      return apiError('NOT_FOUND', 404);
    });
    renderAs(person(), <CoinStore />, 'ru');
    expect(await screen.findByTestId('app-pay')).toHaveTextContent('Оплатить 99,00 KGS');
  });

  it('shows the refusal of the server beside the button', async () => {
    stubApi(({ route }) => {
      if (route.includes('/store/coin-packs')) return json(packList({ withdrawalText: null }));
      if (route.includes('/wallet')) return json(wallet(40));
      if (route.includes('/payments/web/checkout')) return apiError('PURCHASE_LIMIT_REACHED', 429);
      return apiError('NOT_FOUND', 404);
    });
    renderAs(person(), <CoinStore />);
    fireEvent.click(await screen.findByTestId('app-pay'));
    expect(await screen.findByText("You reached today's purchase limit.")).toBeVisible();
  });

  it('says so when the browser refuses the form of the bank, instead of waiting for ever', async () => {
    const calls = stubApi(({ route }) => {
      if (route.includes('/store/coin-packs')) return json(packList({ withdrawalText: null }));
      if (route.includes('/wallet')) return json(wallet(40));
      if (route.includes('/payments/web/checkout')) {
        return json({
          id: CHECKOUT_ID,
          url: 'https://pay.example.test/c/1',
          formFields: { pg_order_id: '42' },
          expiresAt: '2026-12-17T19:00:00.000Z',
        });
      }
      return apiError('NOT_FOUND', 404);
    });
    vi.mocked(goToBank).mockImplementation((_session, onBlocked) => onBlocked());
    renderAs(person(), <CoinStore />);
    const pay = await screen.findByTestId('app-pay');
    fireEvent.click(pay);
    expect(await screen.findByText("This integration isn't set up yet.")).toBeVisible();
    await waitFor(() => expect(pay).toBeEnabled());
    fireEvent.click(pay);
    await waitFor(() => expect(checkouts(calls)).toHaveLength(2));
    // The same order: the server answers it with the same checkout, and the bank is asked once.
    expect(checkouts(calls)[1]!.headers.get('Idempotency-Key')).toBe(
      checkouts(calls)[0]!.headers.get('Idempotency-Key'),
    );
  });
});

describe('CheckoutReturn', () => {
  it('asks the server until the payment is final and goes back to the episode', async () => {
    rememberReturn(CHECKOUT_ID, { kind: 'coins', to: EPISODE });
    let asked = 0;
    stubApi(({ route }) =>
      route.includes(`/payments/web/checkouts/${CHECKOUT_ID}`)
        ? json(asked++ === 0 ? checkout() : checkout({ status: 'COMPLETED', payment: purchase() }))
        : apiError('NOT_FOUND', 404),
    );
    renderAs(person(), <CheckoutReturn checkoutId={CHECKOUT_ID} />);
    expect(await screen.findByTestId('app-checkout-waiting')).toHaveTextContent('Checking your payment');
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith(EPISODE), { timeout: 5000 });
    expect(screen.getByTestId('app-checkout-result')).toHaveTextContent('550 coins added');
    expect(screen.getByTestId('app-checkout-result')).toHaveTextContent('Test payment');
    expect(asked).toBe(2);
  });

  it('says why a payment failed and offers the shop again, with the way back', async () => {
    rememberReturn(CHECKOUT_ID, { kind: 'coins', to: EPISODE });
    stubApi(({ route }) =>
      route.includes('/payments/web/checkouts/')
        ? json(checkout({ status: 'FAILED', failureCode: 'DECLINED' }))
        : apiError('NOT_FOUND', 404),
    );
    renderAs(person(), <CheckoutReturn checkoutId={CHECKOUT_ID} />);
    const result = await screen.findByTestId('app-checkout-result');
    expect(result).toHaveTextContent('The bank declined the payment. No money was taken.');
    expect(screen.getByTestId('app-checkout-again')).toHaveAttribute(
      'href',
      `/en/wallet/coins?return=${encodeURIComponent(EPISODE)}`,
    );
    expect(router.replace).not.toHaveBeenCalled();
  });

  it('has nothing to check without a checkout', () => {
    stubApi(() => undefined);
    renderAs(person(), <CheckoutReturn checkoutId={null} />);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('No payment to check');
  });
});

describe('payments and receipts', () => {
  it('lists payments with amount and state, and opens the receipt', async () => {
    stubApi(({ route }) => {
      if (route.includes(`/payments/${purchase().id}`)) return json(purchase());
      if (route.includes('/payments')) return json({ items: [purchase()], nextCursor: null });
      return apiError('NOT_FOUND', 404);
    });
    const { unmount } = renderAs(person(), <PaymentsScreen />);
    const list = await screen.findByTestId('app-payments');
    expect(list).toHaveTextContent('550 coins');
    expect(list).toHaveTextContent('KGS 449.00');
    expect(list).toHaveTextContent('Paid');
    expect(within(list).getByRole('link')).toHaveAttribute('href', `/en/wallet/payments/${purchase().id}`);
    unmount();

    renderAs(person(), <PaymentDetail paymentId={purchase().id} />);
    const receipt = await screen.findByTestId('app-receipt');
    expect(receipt).toHaveTextContent('Tax includedKGS 54.00');
    expect(receipt).toHaveTextContent('Paid throughBank card');
    expect(receipt).toHaveTextContent(purchase().id);
  });
});
