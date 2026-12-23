import type { FinancePayment, FinancePaymentDetail, PermissionName } from '@platform/contracts';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { apiError, json, stubApi } from '../../../test/network';
import { person, renderAs } from '@/features/account/testing';
import { economyText } from '@/features/economy/text';
import { createFormatter } from '@/i18n/format';
import { chosenFilters } from './labels';
import { PaymentsScreen } from './PaymentsScreen';
import { RefundsScreen } from './RefundsScreen';

vi.mock('next/navigation', () => ({
  usePathname: () => '/admin/payments',
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: () => undefined }),
}));

const PAYMENT = '0192f0c1-0000-7000-8000-0000000000e1';
const FINANCE: PermissionName[] = ['finance.user_billing.read', 'finance.refund.manage'];
const staff = (permissions: PermissionName[] = FINANCE) => person({ roles: ['finance'], permissions });

const payment = (change: Partial<FinancePayment> = {}): FinancePayment => ({
  id: PAYMENT,
  user: { id: '0192f0c1-0000-7000-8000-0000000000a2', displayName: 'Bakyt', isTestAccount: false },
  provider: 'GATEWAY',
  providerKey: 'mbank',
  methodKind: null,
  kind: 'COIN_PACK',
  product: { id: '0192f0c1-0000-7000-8000-0000000000d2', sku: 'coins_550' },
  storeProductId: null,
  providerTransactionId: 'tx-12345',
  status: 'COMPLETED',
  authorizedAt: null,
  capturedAt: '2026-12-18T08:00:00.000Z',
  settlementStatus: 'PENDING',
  settledAt: null,
  gross: { amountMinor: 49_900, currency: 'KGS' },
  taxMinor: 0,
  taxBasis: 'ESTIMATED',
  feeMinor: 1_000,
  feeBasis: 'ESTIMATED',
  netMinor: 48_900,
  usdGrossMicros: null,
  usdNetMicros: null,
  quantity: 1,
  coinsCredited: 550,
  issues: [],
  environment: 'PRODUCTION',
  isTest: false,
  purchasedAt: '2026-12-18T08:00:00.000Z',
  ...change,
});
const detail = (): FinancePaymentDetail => ({
  ...payment(),
  verifiedAt: '2026-12-18T08:00:01.000Z',
  acknowledgedAt: null,
  consumedAt: null,
  storefrontCountry: 'KG',
  fxRateUsd: null,
  fxRateDate: null,
  withdrawalWaiverAt: null,
  subscriptionId: null,
  creditOperationId: null,
  lot: null,
  refunds: [],
  threeDsStatus: null,
  settlementId: null,
  events: [
    {
      type: 'CAPTURED',
      providerStatus: null,
      amount: null,
      actorType: 'SYSTEM',
      occurredAt: '2026-12-18T08:00:00.000Z',
    },
  ],
});

describe('PaymentsScreen', () => {
  it('says plainly that there are no payments yet, and asks the server without test rows', async () => {
    const calls = stubApi(({ route }) =>
      route.startsWith('GET /api/v1/admin/payments')
        ? json({ items: [], nextCursor: null })
        : apiError('NOT_FOUND', 404),
    );
    renderAs(staff(), <PaymentsScreen />);
    expect(await screen.findByText('No payments yet')).toBeInTheDocument();
    expect(calls[0]!.route).toContain('includeTest=false');
  });

  it('refunds exactly what the server previewed, with a reason and one idempotency key', async () => {
    const calls = stubApi(({ route }) => {
      if (route === `GET /api/v1/admin/payments/${PAYMENT}/refund-preview`) {
        return json({
          payment: payment(),
          eligibility: 'AUTOMATIC',
          amount: { amountMinor: 49_900, currency: 'KGS' },
          needsApproval: false,
          clawback: { total: 550, fromPurchase: 550, fromOtherCoins: 0, becomesDebt: 0 },
          endsPremium: false,
          recentRefunds: 0,
          previewToken: 'token-1',
          expiresAt: '2026-12-18T09:00:00.000Z',
        });
      }
      if (route === `GET /api/v1/admin/payments/${PAYMENT}`) return json(detail());
      if (route.startsWith('GET /api/v1/admin/payments'))
        return json({ items: [payment()], nextCursor: null });
      if (route === `POST /api/v1/admin/payments/${PAYMENT}/refunds`)
        return json({
          outcome: 'PENDING_APPROVAL',
          approvalId: PAYMENT,
          expiresAt: '2026-12-19T00:00:00.000Z',
        });
      return apiError('NOT_FOUND', 404);
    });
    renderAs(staff(), <PaymentsScreen />);
    fireEvent.click(await screen.findByRole('button', { name: /Bakyt/ }));
    const sheet = await screen.findByTestId('app-payment-detail');
    expect(await within(sheet).findByText('Captured')).toBeInTheDocument();
    // Without finance.reconciliation.manage there is no check at the provider.
    expect(within(sheet).queryByRole('button', { name: 'Check at the provider' })).toBeNull();
    fireEvent.click(within(sheet).getByRole('button', { name: 'Refund' }));

    const dialog = await screen.findByTestId('app-refund-dialog');
    expect(await within(dialog).findByTestId('app-refund-preview')).toHaveTextContent('Take back 550 coins');
    const confirm = within(dialog).getByRole('button', { name: /^Refund .*499/ });
    fireEvent.click(confirm);
    expect(calls.some(({ route }) => route.startsWith('POST'))).toBe(false);
    fireEvent.change(within(dialog).getByLabelText('Explain the refund'), {
      target: { value: 'Charged twice by the bank' },
    });
    fireEvent.click(confirm);
    await waitFor(() => expect(calls.some(({ route }) => route.startsWith('POST'))).toBe(true));
    const post = calls.find(({ route }) => route.startsWith('POST'))!;
    expect(post.body).toEqual({
      previewToken: 'token-1',
      reasonCode: 'SUPPORT_COMPENSATION',
      reasonText: 'Charged twice by the bank',
    });
    expect(post.headers.get('Idempotency-Key')).toBeTruthy();
  });
});

const OTHER = '0192f0c1-0000-7000-8000-0000000000e2';
const preview = (token: string, amountMinor: number) => ({
  payment: payment(),
  eligibility: 'AUTOMATIC',
  amount: { amountMinor, currency: 'KGS' },
  needsApproval: false,
  clawback: { total: 550, fromPurchase: 550, fromOtherCoins: 0, becomesDebt: 0 },
  endsPremium: false,
  recentRefunds: 0,
  previewToken: token,
  expiresAt: '2026-12-18T09:00:00.000Z',
});

describe('PaymentsScreen, stale and estimated figures', () => {
  it('previews again after CONFLICT and sends the new token as a new request', async () => {
    let previews = 0;
    const calls = stubApi(({ route }) => {
      if (route === `GET /api/v1/admin/payments/${PAYMENT}/refund-preview`) {
        previews += 1;
        return json(previews === 1 ? preview('token-1', 49_900) : preview('token-2', 30_000));
      }
      if (route === `GET /api/v1/admin/payments/${PAYMENT}`) return json(detail());
      if (route.startsWith('GET /api/v1/admin/payments'))
        return json({ items: [payment()], nextCursor: null });
      if (route === `POST /api/v1/admin/payments/${PAYMENT}/refunds`) {
        const posts = calls.filter((call) => call.route.startsWith('POST')).length;
        return posts === 1
          ? apiError('CONFLICT', 409)
          : json({ outcome: 'PENDING_APPROVAL', approvalId: PAYMENT, expiresAt: '2026-12-19T00:00:00.000Z' });
      }
      return apiError('NOT_FOUND', 404);
    });
    renderAs(staff(), <PaymentsScreen />);
    fireEvent.click(await screen.findByRole('button', { name: /Bakyt/ }));
    const sheet = await screen.findByTestId('app-payment-detail');
    fireEvent.click(await within(sheet).findByRole('button', { name: 'Refund' }));
    const dialog = await screen.findByTestId('app-refund-dialog');
    await within(dialog).findByTestId('app-refund-preview');
    fireEvent.change(within(dialog).getByLabelText('Explain the refund'), {
      target: { value: 'Charged twice by the bank' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: /^Refund .*499/ }));
    expect(await within(dialog).findByText(/The new figures are below/)).toBeInTheDocument();
    const retry = await within(dialog).findByRole('button', { name: /^Refund .*300/ });
    await waitFor(() => expect(retry).toBeEnabled());
    fireEvent.click(retry);
    await waitFor(() => expect(calls.filter(({ route }) => route.startsWith('POST'))).toHaveLength(2));
    const [first, second] = calls.filter(({ route }) => route.startsWith('POST'));
    expect((second!.body as { previewToken: string }).previewToken).toBe('token-2');
    expect(second!.headers.get('Idempotency-Key')).not.toBe(first!.headers.get('Idempotency-Key'));
  });

  it('marks estimated tax, fee and net, and keeps a failed check on its own payment', async () => {
    const other = { ...payment({ id: OTHER, user: { ...payment().user, displayName: 'Aisha' } }) };
    stubApi(({ route }) => {
      if (route === `POST /api/v1/admin/payments/${PAYMENT}/verify`)
        return apiError('PURCHASE_NOT_VERIFIED', 409);
      if (route === `GET /api/v1/admin/payments/${PAYMENT}`) return json(detail());
      if (route === `GET /api/v1/admin/payments/${OTHER}`)
        return json({ ...detail(), ...other, feeBasis: 'MEASURED', taxBasis: 'MEASURED' });
      if (route.startsWith('GET /api/v1/admin/payments'))
        return json({ items: [payment(), other], nextCursor: null });
      return apiError('NOT_FOUND', 404);
    });
    renderAs(staff([...FINANCE, 'finance.reconciliation.manage']), <PaymentsScreen />);
    fireEvent.click(await screen.findByRole('button', { name: /Bakyt/ }));
    let sheet = await screen.findByTestId('app-payment-detail');
    expect(await within(sheet).findAllByText(/\(estimated\)/, { selector: 'dd' })).toHaveLength(3);
    expect(within(sheet).getByTestId('app-payment-estimated')).toBeInTheDocument();
    fireEvent.click(within(sheet).getByRole('button', { name: 'Check at the provider' }));
    expect(await within(sheet).findByText(/couldn't verify/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Aisha/ }));
    await waitFor(() => expect(screen.getByTestId('app-payment-detail')).toHaveTextContent('Aisha'));
    sheet = screen.getByTestId('app-payment-detail');
    expect(within(sheet).queryByText(/couldn't verify/)).toBeNull();
    expect(within(sheet).queryByTestId('app-payment-estimated')).toBeNull();
    expect(within(sheet).queryByText(/\(estimated\)/)).toBeNull();
  });
});

describe('RefundsScreen', () => {
  it('shows an honest empty state', async () => {
    stubApi(({ route }) =>
      route.startsWith('GET /api/v1/admin/refunds')
        ? json({ items: [], nextCursor: null })
        : apiError('NOT_FOUND', 404),
    );
    renderAs(staff(['finance.user_billing.read']), <RefundsScreen />);
    expect(await screen.findByText('No refunds yet')).toBeInTheDocument();
  });

  it('keeps what a refund does in sight, and the filters in one line that names test records', async () => {
    stubApi(() => json({ items: [], nextCursor: null }));
    renderAs(staff(['finance.user_billing.read']), <RefundsScreen />, 'ru');
    expect(screen.getByText('Возвраты и споры всех магазинов. Монеты по каждому уже списаны.')).toBeVisible();
    const line = screen.getByRole('button', { name: 'Фильтры: за всё время · без тестовых' });
    fireEvent.click(line);
    expect(screen.getByLabelText('Показывать тестовые записи')).toBeVisible();
    expect(await screen.findByRole('heading', { name: 'Возвратов пока нет' })).toBeInTheDocument();
  });
});

describe('chosenFilters', () => {
  const words = (
    values: Partial<{ from: string; to: string; test: string }>,
    others: (string | false)[] = [],
  ) =>
    chosenFilters(
      economyText('ru'),
      createFormatter('ru'),
      { from: '', to: '', test: '', ...values },
      others,
    ).join(' · ');

  it('names everything that changes the totals', () => {
    expect(words({})).toBe('за всё время · без тестовых');
    expect(words({ from: '2026-12-01', to: '2026-12-20', test: '1' }, ['Оплачен', false])).toMatch(
      /^с 1 дек.* по 20 дек.* · Оплачен · с тестовыми$/,
    );
    expect(words({ to: 'nonsense' })).toBe('за всё время · без тестовых');
  });
});
