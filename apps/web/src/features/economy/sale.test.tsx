import type {
  AdminPaymentProviderList,
  AdminPlan,
  AdminPricePoint,
  AdminProduct,
  PermissionName,
} from '@platform/contracts';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { apiError, json, stubApi } from '../../../test/network';
import { person, renderAs } from '@/features/account/testing';
import { CoinPacks } from './CoinPacks';
import { PlansScreen } from './PlansScreen';

const OWNER_PERMISSIONS: PermissionName[] = [
  'economy.config.read',
  'economy.config.edit',
  'economy.price.edit',
  'platform.payment_provider.manage',
];
const owner = (permissions = OWNER_PERMISSIONS) => person({ roles: ['owner'], permissions });
const PLAN = '0192f0c1-0000-7000-8000-0000000000c1';
const PRODUCT = '0192f0c1-0000-7000-8000-0000000000d1';
const GOOGLE = '0192f0c1-0000-7000-8000-0000000000e1';

const price = (change: Partial<AdminPricePoint> = {}): AdminPricePoint => ({
  id: '0192f0c1-0000-7000-8000-0000000000f1',
  store: 'GATEWAY',
  countryCode: 'KG',
  price: { amountMinor: 49_900, currency: 'KGS' },
  compareAt: null,
  taxInclusive: true,
  effectiveFrom: '2026-12-01T00:00:00.000Z',
  effectiveTo: null,
  isActive: true,
  ...change,
});
const product = (change: Partial<AdminProduct> = {}): AdminProduct => ({
  id: PRODUCT,
  sku: 'premium_monthly',
  type: 'SUBSCRIPTION',
  coins: null,
  displayBonusCoins: null,
  isFirstPurchaseOffer: false,
  planId: PLAN,
  isActive: false,
  sortOrder: 103,
  countryCodes: [],
  storeSkus: [],
  prices: [],
  parity: { isOk: false, missingStores: ['APPLE', 'GOOGLE'] },
  ...change,
});
const plan = (change: Partial<AdminPlan> = {}): AdminPlan => ({
  id: PLAN,
  code: 'premium_monthly',
  tier: 'PREMIUM',
  planGroup: 'main',
  period: 'MONTHLY',
  periodDays: null,
  isAutoRenewing: true,
  trialDays: 0,
  graceDays: 3,
  benefits: {
    contentAccess: 'ALL',
    adExperience: 'AD_FREE',
    earlyAccess: true,
    maxQualityHeight: 1080,
    maxStreams: 2,
    maxDevices: 5,
    downloadsAllowed: false,
    monthlyBonusCoins: 0,
  },
  contentItems: [],
  isActive: false,
  sortOrder: 3,
  translations: [{ languageCode: 'en-US', name: 'Premium', description: null, extraBenefits: [] }],
  products: [],
  activeSubscribers: 0,
  ...change,
});
/** Google Play with its seeded routes; `on` switches the coin pack route of Android on. */
const providers = (on: boolean): AdminPaymentProviderList => ({
  items: [
    {
      id: GOOGLE,
      key: 'google-play',
      store: 'GOOGLE',
      adapterKey: 'google-play',
      status: 'AWAITING_CONFIGURATION',
      displayName: 'Google Play',
      methods: ['STORE_ACCOUNT'],
      supportsThreeDs: false,
      supportsAuthCapture: false,
      supportsRefunds: false,
      supportsPartialRefunds: false,
      supportsRecurring: true,
      currencies: [],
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
    },
  ],
  routes: [
    {
      providerId: GOOGLE,
      countryCode: null,
      platform: 'ANDROID',
      productType: 'COIN_PACK',
      priority: 10,
      isEnabled: on,
      storePolicyRef: null,
    },
  ],
  adapters: [],
});

const dialog = (testId: string) => screen.findByTestId(testId);

describe('PlansScreen, the sale of a plan (B-10)', () => {
  it('adds the product of a plan, prices it in som, puts it on sale and then the plan', async () => {
    let live = plan();
    const calls = stubApi(({ route, body }) => {
      if (route === 'GET /api/v1/admin/plans') return json({ items: [live] });
      if (route === 'GET /api/v1/admin/payment-providers') return json(providers(false));
      if (route === 'POST /api/v1/admin/products') {
        const created = product({ sku: (body as { sku: string }).sku });
        live = plan({ products: [created] });
        return json(created, 201);
      }
      if (route === `POST /api/v1/admin/products/${PRODUCT}/prices`) {
        const added = price({
          price: { amountMinor: (body as { amountMinor: number }).amountMinor, currency: 'KGS' },
        });
        live = plan({ products: [product({ prices: [added] })] });
        return json(added, 201);
      }
      if (route === `PATCH /api/v1/admin/products/${PRODUCT}`) {
        const on = product({ prices: live.products[0]!.prices, isActive: true });
        live = plan({ products: [on] });
        return json(on);
      }
      if (route === `PATCH /api/v1/admin/plans/${PLAN}`) {
        live = plan({ ...live, isActive: (body as { isActive: boolean }).isActive });
        return json(live);
      }
      return apiError('NOT_FOUND', 404);
    });
    renderAs(owner(), <PlansScreen />);

    const row = await screen.findByTestId('app-plan-row');
    expect(within(row).getByTestId('app-plan-readiness')).toHaveTextContent(
      'A paid plan goes on sale only after its product',
    );
    fireEvent.click(within(row).getByRole('button', { name: 'Add a product for sale to Premium' }));
    const create = await dialog('app-new-plan-product');
    expect(within(create).getByLabelText('SKU')).toHaveValue('premium_monthly');
    fireEvent.click(within(create).getByRole('button', { name: 'Add a product for sale' }));

    const sale = await screen.findByTestId('app-sale-state');
    expect(sale).toHaveTextContent('Cannot go on sale yet');
    expect(sale).toHaveTextContent('Add a web price first.');
    fireEvent.click(screen.getByRole('button', { name: 'Add a web price to Premium (premium_monthly)' }));
    const pricing = await dialog('app-new-price');
    expect(within(pricing).getByLabelText('Currency')).toHaveValue('KGS');
    fireEvent.change(within(pricing).getByLabelText('Amount'), { target: { value: '499' } });
    fireEvent.click(within(pricing).getByRole('button', { name: 'Add web price' }));

    await waitFor(() =>
      expect(screen.getByTestId('app-sale-state')).toHaveTextContent('Ready to go on sale'),
    );
    expect(screen.getByTestId('app-web-price')).toHaveTextContent('499');
    fireEvent.click(screen.getByRole('button', { name: 'Put Premium (premium_monthly) on sale' }));
    const toggle = await dialog('app-toggle-product');
    fireEvent.click(within(toggle).getByRole('button', { name: 'Put on sale' }));
    await waitFor(() => expect(screen.queryByTestId('app-sale-state')).toBeNull());
    expect(screen.getByTestId('app-plan-readiness')).toHaveTextContent(
      'Its product is on sale: switch the plan on with Edit.',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Edit Premium' }));
    const edit = await dialog('app-plan-dialog');
    fireEvent.click(within(edit).getByRole('switch', { name: /On sale/ }));
    fireEvent.click(within(edit).getByRole('button', { name: 'Save plan' }));
    await waitFor(() => expect(screen.queryByTestId('app-plan-readiness')).toBeNull());

    const writes = calls.filter(({ route }) => !route.startsWith('GET'));
    expect(writes.map(({ route }) => route)).toEqual([
      'POST /api/v1/admin/products',
      `POST /api/v1/admin/products/${PRODUCT}/prices`,
      `PATCH /api/v1/admin/products/${PRODUCT}`,
      `PATCH /api/v1/admin/plans/${PLAN}`,
    ]);
    expect(writes[0]!.body).toEqual({
      type: 'SUBSCRIPTION',
      sku: 'premium_monthly',
      planId: PLAN,
      sortOrder: 103,
      countryCodes: [],
    });
    expect(writes[1]!.body).toMatchObject({
      store: 'GATEWAY',
      countryCode: null,
      amountMinor: 49_900,
      currency: 'KGS',
    });
    expect(writes[2]!.body).toEqual({ isActive: true });
    expect(writes[3]!.body).toMatchObject({ isActive: true });
  });

  it('does not send a paid plan on sale while its product is off sale, and says why', async () => {
    const calls = stubApi(({ route }) => {
      if (route === 'GET /api/v1/admin/plans') return json({ items: [plan({ products: [product()] })] });
      if (route === 'GET /api/v1/admin/payment-providers') return json(providers(false));
      return apiError('PRODUCT_NOT_AVAILABLE', 409);
    });
    renderAs(owner(), <PlansScreen />);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit Premium' }));
    const edit = await dialog('app-plan-dialog');
    fireEvent.click(within(edit).getByRole('switch', { name: /On sale/ }));
    expect(edit).toHaveTextContent('A paid plan goes on sale only after its product');
    fireEvent.click(within(edit).getByRole('button', { name: 'Save plan' }));
    expect(calls.filter(({ route }) => route.startsWith('PATCH'))).toHaveLength(0);
  });

  it('saves the names of a plan under the language codes that the platform knows', async () => {
    const calls = stubApi(({ route }) => {
      if (route === 'GET /api/v1/admin/plans') return json({ items: [plan({ products: [product()] })] });
      if (route === 'GET /api/v1/admin/payment-providers') return json(providers(false));
      if (route === `PATCH /api/v1/admin/plans/${PLAN}`) return json(plan());
      return apiError('NOT_FOUND', 404);
    });
    renderAs(owner(), <PlansScreen />);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit Premium' }));
    const edit = await dialog('app-plan-dialog');
    const russian = within(within(edit).getByRole('group', { name: 'Russian' }));
    fireEvent.change(russian.getByLabelText(/^Name/), { target: { value: 'Премиум' } });
    fireEvent.click(within(edit).getByRole('button', { name: 'Save plan' }));
    const saved = () => calls.filter(({ route }) => route.startsWith('PATCH'));
    await waitFor(() => expect(saved()).toHaveLength(1));
    // A bare «en» is refused by the API: it is not one of the languages.
    expect((saved()[0]!.body as { translations: unknown }).translations).toEqual([
      { languageCode: 'en-US', name: 'Premium', description: null, extraBenefits: [] },
      { languageCode: 'ru', name: 'Премиум', description: null, extraBenefits: [] },
    ]);
  });

  it('names a plan without a typed name by its tier and period, and sums up what is off sale once', async () => {
    stubApi(({ route }) =>
      route === 'GET /api/v1/admin/plans'
        ? json({ items: [plan({ translations: [], products: [product()] })] })
        : apiError('NOT_FOUND', 404),
    );
    renderAs(owner(['economy.config.read', 'economy.price.edit']), <PlansScreen />);
    const row = await screen.findByTestId('app-plan-row');
    expect(row).toHaveTextContent('Premium · Month');
    expect(screen.getByTestId('app-off-sale-summary')).toHaveTextContent('Not on sale: 1 of 1');
    expect(screen.getAllByTestId('app-off-sale-summary')).toHaveLength(1);
  });

  it('names the plan of a subscriber as the plans list does, never by its code', async () => {
    stubApi(({ route }) => {
      if (route === 'GET /api/v1/admin/plans') return json({ items: [plan({ translations: [] })] });
      if (route.startsWith('GET /api/v1/admin/subscriptions'))
        return json({
          items: [
            {
              id: '0192f0c1-0000-7000-8000-0000000000b9',
              user: {
                id: '0192f0c1-0000-7000-8000-0000000000a2',
                displayName: 'Bakyt',
                isTestAccount: false,
              },
              plan: { id: PLAN, code: 'premium_monthly' },
              provider: 'GOOGLE_PLAY',
              providerKey: '',
              storeProductId: 'premium_monthly',
              nextChargeAt: null,
              status: 'ACTIVE',
              autoRenew: true,
              currentPeriodStart: '2026-12-21T00:00:00.000Z',
              currentPeriodEnd: '2027-01-21T00:00:00.000Z',
              graceUntil: null,
              holdUntil: null,
              pausedUntil: null,
              trialEndsAt: null,
              isTrial: false,
              cancelReason: null,
              environment: 'PRODUCTION',
              isTest: false,
              lastSyncedAt: null,
              createdAt: '2026-12-21T00:00:00.000Z',
            },
          ],
          nextCursor: null,
        });
      return apiError('NOT_FOUND', 404);
    });
    renderAs(owner(['economy.config.read', 'finance.user_billing.read']), <PlansScreen />);
    const user = await screen.findAllByText('Bakyt');
    const section = user[0]!.closest('section')!;
    expect(section).toHaveTextContent('Premium · Month');
    expect(section).not.toHaveTextContent('premium_monthly');
  });

  it('counts plans, not their products, and counts a plan that has no product yet', async () => {
    const active = (sku: string) => ({ ...product(), id: `${PLAN.slice(0, -2)}${sku}`, sku, isActive: true });
    stubApi(({ route }) =>
      route === 'GET /api/v1/admin/plans'
        ? json({
            items: [
              plan({ isActive: true, products: [active('p1'), active('p2')] }),
              plan({ id: `${PLAN.slice(0, -2)}f2`, code: 'premium_yearly', period: 'ANNUAL', products: [] }),
            ],
          })
        : apiError('NOT_FOUND', 404),
    );
    renderAs(owner(['economy.config.read', 'economy.price.edit']), <PlansScreen />);
    const summary = await screen.findByTestId('app-off-sale-summary');
    expect(summary).toHaveTextContent('Not on sale: 1 of 2');
    expect(summary).toHaveTextContent('1 plan has no product to sell yet.');
  });

  it('starts a new plan off sale, without a switch that the API would refuse', async () => {
    stubApi(({ route }) =>
      route === 'GET /api/v1/admin/plans' ? json({ items: [plan()] }) : apiError('NOT_FOUND', 404),
    );
    renderAs(owner(), <PlansScreen />);
    fireEvent.click(await screen.findByRole('button', { name: 'New plan' }));
    const create = await dialog('app-plan-dialog');
    expect(within(create).queryByRole('switch', { name: /On sale/ })).toBeNull();
    expect(create).toHaveTextContent('A new plan starts off sale.');
  });
});

describe('CoinPacks, what stops a pack from going on sale', () => {
  const pack = (change: Partial<AdminProduct> = {}) =>
    product({
      id: '0192f0c1-0000-7000-8000-0000000000d2',
      sku: 'coins_550',
      type: 'COIN_PACK',
      coins: 550,
      planId: null,
      sortOrder: 2,
      ...change,
    });

  it('names the Google Play route that needs a store product and offers no activation it would refuse', async () => {
    const calls = stubApi(({ route }) => {
      if (route.startsWith('GET /api/v1/admin/products'))
        return json({ items: [pack({ prices: [price()] })] });
      if (route === 'GET /api/v1/admin/payment-providers') return json(providers(true));
      return apiError('PRODUCT_NOT_AVAILABLE', 409);
    });
    renderAs(owner(), <CoinPacks />);
    const sale = await screen.findByTestId('app-sale-state');
    await waitFor(() =>
      expect(sale).toHaveTextContent(
        'Google Play sells coin packs in the app, and this one has no Google Play product.',
      ),
    );
    expect(sale).not.toHaveTextContent('Add a web price first.');
    fireEvent.click(screen.getByRole('button', { name: 'Put 550 coins on sale' }));
    const toggle = await dialog('app-toggle-product');
    expect(within(toggle).getByRole('button', { name: 'Put on sale' })).toBeDisabled();
    expect(calls.filter(({ route }) => route.startsWith('PATCH'))).toHaveLength(0);
  });

  it('explains a refusal of the API when the routes cannot be read, and hides ended prices', async () => {
    const calls = stubApi(({ route }) => {
      if (route.startsWith('GET /api/v1/admin/products')) {
        return json({
          items: [
            pack({
              prices: [
                price(),
                price({
                  id: '0192f0c1-0000-7000-8000-0000000000f2',
                  price: { amountMinor: 39_900, currency: 'KGS' },
                  effectiveTo: '2026-12-02T00:00:00.000Z',
                }),
              ],
            }),
          ],
        });
      }
      return apiError('PRODUCT_NOT_AVAILABLE', 409);
    });
    renderAs(owner(['economy.config.read', 'economy.price.edit']), <CoinPacks />);
    const sale = await screen.findByTestId('app-sale-state');
    expect(sale).toHaveTextContent('If App Store or Google Play sells coin packs in the app');
    expect(screen.getAllByTestId('app-web-price')).toHaveLength(1);
    expect(screen.getByTestId('app-web-price')).toHaveTextContent('499');
    fireEvent.click(screen.getByRole('button', { name: 'Put 550 coins on sale' }));
    const toggle = await dialog('app-toggle-product');
    fireEvent.click(within(toggle).getByRole('button', { name: 'Put on sale' }));
    expect(await within(toggle).findByRole('alert')).toHaveTextContent(
      'Not put on sale. It needs a web price, and a product in every app store whose route sells coin packs',
    );
    expect(calls.some(({ route }) => route === 'GET /api/v1/admin/payment-providers')).toBe(false);
  });
});
