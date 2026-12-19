import type { PremiumOverview, SubscriptionPlanChangePreview } from '@platform/contracts';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiError, json, stubApi, type Call } from '../../../test/network';
import { person, renderAs } from '@/features/account/testing';
import { goToBank } from '@/features/store/checkout';
import {
  CHECKOUT_ID,
  entitlement,
  noProvider,
  option,
  overview,
  PLANS,
  planList,
} from '@/features/store/fixtures';
import { PremiumScreen } from './PremiumScreen';

vi.mock('@/features/store/checkout', async (original) => ({
  ...(await original<typeof import('@/features/store/checkout')>()),
  goToBank: vi.fn(),
}));

const posts = (calls: Call[], part: string) =>
  calls.filter(({ route }) => route.startsWith('POST') && route.includes(part));
/** Money is written with a no-break space between the currency and the amount. */
const PAY_399 = /^Pay KGS\s399\.00$/;
const previews = (calls: Call[]) => calls.filter(({ route }) => route.includes('/plan-change'));
const SESSION = {
  id: CHECKOUT_ID,
  url: 'https://pay.example.test/s/1',
  formFields: null,
  expiresAt: '2026-12-17T19:00:00.000Z',
};
const quote = (quotedAt: string, due = 399): SubscriptionPlanChangePreview => ({
  starts: 'NOW',
  effectiveAt: quotedAt,
  dueNow: { amountMinor: due * 100, currency: 'KGS' },
  credit: { amountMinor: 9_900, currency: 'KGS' },
  extraDays: 7,
  renewalPrice: { amountMinor: 39_900, currency: 'KGS' },
  renewsAt: '2027-01-24T09:00:00.000Z',
  quotedAt,
});

function server(
  plans = planList(),
  premium: () => PremiumOverview = () => overview(),
  other: (call: Call) => Response | undefined = () => undefined,
) {
  return stubApi((call) => {
    const { route } = call;
    const answer = other(call);
    if (answer) return answer;
    if (route.includes('/store/plans')) return json(plans);
    if (route.includes('/me/entitlements')) return json(premium());
    if (route.includes('/subscriptions/web/checkout')) return json(SESSION);
    return apiError('NOT_FOUND', 404);
  });
}

afterEach(() => vi.mocked(goToBank).mockReset());

describe('PremiumScreen', () => {
  it('shows a guest the plans with price per period and asks for an account to buy', async () => {
    server();
    renderAs(null, <PremiumScreen />);
    const cards = await screen.findAllByTestId('app-plan');
    expect(cards[0]).toHaveTextContent('Basic');
    expect(cards[0]).toHaveTextContent('KGS 199.00 / month');
    expect(cards[0]).toHaveTextContent('Renews automatically at KGS 199.00 per month until you cancel.');
    expect(screen.queryByTestId('app-subscribe')).toBeNull();
    expect(screen.getByRole('link', { name: 'Create account' })).toHaveAttribute(
      'href',
      expect.stringContaining('/en/register?next='),
    );
  });

  it('puts price, renewal and the way to cancel beside the button, and opens one checkout', async () => {
    const calls = server();
    renderAs(person(), <PremiumScreen />);
    const button = await screen.findByTestId('app-subscribe');
    expect(button).toHaveTextContent('Subscribe, KGS 199.00 / month');
    const terms = screen.getByTestId('app-renewal-terms');
    expect(terms).toHaveTextContent('Renews automatically at KGS 199.00 per month until you cancel.');
    expect(terms).toHaveTextContent('Charged every month on the day you subscribed.');
    expect(terms).toHaveTextContent('Cancel at any time on this page in two steps.');
    expect(terms).toHaveTextContent('The plan starts once the bank confirms the payment.');

    fireEvent.click(screen.getAllByTestId('app-plan')[1]!);
    expect(button).toHaveTextContent('Subscribe, KGS 399.00 / month');
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => expect(goToBank).toHaveBeenCalledTimes(1));
    expect(posts(calls, '/subscriptions/web/checkout')).toHaveLength(1);
    expect(posts(calls, '/subscriptions/web/checkout')[0]!.body).toEqual({
      planId: PLANS[1]!.id,
      paymentOption: 'freedom',
      renewalTermsVersion: '3',
      returnPath: '/en/wallet/checkout',
      acceptDoubleBilling: false,
    });
  });

  it('says that payments open later and offers no button without a provider', async () => {
    server(planList(noProvider()));
    renderAs(person(), <PremiumScreen />);
    expect(await screen.findByTestId('app-store-notice')).toHaveTextContent('Payments open later');
    expect(screen.queryByTestId('app-subscribe')).toBeNull();
  });

  it('cancels the renewal in two steps and keeps the plan to the end of the period', async () => {
    let current = entitlement();
    const calls = stubApi(({ route }) => {
      if (route.includes('/store/plans')) return json(planList());
      if (route.includes('/me/entitlements')) return json(overview([current]));
      if (route.includes('/cancel')) {
        current = entitlement({ autoRenew: false });
        return json(overview([current]));
      }
      return apiError('NOT_FOUND', 404);
    });
    renderAs(person(), <PremiumScreen />);
    const status = await screen.findByTestId('app-premium-status');
    expect(status).toHaveTextContent('Renews on');

    fireEvent.click(within(status).getByTestId('app-cancel-renewal'));
    const dialog = await screen.findByTestId('app-dialog-confirm');
    expect(dialog).toHaveTextContent('Nothing more is charged. You keep your plan until');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel renewal' }));

    await waitFor(() => expect(status).toHaveTextContent('Active until'));
    expect(within(status).getByTestId('app-resume-renewal')).toBeVisible();
    expect(posts(calls, '/cancel')).toHaveLength(1);
    expect(posts(calls, '/cancel')[0]!.headers.get('Idempotency-Key')).toBeTruthy();
  });

  it('warns before a second plan beside one that renews in an app store', async () => {
    const calls = server(planList(), () =>
      overview([
        entitlement({ store: 'GOOGLE', subscriptionId: null, manageUrl: 'https://play.google.com/x' }),
      ]),
    );
    renderAs(person(), <PremiumScreen />);
    fireEvent.click(await screen.findByTestId('app-subscribe'));
    const dialog = await screen.findByRole('dialog', { name: 'You already pay through Google Play' });
    expect(posts(calls, '/subscriptions/web/checkout')).toEqual([]);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Buy anyway' }));
    await waitFor(() => expect(posts(calls, '/subscriptions/web/checkout')).toHaveLength(1));
    expect(posts(calls, '/subscriptions/web/checkout')[0]!.body).toMatchObject({ acceptDoubleBilling: true });
  });
  it('marks the plan the person has and offers no second purchase of it', async () => {
    const calls = server(planList(), () => overview([entitlement()]));
    renderAs(person(), <PremiumScreen />);
    const button = await screen.findByTestId('app-subscribe');
    const [basic, premium] = screen.getAllByTestId('app-plan');
    expect(basic).toHaveTextContent('Your plan');
    expect(premium).not.toHaveTextContent('Your plan');
    expect(button).toHaveTextContent('Your plan');
    expect(button).toBeDisabled();

    fireEvent.click(premium!);
    expect(button).toHaveTextContent('Switch to Premium');
    expect(button).toBeEnabled();
    fireEvent.click(basic!);
    expect(button).toBeDisabled();
    expect(previews(calls)).toEqual([]);
  });

  it('lets a plan in grace be paid again with a plain checkout, and nothing else be bought', async () => {
    const calls = server(planList(), () =>
      overview([entitlement({ state: 'GRACE', graceEndsAt: '2027-01-03T09:00:00.000Z' })]),
    );
    renderAs(person(), <PremiumScreen />);
    const status = await screen.findByTestId('app-premium-status');
    expect(status).toHaveTextContent('Pay for it again on this page to keep it.');
    const button = await screen.findByTestId('app-subscribe');
    expect(button).toHaveTextContent('Pay again, KGS 199.00 / month');

    fireEvent.click(screen.getAllByTestId('app-plan')[1]!);
    expect(screen.queryByTestId('app-subscribe')).toBeNull();
    expect(screen.getByText(/Basic is waiting for its payment/)).toBeVisible();

    // The card leads back to the plan and its button.
    fireEvent.click(within(status).getByTestId('app-pay-again'));
    expect(screen.getByTestId('app-subscribe')).toHaveFocus();
    fireEvent.click(screen.getByTestId('app-subscribe'));
    await waitFor(() => expect(goToBank).toHaveBeenCalledTimes(1));
    expect(posts(calls, '/subscriptions/web/checkout')[0]!.body).toEqual({
      planId: PLANS[0]!.id,
      paymentOption: 'freedom',
      renewalTermsVersion: '3',
      returnPath: '/en/wallet/checkout',
      acceptDoubleBilling: false,
    });
    expect(previews(calls)).toEqual([]);
  });

  it('pays a failed renewal again with the provider the subscription runs on (providerKey)', async () => {
    const other = option({ key: 'other-bank', name: 'Other bank' });
    const calls = server(planList({ paymentOptions: [other, option()] }), () =>
      overview([entitlement({ state: 'ON_HOLD', accessUntil: null, providerKey: 'freedom' })]),
    );
    renderAs(person(), <PremiumScreen />);
    const button = await screen.findByTestId('app-subscribe');
    expect(button).toHaveTextContent('Pay again, KGS 199.00 / month');
    fireEvent.click(button);
    await waitFor(() => expect(goToBank).toHaveBeenCalledTimes(1));
    expect(posts(calls, '/subscriptions/web/checkout')[0]!.body).toMatchObject({
      planId: PLANS[0]!.id,
      paymentOption: 'freedom',
    });
  });

  it('offers no other provider for paying a failed renewal again, and names an open page as the refusal', async () => {
    const other = option({ key: 'other-bank', name: 'Other bank' });
    server(
      planList({ paymentOptions: [other, option()] }),
      () => overview([entitlement({ state: 'ON_HOLD', accessUntil: null, providerKey: 'freedom' })]),
      ({ route }) => (route.includes('/subscriptions/web/checkout') ? apiError('CONFLICT', 409) : undefined),
    );
    renderAs(person(), <PremiumScreen />);
    const button = await screen.findByTestId('app-subscribe');
    // Only the provider the plan runs on can settle it: the other one is not a choice (the server answers CONFLICT).
    expect(screen.queryByRole('radio', { name: /Other bank/ })).toBeNull();
    expect(screen.queryByText(/Other bank/)).toBeNull();
    expect(screen.getByText('Payment by Freedom Pay')).toBeVisible();
    fireEvent.click(button);
    expect(
      await screen.findByText(
        'A payment page for a plan is already open: finish it or wait until it expires.',
      ),
    ).toBeVisible();
  });

  it('says a failed renewal cannot be paid again here when its provider is not offered', async () => {
    const other = option({ key: 'other-bank', name: 'Other bank' });
    const calls = server(planList({ paymentOptions: [other] }), () =>
      overview([entitlement({ state: 'ON_HOLD', accessUntil: null, providerKey: 'freedom' })]),
    );
    renderAs(person(), <PremiumScreen />);
    expect(
      await screen.findByText(/is not offered here right now, so it cannot be paid again/),
    ).toBeVisible();
    expect(screen.queryByTestId('app-subscribe')).toBeNull();
    expect(screen.queryByTestId('app-pay-again')).toBeNull();
    expect(posts(calls, '/subscriptions/web/checkout')).toEqual([]);
  });

  it('finds the plan of an entitlement by its id, not by its name', async () => {
    // Two plans with the same name: the server names the second one as the person's plan.
    const twins = [PLANS[0]!, { ...PLANS[1]!, name: PLANS[0]!.name }];
    server(planList({ items: twins }), () => overview([entitlement({ planId: twins[1]!.id })]));
    renderAs(person(), <PremiumScreen />);
    await waitFor(() => expect(screen.getByTestId('app-subscribe')).toHaveTextContent('Your plan'));
    const cards = screen.getAllByTestId('app-plan');
    expect(cards[1]).toHaveTextContent('Your plan');
    expect(cards[0]).not.toHaveTextContent('Your plan');
  });

  it.each([
    ['CONFLICT', 409, 'A payment page for a plan is already open: finish it or wait until it expires.'],
    ['PRODUCT_NOT_AVAILABLE', 409, 'Plans cannot be bought right now.'],
  ] as const)('says what a refused checkout (%s) means for a plan', async (code, status, text) => {
    server(planList(), undefined, ({ route }) =>
      route.includes('/subscriptions/web/checkout') ? apiError(code, status) : undefined,
    );
    renderAs(person(), <PremiumScreen />);
    fireEvent.click(await screen.findByTestId('app-subscribe'));
    expect(await screen.findByText(text)).toBeVisible();
    expect(goToBank).not.toHaveBeenCalled();
  });

  it('says how to get a plan on hold back and lets it be cancelled', async () => {
    server(planList(), () => overview([entitlement({ state: 'ON_HOLD', accessUntil: null })]));
    renderAs(person(), <PremiumScreen />);
    const status = await screen.findByTestId('app-premium-status');
    expect(status).toHaveTextContent('Pay for it again on this page to get it back.');
    expect(within(status).getByTestId('app-pay-again')).toBeVisible();
    fireEvent.click(within(status).getByTestId('app-cancel-renewal'));
    expect(await screen.findByTestId('app-dialog-confirm')).toHaveTextContent(
      'The paid period is already over, so the plan ends now.',
    );
  });

  it('turns a cancelled plan back on instead of selling another one beside it', async () => {
    let current = entitlement({ autoRenew: false });
    const calls = server(
      planList(),
      () => overview([current]),
      ({ route }) => {
        if (!route.includes('/resume')) return undefined;
        current = entitlement();
        return json(overview([current]));
      },
    );
    renderAs(person(), <PremiumScreen />);
    fireEvent.click((await screen.findAllByTestId('app-plan'))[1]!);
    expect(screen.queryByTestId('app-subscribe')).toBeNull();
    expect(screen.getByText(/Basic doesn't renew and ends on/)).toBeVisible();

    fireEvent.click(screen.getAllByTestId('app-plan')[0]!);
    fireEvent.click(screen.getByTestId('app-plan-resume'));
    await waitFor(() => expect(screen.getByTestId('app-subscribe')).toHaveTextContent('Your plan'));
    expect(posts(calls, '/resume')).toHaveLength(1);
    expect(posts(calls, '/subscriptions/web/checkout')).toEqual([]);
  });

  it('offers only the ways to pay that can renew a plan', async () => {
    const bank = option({ key: 'bank', name: 'Bank of the test', supportsRenewal: false });
    const calls = server(planList({ paymentOptions: [bank, option()] }));
    renderAs(person(), <PremiumScreen />);
    const button = await screen.findByTestId('app-subscribe');
    expect(screen.getByText('Payment by Freedom Pay')).toBeVisible();
    expect(screen.queryByText(/Bank of the test/)).toBeNull();
    fireEvent.click(button);
    await waitFor(() => expect(goToBank).toHaveBeenCalledTimes(1));
    expect(posts(calls, '/subscriptions/web/checkout')[0]!.body).toMatchObject({ paymentOption: 'freedom' });
  });

  it('says so instead of offering a button when no way to pay can renew a plan', async () => {
    server(planList({ paymentOptions: [option({ supportsRenewal: false })] }));
    renderAs(person(), <PremiumScreen />);
    expect(await screen.findByText(/None of the ways to pay here can renew a plan yet/)).toBeVisible();
    expect(screen.queryByTestId('app-subscribe')).toBeNull();
  });

  it('shows a failed cancellation inside its dialog', async () => {
    server(
      planList(),
      () => overview([entitlement()]),
      ({ route }) => (route.includes('/cancel') ? apiError('INVALID_STATE', 409) : undefined),
    );
    renderAs(person(), <PremiumScreen />);
    fireEvent.click(await screen.findByTestId('app-cancel-renewal'));
    const dialog = await screen.findByTestId('app-dialog-confirm');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel renewal' }));
    await waitFor(() => expect(dialog).toHaveTextContent("This isn't possible right now."));
    expect(within(dialog).getByRole('alert')).toBeVisible();
  });

  it('asks for a new quote when the old one expired, and pays the new one', async () => {
    const quotes = ['2026-12-17T09:00:00.000Z', '2026-12-17T09:11:00.000Z'];
    let checkouts = 0;
    const calls = server(
      planList(),
      () => overview([entitlement()]),
      ({ route, body }) => {
        if (route.includes('/plan-change')) return json(quote(quotes[previews(calls).length - 1]!, 399));
        if (!route.includes('/subscriptions/web/checkout')) return undefined;
        checkouts += 1;
        const { planChangeQuotedAt } = body as { planChangeQuotedAt?: string };
        return planChangeQuotedAt === quotes[1] ? json(SESSION) : apiError('CONFLICT', 409);
      },
    );
    renderAs(person(), <PremiumScreen />);
    fireEvent.click((await screen.findAllByTestId('app-plan'))[1]!);
    fireEvent.click(screen.getByTestId('app-subscribe'));
    const dialog = await screen.findByTestId('app-plan-change');
    expect(dialog).toHaveTextContent('The change starts now. You pay KGS 399.00 today.');

    fireEvent.click(within(dialog).getByRole('button', { name: PAY_399 }));
    await waitFor(() => expect(previews(calls)).toHaveLength(2));
    await waitFor(() => expect(dialog).toHaveTextContent('The amount was worked out again for this moment.'));
    expect(dialog).not.toHaveTextContent('This has changed in the meantime');

    fireEvent.click(within(dialog).getByRole('button', { name: PAY_399 }));
    await waitFor(() => expect(goToBank).toHaveBeenCalledTimes(1));
    expect(checkouts).toBe(2);
    expect(posts(calls, '/subscriptions/web/checkout')[1]!.body).toMatchObject({
      planId: PLANS[1]!.id,
      planChangeQuotedAt: quotes[1],
    });
  });
});
