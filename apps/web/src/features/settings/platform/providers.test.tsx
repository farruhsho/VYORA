import type { AdminPaymentProvider, AdminPaymentProviderList } from '@platform/contracts';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { apiError, json, stubApi } from '../../../../test/network';
import { person, renderAs } from '@/features/account/testing';
import { PaymentProviders } from './PaymentProviders';

const FREEDOM = '0192f0c1-0000-7000-8000-0000000000a7';
const FINIK = '0192f0c1-0000-7000-8000-0000000000a8';
const owner = () => person({ roles: ['owner'], permissions: ['platform.payment_provider.manage'] });

const provider = (change: Partial<AdminPaymentProvider> = {}): AdminPaymentProvider => ({
  id: FREEDOM,
  key: 'freedom-pay',
  store: 'GATEWAY',
  adapterKey: 'freedompay',
  status: 'AWAITING_CONFIGURATION',
  displayName: 'Freedom Pay',
  methods: ['VISA', 'MASTERCARD', 'ELCARD'],
  supportsThreeDs: true,
  supportsAuthCapture: false,
  supportsRefunds: true,
  supportsPartialRefunds: true,
  supportsRecurring: true,
  currencies: ['KGS'],
  settlementCurrency: null,
  settlementDays: null,
  feeBps: null,
  feeFixedMinor: null,
  contractRef: null,
  config: {},
  docsUrl: null,
  notes: null,
  lastCheckedAt: null,
  lastError: null,
  updatedAt: '2026-12-01T00:00:00.000Z',
  ...change,
});
const list = (items: AdminPaymentProvider[]): AdminPaymentProviderList => ({
  items,
  routes: [
    {
      providerId: FINIK,
      countryCode: 'KG',
      platform: 'WEB',
      productType: 'COIN_PACK',
      priority: 20,
      isEnabled: true,
      storePolicyRef: null,
    },
  ],
  adapters: [{ key: 'freedompay', name: 'Freedom Pay', configFields: ['merchantId'] }],
});

describe('PaymentProviders', () => {
  it('saves the merchant id of a provider awaiting its key without asking for another state', async () => {
    let live = provider();
    const calls = stubApi(({ route, body }) => {
      if (route.startsWith('GET')) return json(list([live]));
      live = provider({ config: (body as { config: Record<string, string> }).config });
      return json(live);
    });
    renderAs(owner(), <PaymentProviders environment="DEV" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    const dialog = await screen.findByTestId('app-edit-provider');
    expect(within(dialog).getByRole('combobox', { name: 'Status' })).toHaveValue(
      'Keep: Awaiting configuration',
    );
    fireEvent.change(within(dialog).getByLabelText('Merchant ID'), { target: { value: '554433' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByTestId('app-edit-provider')).toBeNull());
    const saves = calls.filter(({ route }) => route.startsWith('PATCH'));
    expect(saves).toHaveLength(1);
    expect(saves[0]!.body).toEqual({
      displayName: 'Freedom Pay',
      feeBps: null,
      config: { merchantId: '554433' },
    });
  });

  it('offers no test mode in production', async () => {
    stubApi(() => json(list([provider({ status: 'ACTIVE' })])));
    renderAs(owner(), <PaymentProviders environment="PRODUCTION" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    const dialog = await screen.findByTestId('app-edit-provider');
    fireEvent.click(within(dialog).getByRole('combobox', { name: 'Status' }));
    const options = within(dialog)
      .getAllByRole('option')
      .map((option) => option.textContent);
    expect(options).toEqual(['Keep: Connected', 'Connected', 'Off']);
  });

  it('says that a provider without code cannot take payments and offers only to switch it off', async () => {
    stubApi(() =>
      json(
        list([
          provider(),
          provider({
            id: FINIK,
            key: 'finik',
            adapterKey: 'finik',
            displayName: 'Finik',
            methods: ['BANK_QR'],
          }),
        ]),
      ),
    );
    renderAs(owner(), <PaymentProviders environment="DEV" />);
    const cards = await screen.findAllByTestId('app-payment-provider');
    const freedom = cards.find((card) => card.dataset.key === 'freedom-pay')!;
    const finik = cards.find((card) => card.dataset.key === 'finik')!;
    expect(within(freedom).queryByTestId('app-provider-not-built')).toBeNull();
    expect(within(finik).getByTestId('app-provider-not-built')).toHaveTextContent(
      'Not built in this version',
    );
    fireEvent.click(within(finik).getByRole('button', { name: 'Edit' }));
    const dialog = await screen.findByTestId('app-edit-provider');
    fireEvent.click(within(dialog).getByRole('combobox', { name: 'Status' }));
    const options = within(dialog)
      .getAllByRole('option')
      .map((option) => option.textContent);
    expect(options).toEqual(['Keep: Awaiting configuration', 'Off']);
  });

  it('speaks of a provider in words, with its key and its numbers behind «Подробнее» (ru)', async () => {
    const seeded = { key: 'finik', displayName: 'Finik', adapterKey: 'finik', id: FINIK };
    stubApi(() =>
      json(
        list([
          provider({
            ...seeded,
            methods: ['BANK_QR', 'STORE_ACCOUNT'],
            notes: 'Second choice, for QR payments.',
          }),
          provider({ key: 'own-bank', displayName: 'Own bank', notes: 'Звонить по будням.' }),
        ]),
      ),
    );
    renderAs(owner(), <PaymentProviders environment="DEV" />, 'ru');
    const [finik, own] = await screen.findAllByTestId('app-payment-provider');
    expect(finik).toHaveTextContent('Второй выбор: оплата по QR');
    expect(finik).not.toHaveTextContent('Second choice');
    expect(finik).toHaveTextContent('QR банка, Аккаунт магазина');
    expect(within(finik!).getByText('finik')).not.toBeVisible();
    fireEvent.click(within(finik!).getByText('Подробнее'));
    expect(within(finik!).getByText('finik')).toBeVisible();
    // A provider without words of ours keeps its own note.
    expect(own).toHaveTextContent('Звонить по будням.');
  });

  it('refuses a route whose priority was emptied instead of putting it first', async () => {
    const calls = stubApi(({ route }) =>
      route.startsWith('GET')
        ? json(list([provider({ id: FINIK, key: 'finik', displayName: 'Finik', adapterKey: 'finik' })]))
        : apiError('NOT_FOUND', 404),
    );
    renderAs(owner(), <PaymentProviders environment="DEV" />);
    const card = await screen.findByTestId('app-payment-provider');
    expect(card).toHaveTextContent('KG Web Coin packs: On');
    fireEvent.click(within(card).getByRole('button', { name: 'Routes' }));
    const dialog = await screen.findByTestId('app-edit-routes');
    const priority = within(dialog).getByLabelText('Priority');
    fireEvent.change(priority, { target: { value: ' ' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(within(dialog).getByText('A whole number from 0 to 1,000.')).toBeInTheDocument();
    expect(calls.filter(({ route }) => route.startsWith('PUT'))).toHaveLength(0);
  });
});
