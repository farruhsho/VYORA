import type {
  FinanceExpenseRecord,
  FinanceOwnerOverview,
  FinanceReconciliationItem,
  PermissionName,
} from '@platform/contracts';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { apiError, json, stubApi } from '../../../test/network';
import { person, renderAs } from '@/features/account/testing';
import { InsightsHome } from '@/features/insights/InsightsHome';
import { Expenses } from './Expenses';
import { OwnerOverview } from './OwnerOverview';
import { Reconciliation } from './Reconciliation';

vi.mock('next/navigation', () => ({
  usePathname: () => '/admin',
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: () => undefined }),
}));

const ITEM = '0192f0c1-0000-7000-8000-0000000000f1';
const EXPENSE = '0192f0c1-0000-7000-8000-0000000000f2';
const staff = (permissions: PermissionName[]) => person({ roles: ['finance'], permissions });

const income = (net: number) => ({ grossMicrosUsd: net + 1_000_000, netMicrosUsd: net });
const overview = (): FinanceOwnerOverview => ({
  meta: {
    from: '2026-12-14',
    to: '2026-12-20',
    timeZone: 'Asia/Bishkek',
    includesTest: false,
    generatedAt: '2026-12-20T12:00:00.000Z',
    dataUntil: '2026-12-20T12:00:00.000Z',
    money: 'SHOWN',
  },
  confirmedByPeriod: {
    today: income(4_420_000),
    yesterday: income(0),
    thisWeek: income(12_345_678),
    thisMonth: income(12_345_678),
    thisYear: income(12_345_678),
  },
  confirmed: {
    sales: {
      grossMicrosUsd: 20_000_000,
      taxesMicrosUsd: 2_000_000,
      feesMicrosUsd: 500_000,
      refundsMicrosUsd: 1_000_000,
      chargebacksMicrosUsd: 0,
      netMicrosUsd: 16_500_000,
    },
    sources: [
      { source: 'COINS', netMicrosUsd: 16_500_000, status: 'OK' },
      { source: 'REWARDED_ADS', netMicrosUsd: null, status: 'AWAITING_CONFIGURATION' },
    ],
    pendingSettlementMicrosUsd: 16_500_000,
    settledMicrosUsd: 0,
    expenses: { aiProduction: 0, storageAndDelivery: 0, marketing: 0, operating: 0 },
    operatingProfitMicrosUsd: null,
    cashIn: null,
    cashOut: null,
  },
  estimated: {
    advertising: { amountMicrosUsd: 900_000, basis: 'ESTIMATED', method: 'Network estimate, not finalized' },
    rewardedAdvertising: null,
    advertisingStatus: 'PARTIAL',
    openExpenses: null,
    taxLiability: null,
    operatingProfit: null,
  },
  attention: [
    { kind: 'RECONCILIATION_ITEMS', count: 2, path: '/admin/finance/reconciliation' },
    { kind: 'PENDING_APPROVALS', count: 0, path: '/admin/approvals' },
  ],
});

describe('OwnerOverview', () => {
  it('shows the figures of the server, keeps estimates apart and names a missing source instead of a zero', async () => {
    const calls = stubApi(({ route }) => {
      if (route.startsWith('GET /api/v1/admin/finance/overview')) return json(overview());
      if (route.startsWith('GET /api/v1/admin/finance/wallet-health')) return apiError('FORBIDDEN', 403);
      return apiError('NOT_FOUND', 404);
    });
    renderAs(staff(['finance.report.read']), <OwnerOverview />);
    const period = await screen.findByTestId('app-period-periodToday');
    expect(period).toHaveTextContent('4.42');
    expect(screen.getByTestId('app-sales-net')).toHaveTextContent('16.50');
    const estimated = screen.getByTestId('app-estimated');
    expect(within(estimated).getByText('Tax liability').closest('div')).toHaveTextContent(
      'No data yet: tax rates',
    );
    expect(estimated).toHaveTextContent('0.90');
    // Only work that waits is listed.
    expect(screen.getByRole('link', { name: /2/ })).toHaveAttribute('href', '/admin/finance/reconciliation');
    expect(calls.find(({ route }) => route.includes('/finance/overview'))!.route).toContain(
      'includeTest=false',
    );
  });

  const failed = {
    id: 'DEAD_LETTERS',
    kind: 'DEAD_LETTERS',
    severity: 'P1',
    count: 4,
    message: '4 jobs failed',
    since: '2026-12-20T10:00:00.000Z',
    path: '/admin/system/health',
  };
  const homeOf = (attention: object[], alerts: () => Response) => {
    stubApi(({ route }) => {
      if (route.startsWith('GET /api/v1/admin/finance/overview')) return json({ ...overview(), attention });
      if (route.startsWith('GET /api/v1/admin/analytics/alerts')) return alerts();
      return undefined;
    });
    renderAs(
      staff(['finance.report.read', 'analytics.platform.read']),
      <>
        <OwnerOverview />
        <InsightsHome standalone={false} />
      </>,
      'ru',
    );
  };

  it('puts what waits for a decision and what failed into one block', async () => {
    homeOf(overview().attention, () => json({ items: [failed] }));
    expect(await screen.findByText('4 фоновые задачи окончательно не выполнены')).toBeVisible();
    expect(await screen.findByRole('link', { name: /2$/ })).toHaveAttribute(
      'href',
      '/admin/finance/reconciliation',
    );
    expect(screen.getAllByRole('heading', { name: 'Требует внимания' })).toHaveLength(1);
    expect(screen.queryByText('Сейчас ничего.')).toBeNull();
  });

  it('says «nothing» only when both lists are empty', async () => {
    homeOf([], () => json({ items: [] }));
    expect(await screen.findByText('Сейчас ничего.')).toBeVisible();
    expect(screen.getAllByRole('heading', { name: 'Требует внимания' })).toHaveLength(1);
  });

  it('does not say «nothing» when the problems cannot be read', async () => {
    homeOf([], () => apiError('INTERNAL_ERROR', 500));
    await screen.findByTestId('app-owner-overview');
    expect(await screen.findByTestId('app-attention')).toHaveTextContent('Не удалось загрузить');
    expect(screen.queryByText('Сейчас ничего.')).toBeNull();
  });

  const serve = () =>
    stubApi(({ route }) =>
      route.startsWith('GET /api/v1/admin/finance/overview')
        ? json(overview())
        : apiError(route.includes('wallet-health') ? 'FORBIDDEN' : 'NOT_FOUND', 403),
    );

  it('says «Факт» once at the heading, and keeps the detail one press away', async () => {
    serve();
    renderAs(staff(['finance.report.read']), <OwnerOverview />, 'ru');
    expect(await screen.findByTestId('app-period-periodToday')).toBeVisible();
    expect(screen.getAllByText('Факт')).toHaveLength(1);
    expect(screen.getByText('Факт').closest('section')).toContainElement(
      screen.getByRole('heading', { name: 'Подтверждено' }),
    );
    const more = screen.getByTestId('app-overview-more') as HTMLDetailsElement;
    expect(within(more).getByText(/^Подробнее: продажи/)).toBeVisible();
    expect(screen.getByTestId('app-sales-net')).not.toBeVisible();
    more.open = true;
    expect(screen.getByTestId('app-sales-net')).toBeVisible();
    // Estimates stay under their own heading.
    expect(screen.getByTestId('app-estimated').closest('section')).toContainElement(
      screen.getByRole('heading', { name: 'Оценка' }),
    );
  });

  it('says what to do about an unknown profit, and keeps the exact period behind the «?»', async () => {
    serve();
    renderAs(staff(['finance.report.read']), <OwnerOverview />, 'ru');
    const page = await screen.findByTestId('app-owner-overview');
    expect(page).toHaveTextContent('Пока неизвестна: сначала запишите расходы');
    expect(within(page).getByRole('link', { name: 'Записать расходы' })).toHaveAttribute(
      'href',
      '/admin/finance/expenses',
    );
    expect(document.body).not.toHaveTextContent('Asia/Bishkek');
    fireEvent.click(screen.getAllByTestId('app-help')[0]!);
    expect(screen.getByTestId('app-help-text')).toHaveTextContent('время: Бишкек');
  });

  it('says that the shooting bill is not entered, instead of a zero on a day with paid takes', async () => {
    stubApi(({ route }) => {
      if (route.startsWith('GET /api/v1/admin/finance/overview')) return json(overview());
      if (route.startsWith('GET /api/v1/ai/budgets')) {
        return json({ items: [{ scope: 'PLATFORM_MONTHLY', spentMicrosUsd: 15_450_000 }], nextCursor: null });
      }
      return undefined;
    });
    renderAs(staff(['finance.report.read', 'ai.budget.read']), <OwnerOverview />);
    const card = await screen.findByTestId('app-cost-ai');
    await waitFor(() => expect(card).toHaveTextContent('The shooting bill is not entered yet'));
    expect(card).toHaveTextContent('Counted by the shooting limit this month: USD 15.45');
    expect(card).not.toHaveTextContent('0.00');
  });

  it('shows the filters as one line that opens', async () => {
    serve();
    renderAs(staff(['finance.report.read']), <OwnerOverview />, 'ru');
    const line = screen.getByRole('button', { name: 'Фильтры: 7 дней · все страны' });
    expect(line).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('combobox', { name: 'Страна' })).toBeNull();
    fireEvent.click(line);
    expect(line).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('combobox', { name: 'Страна' })).toBeVisible();
    expect(screen.getByLabelText('Включить тестовые данные')).toBeVisible();
    expect(await screen.findByTestId('app-owner-overview')).toBeInTheDocument();
  });

  it('asks for the password again when the server wants a fresh confirmation', async () => {
    stubApi(({ route }) => {
      if (route.startsWith('GET /api/v1/admin/finance/overview')) return apiError('REAUTH_REQUIRED', 403);
      if (route.startsWith('GET /api/v1/admin/finance/wallet-health')) return apiError('FORBIDDEN', 403);
      return apiError('NOT_FOUND', 404);
    });
    renderAs(staff(['finance.report.read']), <OwnerOverview />);
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(screen.queryByTestId('app-owner-overview')).toBeNull();
  });
});

const item = (change: Partial<FinanceReconciliationItem> = {}): FinanceReconciliationItem =>
  ({
    id: ITEM,
    runId: '0192f0c1-0000-7000-8000-0000000000f3',
    kind: 'GATEWAY_PAYMENTS',
    entityType: 'payment',
    entityId: '0192f0c1-0000-7000-8000-0000000000e1',
    providerReference: null,
    issue: 'AMOUNT_MISMATCH',
    expected: { amountMinor: 49_900 },
    actual: { amountMinor: 50_400 },
    differenceMinor: 500,
    currency: 'KGS',
    status: 'OPEN',
    resolution: null,
    resolvedBy: null,
    resolvedAt: null,
    lastSeenAt: '2026-12-20T10:00:00.000Z',
    ...change,
  }) satisfies FinanceReconciliationItem;

describe('Reconciliation', () => {
  it('closes a difference only with an explanation, and sends the chosen outcome', async () => {
    const calls = stubApi(({ route }) => {
      if (route.startsWith('GET /api/v1/admin/finance/reconciliation-items'))
        return json({ items: [item()], nextCursor: null });
      if (route.startsWith('GET /api/v1/admin/finance/wallet-health')) return apiError('FORBIDDEN', 403);
      if (route === `POST /api/v1/admin/finance/reconciliation-items/${ITEM}/resolve`)
        return json(item({ status: 'ACCEPTED', resolution: 'The bank added a surcharge' }));
      return apiError('NOT_FOUND', 404);
    });
    renderAs(staff(['finance.reconciliation.manage', 'finance.operations.read']), <Reconciliation />);
    fireEvent.click(await screen.findByRole('button', { name: /Amount|amount/ }));
    const dialog = await screen.findByTestId('app-reconciliation-item');
    fireEvent.click(within(dialog).getByLabelText('Accepted as it is'));
    const close = within(dialog).getByRole('button', { name: 'Close the difference' });
    fireEvent.click(close);
    expect(calls.some(({ route }) => route.startsWith('POST'))).toBe(false);
    fireEvent.change(within(dialog).getByTestId('app-resolution'), {
      target: { value: 'The bank added a surcharge' },
    });
    fireEvent.click(close);
    await waitFor(() => expect(calls.some(({ route }) => route.startsWith('POST'))).toBe(true));
    expect(calls.find(({ route }) => route.startsWith('POST'))!.body).toEqual({
      status: 'ACCEPTED',
      resolution: 'The bank added a surcharge',
    });
  });
});

const record = (): FinanceExpenseRecord =>
  ({
    id: EXPENSE,
    category: 'STORAGE',
    vendor: 'Hetzner',
    description: null,
    incurredOn: '2026-12-01',
    amount: { amountMinor: 120_000, currency: 'EUR' },
    usdMicros: 1_251_000_000,
    periodStart: null,
    periodEnd: null,
    projectId: null,
    seriesId: null,
    episodeId: null,
    countryCode: null,
    languageCode: null,
    documentAssetId: null,
    basis: 'MEASURED',
    source: 'MANUAL',
    invoiceRef: null,
    reversesId: null,
    reversedById: null,
    createdBy: null,
    isTest: false,
    createdAt: '2026-12-02T08:00:00.000Z',
  }) satisfies FinanceExpenseRecord;

describe('Expenses', () => {
  it('names the 30 days the server counts when no date is chosen', async () => {
    stubApi(() => undefined);
    renderAs(staff(['finance.report.read']), <Expenses />);
    expect(await screen.findByTestId('app-report-filters')).toHaveTextContent('30 days');
  });

  it('cancels a record with a compensating row, a reason and an idempotency key', async () => {
    const calls = stubApi(({ route }) => {
      if (route.startsWith('GET /api/v1/admin/finance/expense-records'))
        return json({ items: [record()], nextCursor: null });
      if (route === `POST /api/v1/admin/finance/expense-records/${EXPENSE}/reverse`)
        return json({ ...record(), id: ITEM, reversesId: EXPENSE });
      return apiError('NOT_FOUND', 404);
    });
    renderAs(staff(['finance.operations.read', 'finance.expense.record']), <Expenses />);
    expect(await screen.findAllByText('Hetzner')).not.toHaveLength(0);
    // Without finance.report.read the report is not asked for.
    expect(calls.some(({ route }) => route.includes('/finance/expenses'))).toBe(false);
    fireEvent.click(screen.getAllByRole('button', { name: 'Cancel' })[0]!);
    const dialog = await screen.findByTestId('app-expense-reverse');
    const confirm = within(dialog).getByRole('button', { name: 'Book the cancellation' });
    fireEvent.click(confirm);
    expect(calls.some(({ route }) => route.startsWith('POST'))).toBe(false);
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'Booked twice by mistake' } });
    fireEvent.click(confirm);
    await waitFor(() => expect(calls.some(({ route }) => route.startsWith('POST'))).toBe(true));
    const post = calls.find(({ route }) => route.startsWith('POST'))!;
    expect(post.body).toEqual({ reasonText: 'Booked twice by mistake' });
    expect(post.headers.get('Idempotency-Key')).toBeTruthy();
  });
});
