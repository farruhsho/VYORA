import { API_PREFIX, routes } from '@platform/contracts';
import type { CheckoutSession, Product } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { TestApp, type SignedIn } from '../../../test/harness';
import { AppConfig } from '../../config/app-config.service';
import { OutboxService } from '../../kernel/events/outbox.service';
import { IntegrationVault } from '../../kernel/integrations/integration-vault';
import { MetricsService } from '../../kernel/metrics/metrics.service';
import { DAY, HOUR, MINUTE, addMs } from '../../kernel/util/time';
import { makeTitle } from '../access/titles.fixture-spec';
import { unlock } from '../wallet/wallet.fixture-spec';
import { WalletService } from '../wallet/wallet.service';
import { BillingModule } from './billing.module';
import { BillingService } from './billing.service';
import { playAccountId } from './billing.types';
import { CheckoutService } from './checkout.service';
import { FAKE_BANK, FakeBank, PROVIDER_KEY, coinPack, connectFakeBank } from './fake-bank.fixture-spec';
import { gatewayVaultKey } from './freedompay.adapter';
import { fpText, fpVerify, parseXml } from './freedompay.protocol';
import { GatewayHttp } from './gateway-http';
import { PaymentProvidersService } from './payment-providers.service';
import { RefundsService } from './refunds.service';

const { monetization: shop, finance, admin, webhooks } = routes;
const REASON = { reasonCode: 'SUPPORT_COMPENSATION' as const, reasonText: 'The buyer asked for his money back' };

const bank = new FakeBank();
let app: TestApp;

beforeAll(async () => {
  app = await TestApp.start({
    imports: [BillingModule],
    override: (builder) => builder.overrideProvider(GatewayHttp).useValue(bank),
  });
  bank.clock = () => app.clock.now();
  await app.prisma.fxRate.create({
    data: { rateDate: addMs(app.clock.now(), -2 * DAY), currency: 'KGS', usdPerUnit: '0.0115', source: 'test' },
  });
});
afterAll(() => app.close());

const wallet = (person: SignedIn) => app.get(WalletService).balance(person.user.id);
const buyer = (data: { isTestAccount?: boolean } = {}) =>
  app.make.signedIn({ platform: 'WEB', countryCode: 'KG', data });

function checkout(person: SignedIn, product: Pick<Product, 'id'>, idempotencyKey?: string, body: object = {}) {
  return person.client.call(shop.createCoinCheckout, {
    body: { productId: product.id, ...body },
    ...(idempotencyKey ? { idempotencyKey } : {}),
  });
}

const freedomPay = () => app.prisma.paymentProvider.findUniqueOrThrow({ where: { key: PROVIDER_KEY } });
const orderOf = (checkoutId: string) => app.prisma.checkoutSession.findUniqueOrThrow({ where: { id: checkoutId } });

/** What the bank posts to our result URL; the answer is the signed XML of the bank's protocol. Processing waits for the job. */
async function postCallback(body: string): Promise<string> {
  const reply = await app.client().request('POST', `${API_PREFIX}/webhooks/payments/${PROVIDER_KEY}`, {
    raw: body,
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  });
  expect(reply.status).toBe(200);
  return String(reply.body);
}

async function paid(person: SignedIn, product: Pick<Product, 'id'>): Promise<{ order: CheckoutSession; paymentId: string }> {
  const page = await checkout(person, product);
  const order = await orderOf(page.id);
  bank.pay(order.merchantReference);
  await postCallback(bank.callback(order.merchantReference));
  await app.jobs.drain(['webhooks.process']);
  const done = await orderOf(page.id);
  expect(done.status).toBe('COMPLETED');
  return { order: done, paymentId: done.paymentId! };
}

async function refundAsFinance(staff: SignedIn, paymentId: string) {
  const preview = await staff.client.call(finance.getRefundPreview, { params: { paymentId } });
  const result = await staff.client.call(finance.refundPayment, {
    params: { paymentId },
    body: { previewToken: preview.previewToken!, ...REASON },
  });
  return { preview, result };
}

/** An episode of this price that the buyer opens with coins. */
async function spend(person: SignedIn, coins: number): Promise<void> {
  const title = await makeTitle(app, { episodes: 3, series: { freeEpisodeCount: 2, coinPriceDefault: coins } });
  await unlock(person.client, title.episodes[2]!, coins);
}

it('TV-57: the database and the backend bind an account to Google with the same value', async () => {
  const billingUuid = '00000000-0000-4000-8000-000000000001';
  const user = await app.make.user({ data: { billingUuid } });
  const vector = '11e594f481958c10e3015d0bf0447a22f068a8a647f475df15ce2c7ab4b8f3f1';
  expect(playAccountId(billingUuid)).toBe(vector);
  expect(playAccountId(billingUuid.toUpperCase())).toBe(vector);
  expect((await app.prisma.user.findUniqueOrThrow({ where: { id: user.id } })).playObfuscatedAccountId).toBe(vector);
});

describe('without a merchant contract', () => {
  it('[B6-19] lists packs without a payment option and refuses the checkout', async () => {
    const pack = await coinPack(app, 300, 29_900);
    const person = await buyer();
    const list = await person.client.call(shop.listCoinPacks);
    expect(list).toMatchObject({ availability: 'NOT_IN_REGION', paymentOptions: [] });
    expect(list.items.map((item) => item.id)).toContain(pack.id);
    // The owner opened Kyrgyzstan, but the bank has no credentials yet.
    await app.prisma.paymentRoute.updateMany({ where: { countryCode: 'KG', platform: 'WEB', providerId: (await freedomPay()).id }, data: { isEnabled: true } });
    expect(await person.client.call(shop.listCoinPacks)).toMatchObject({ availability: 'AWAITING_CONFIGURATION', paymentOptions: [] });
    const error = await person.client.fail(shop.createCoinCheckout, { body: { productId: pack.id } });
    expect(error.code).toBe('INTEGRATION_AWAITING_CONFIGURATION');
    expect(bank.calls.size).toBe(0);
  });

  it('[B6-19] prices, plans and providers change only by the owner, and a provider needs its credentials', async () => {
    const provider = await freedomPay();
    const financeStaff = await app.make.staff('finance');
    for (const refused of [
      await financeStaff.client.fail(admin.updatePaymentProvider, { params: { paymentProviderId: provider.id }, body: { status: 'ACTIVE' } }),
      await financeStaff.client.fail(admin.createProduct, { body: { sku: 'coins_x', type: 'COIN_PACK', coins: 10 } }),
    ]) {
      expect(refused.code).toBe('FORBIDDEN');
    }
    const owner = await app.make.staff('owner');
    const untested = await owner.client.fail(admin.updatePaymentProvider, { params: { paymentProviderId: provider.id }, body: { status: 'ACTIVE' } });
    expect(untested.code).toBe('INTEGRATION_AWAITING_CONFIGURATION');
    expect((await freedomPay()).status).toBe('AWAITING_CONFIGURATION');
  });
});

describe('with the fake bank', () => {
  beforeAll(() => connectFakeBank(app));

  it('[B6-19] checkout, signed callback, status request, coins credited, payment.completed', async () => {
    const pack = await coinPack(app, 550, 49_900);
    const person = await buyer();
    const publish = jest.spyOn(app.get(OutboxService), 'publish');
    const list = await person.client.call(shop.listCoinPacks);
    expect(list.paymentOptions.map((option) => [option.key, option.isTestMode])).toEqual([[PROVIDER_KEY, false]]);

    const page = await checkout(person, pack);
    expect(page.url).toMatch(/^https:\/\/customer\.freedompay\.kg\//);
    const order = await orderOf(page.id);
    expect(order).toMatchObject({ status: 'REDIRECTED', amountMinor: 49_900, currency: 'KGS', coins: 550, isTest: false });
    const before = bank.calls.get('get_status3.php') ?? 0;

    bank.pay(order.merchantReference);
    const reply = await postCallback(bank.callback(order.merchantReference));
    const answer = parseXml(reply);
    expect(fpText(answer, 'pg_status')).toBe('ok');
    expect(fpVerify(PROVIDER_KEY, answer, FAKE_BANK.secretKey)).toBe(true);
    // Nothing is credited before the job asked the bank itself.
    expect((await wallet(person)).balance).toBe(0);
    await app.jobs.drain(['webhooks.process']);

    expect(bank.calls.get('get_status3.php')).toBeGreaterThan(before);
    const state = await person.client.call(shop.getCheckout, { params: { checkoutId: page.id } });
    expect(state.status).toBe('COMPLETED');
    expect(state.payment?.id).toBeDefined();
    expect((await wallet(person)).purchased).toBe(550);
    const payment = await app.prisma.payment.findUniqueOrThrow({ where: { id: state.payment!.id } });
    expect(payment).toMatchObject({ status: 'COMPLETED', coinsCredited: 550, grossMinor: 49_900, isTest: false });
    expect(payment.verifiedAt).not.toBeNull();
    expect(publish).toHaveBeenCalledWith(expect.anything(), 'payment.completed', expect.objectContaining({ paymentId: payment.id }));
    // No cash register service is chosen: the receipt waits, without an invented number.
    const receipt = await app.prisma.fiscalReceipt.findFirstOrThrow({ where: { paymentId: payment.id } });
    expect(receipt).toMatchObject({ kind: 'SALE', status: 'PENDING', number: null, amountMinor: 49_900 });
    await app.jobs.drain(['billing.receipt']);
    expect((await app.prisma.fiscalReceipt.findUniqueOrThrow({ where: { id: receipt.id } })).status).toBe('PENDING');
    const history = await person.client.call(shop.listPayments, { query: {} });
    expect(history.items.map((item) => item.id)).toEqual([payment.id]);
    publish.mockRestore();
    const mail = await app.mail(person.user.email!);
    expect(mail?.subject).toMatch(/payment received/);
    expect(mail?.text).toContain('499.00 KGS');
    expect(mail?.text).toContain(`/en/wallet/payments/${payment.id}`);
  });

  it('[B6-19] a forged callback is refused and credits nobody', async () => {
    const pack = await coinPack(app, 100, 9_900);
    const person = await buyer();
    const order = await orderOf((await checkout(person, pack)).id);
    bank.pay(order.merchantReference);
    const forged = bank.callback(order.merchantReference).replace(/pg_sig=[0-9a-f]+/, `pg_sig=${'0'.repeat(32)}`);
    const error = await app.client().fail(webhooks.receivePaymentGateway, { params: { providerKey: PROVIDER_KEY }, rawBody: forged });
    expect(error.code).toBe('WEBHOOK_SIGNATURE_INVALID');
    await app.jobs.drain(['webhooks.process']);
    expect((await wallet(person)).balance).toBe(0);
  });

  it('[B6-20] the same callback 20 times, and callback, return and poll at the same moment: one payment, one credit', async () => {
    const pack = await coinPack(app, 100, 9_900);
    const person = await buyer();
    const page = await checkout(person, pack);
    const order = await orderOf(page.id);
    bank.pay(order.merchantReference);
    const body = bank.callback(order.merchantReference);
    await Promise.all(Array.from({ length: 20 }, () => postCallback(body)));
    await Promise.all([
      app.jobs.drain(['webhooks.process']),
      person.client.call(shop.getCheckout, { params: { checkoutId: page.id } }),
      app.asSystem(() => app.get(CheckoutService).poll(order.id)),
      app.asSystem(() => app.get(CheckoutService).confirm(order.merchantReference)),
    ]);
    expect(await app.prisma.payment.count({ where: { userId: person.user.id } })).toBe(1);
    expect(await app.prisma.coinLot.count({ where: { userId: person.user.id } })).toBe(1);
    expect((await wallet(person)).balance).toBe(100);
  });

  it('[B6-20] a repeated checkout gives the same order, and after a crash the bank sees one merchant reference', async () => {
    const pack = await coinPack(app, 100, 9_900);
    const person = await buyer();
    const key = randomUUID();
    bank.isDown = true;
    const down = await person.client.fail(shop.createCoinCheckout, { body: { productId: pack.id }, idempotencyKey: key });
    expect(down.code).toBe('SERVICE_UNAVAILABLE');
    bank.isDown = false;
    const first = await checkout(person, pack, key);
    const again = await checkout(person, pack, key);
    expect(again.id).toBe(first.id);
    expect(again.url).toBe(first.url);
    const orders = await app.prisma.checkoutSession.findMany({ where: { userId: person.user.id } });
    expect(orders).toHaveLength(1);
    expect([...bank.orders.keys()].filter((reference) => reference === orders[0]!.merchantReference)).toHaveLength(1);
    const conflict = await person.client.fail(shop.createCoinCheckout, {
      body: { productId: (await coinPack(app, 200, 19_900)).id },
      idempotencyKey: key,
    });
    expect(conflict.code).toBe('IDEMPOTENCY_CONFLICT');
  });

  it('[B6-20] TV-48: the callback says 350.00 and the status request 3.50: no credit, an alert, the order stays open', async () => {
    const pack = await coinPack(app, 300, 35_000);
    const person = await buyer();
    const page = await checkout(person, pack);
    const order = await orderOf(page.id);
    bank.pay(order.merchantReference).reportedAmount = '3.50';
    const alerts = app.get(MetricsService).total('alerts.raised', { name: 'billing.amount_mismatch' });
    await postCallback(bank.callback(order.merchantReference));
    await app.jobs.drain(['webhooks.process']);
    expect((await wallet(person)).balance).toBe(0);
    expect(await app.prisma.payment.count({ where: { userId: person.user.id } })).toBe(0);
    expect((await orderOf(page.id)).status).toBe('REDIRECTED');
    expect(app.get(MetricsService).total('alerts.raised', { name: 'billing.amount_mismatch' })).toBe(alerts + 1);
    const item = await app.prisma.reconciliationItem.findFirstOrThrow({ where: { entityId: order.id } });
    expect(item).toMatchObject({ issue: 'AMOUNT_MISMATCH', status: 'OPEN' });
  });

  it('[B6-20] TV-53: authorized first, then twice completed: one credit, the other is a duplicate', async () => {
    const pack = await coinPack(app, 100, 9_900);
    const person = await buyer();
    const order = await orderOf((await checkout(person, pack)).id);
    const held = bank.pay(order.merchantReference);
    held.captured = false;
    const confirm = () => app.asSystem(() => app.get(CheckoutService).confirm(order.merchantReference));
    expect(await confirm()).toBe('OPEN');
    const authorized = await app.prisma.payment.findFirstOrThrow({ where: { userId: person.user.id } });
    expect(authorized.status).toBe('AUTHORIZED');
    expect((await wallet(person)).balance).toBe(0);
    held.captured = true;
    await Promise.all([confirm(), confirm()]);
    const provider = await app.get(PaymentProvidersService).byKey(PROVIDER_KEY);
    const truth = await app.get(PaymentProvidersService).adapterOf(provider).fetchPurchase(provider, { merchantReference: order.merchantReference });
    const third = await app.asSystem(() => app.get(BillingService).applyPurchase(truth!, person.user.id));
    // `duplicate` means that the coins of this payment are there (ARCHITECTURE 11.1).
    expect(third).toMatchObject({ paymentId: authorized.id, duplicate: true });
    expect(await app.prisma.coinLot.count({ where: { userId: person.user.id } })).toBe(1);
    expect((await wallet(person)).balance).toBe(100);
  });

  it('[B6-20] the order with the waiver of the withdrawal right: order and payment carry its version and time', async () => {
    const provider = await freedomPay();
    await app.prisma.paymentRoute.create({
      data: { providerId: provider.id, countryCode: 'DE', platform: 'WEB', productType: 'COIN_PACK', priority: 10, isEnabled: true },
    });
    const pack = await coinPack(app, 100, 199, { countryCode: 'DE', currency: 'USD' });
    const person = await app.make.signedIn({ platform: 'WEB', countryCode: 'DE' });
    const list = await person.client.call(shop.listCoinPacks);
    expect(list.availability).toBe('AVAILABLE');
    const version = list.withdrawalText!.version;
    const refused = await person.client.fail(shop.createCoinCheckout, { body: { productId: pack.id } });
    expect(refused.code).toBe('WITHDRAWAL_ACK_REQUIRED');
    const page = await checkout(person, pack, undefined, { withdrawalTextVersion: version });
    const order = await orderOf(page.id);
    expect(order).toMatchObject({ withdrawalWaiverVersion: version, currency: 'USD', amountMinor: 199 });
    expect(order.withdrawalWaiverAt).not.toBeNull();
    bank.pay(order.merchantReference);
    await postCallback(bank.callback(order.merchantReference));
    await app.jobs.drain(['webhooks.process']);
    const payment = await app.prisma.payment.findFirstOrThrow({ where: { userId: person.user.id } });
    expect(payment).toMatchObject({ withdrawalWaiverVersion: version, withdrawalWaiverAt: order.withdrawalWaiverAt });
    expect((await wallet(person)).purchased).toBe(100);
  });

  it('[B6-19] the owner creates a pack, gives it a price and switches it on; then it is sold', async () => {
    const owner = await app.make.staff('owner');
    const sku = `coins_owner_${Date.now()}`;
    const product = await owner.client.call(admin.createProduct, { body: { type: 'COIN_PACK', sku, coins: 700 } });
    expect(product.isActive).toBe(false);
    const person = await buyer();
    expect((await person.client.call(shop.listCoinPacks)).items.map((item) => item.id)).not.toContain(product.id);
    await owner.client.call(admin.createProductPrice, {
      params: { productId: product.id },
      body: { store: 'GATEWAY', countryCode: 'KG', amountMinor: 59_900, currency: 'KGS', taxInclusive: true },
    });
    await owner.client.call(admin.updateProduct, { params: { productId: product.id }, body: { isActive: true } });
    const offered = (await person.client.call(shop.listCoinPacks)).items.find((item) => item.id === product.id);
    expect(offered?.offer).toMatchObject({ price: { amountMinor: 59_900, currency: 'KGS' } });
    await paid(person, product);
    expect((await wallet(person)).purchased).toBe(700);
  });

  it('[B6-20] a callback for an order of another person, currency or provider credits nobody', async () => {
    const pack = await coinPack(app, 100, 9_900);
    const [owner, other] = [await buyer(), await buyer()];
    const order = await orderOf((await checkout(owner, pack)).id);
    const paidOrder = bank.pay(order.merchantReference);
    const provider = await app.get(PaymentProvidersService).byKey(PROVIDER_KEY);
    const truth = (await app.get(PaymentProvidersService).adapterOf(provider).fetchPurchase(provider, { merchantReference: order.merchantReference }))!;
    const billing = app.get(BillingService);
    for (const [forged, boundUser] of [
      [truth, other.user.id],
      [{ ...truth, amount: { ...truth.amount, currency: 'USD' } }, owner.user.id],
      [{ ...truth, providerKey: 'kicb' }, owner.user.id],
      [{ ...truth, isTest: true, environment: 'SANDBOX' as const }, owner.user.id],
    ] as const) {
      expect((await app.asSystem(() => billing.applyPurchase(forged, boundUser))).credited).toBe(0);
    }
    expect(await app.prisma.payment.count({ where: { providerTransactionId: paidOrder.paymentId } })).toBe(0);
    expect((await wallet(owner)).balance + (await wallet(other)).balance).toBe(0);
    // On the real path the order is bound to its buyer: another person cannot even read it.
    expect((await other.client.fail(shop.getCheckout, { params: { checkoutId: order.id } })).code).toBe('NOT_FOUND');
  });
});

describe('refunds (BR-701, BR-726)', () => {
  let staff: SignedIn;
  beforeAll(async () => {
    staff = await app.make.staff('finance');
  });

  it('[B6-21] a full refund within 14 days of untouched coins: our side first, then the bank once', async () => {
    const pack = await coinPack(app, 550, 49_900);
    const person = await buyer();
    const { paymentId } = await paid(person, pack);
    const { preview, result } = await refundAsFinance(staff, paymentId);
    expect(preview).toMatchObject({
      eligibility: 'AUTOMATIC',
      amount: { amountMinor: 49_900, currency: 'KGS' },
      needsApproval: false,
      clawback: { total: 550, fromPurchase: 550, fromOtherCoins: 0, becomesDebt: 0 },
    });
    expect(result.outcome).toBe('EXECUTED');
    const refund = await app.prisma.refund.findFirstOrThrow({ where: { paymentId } });
    expect(refund).toMatchObject({ status: 'PENDING', kind: 'REFUND', initiator: 'FINANCE', coinsClawedBack: 550 });
    expect((await wallet(person)).balance).toBe(0);
    const revokes = bank.calls.get('revoke.php') ?? 0;
    await app.jobs.drain(['billing.refund']);
    expect(bank.calls.get('revoke.php')).toBe(revokes + 1);
    expect((await app.prisma.refund.findUniqueOrThrow({ where: { id: refund.id } })).status).toBe('SUCCEEDED');
    expect((await app.prisma.payment.findUniqueOrThrow({ where: { id: paymentId } })).status).toBe('REFUNDED');
    const mail = await app.mail(person.user.email!);
    expect(mail?.subject).toMatch(/refund sent/);
    expect(mail?.text).toMatch(/We refunded 499\.00 KGS[\s\S]*550 coins of this purchase were taken back/);
  });

  it('[B6-21] a refund after spending leaves a debt; a repeated refund is refused and the bank is called once', async () => {
    const pack = await coinPack(app, 550, 49_900);
    const person = await buyer();
    const { paymentId } = await paid(person, pack);
    await spend(person, 450);
    const key = randomUUID();
    const preview = await staff.client.call(finance.getRefundPreview, { params: { paymentId } });
    expect(preview).toMatchObject({ eligibility: 'DISCRETIONARY', clawback: { total: 550, fromPurchase: 100, fromOtherCoins: 0, becomesDebt: 450 } });
    const body = { previewToken: preview.previewToken!, ...REASON };
    const first = await staff.client.call(finance.refundPayment, { params: { paymentId }, body, idempotencyKey: key });
    const replay = await staff.client.call(finance.refundPayment, { params: { paymentId }, body, idempotencyKey: key });
    expect(replay).toEqual(first);
    const stale = await staff.client.fail(finance.refundPayment, { params: { paymentId }, body });
    expect(stale.code).toBe('CONFLICT');
    const after = await staff.client.call(finance.getRefundPreview, { params: { paymentId } });
    expect(after).toMatchObject({ eligibility: 'CLOSED', previewToken: null });
    const revokes = bank.calls.get('revoke.php') ?? 0;
    await app.jobs.drain(['billing.refund']);
    expect(bank.calls.get('revoke.php')).toBe(revokes + 1);
    expect(await app.prisma.refund.count({ where: { paymentId } })).toBe(1);
    expect((await wallet(person)).debt).toBe(450);
  });

  it('[B6-21] a refund made in the portal of the bank is found by the check of finance, once, beside our own refund', async () => {
    const pack = await coinPack(app, 550, 49_900);
    const person = await buyer();
    const { order, paymentId } = await paid(person, pack);
    bank.refundAtPortal(order.merchantReference, 20_000);
    const verify = () => staff.client.call(finance.verifyPayment, { params: { paymentId } });
    expect((await verify()).refunds).toMatchObject([{ kind: 'REFUND', status: 'SUCCEEDED', amount: { amountMinor: 20_000 } }]);
    await verify();
    const portal = await app.prisma.refund.findFirstOrThrow({ where: { paymentId } });
    expect(portal).toMatchObject({ initiator: 'PSP', coinsClawedBack: 220 });
    expect(portal.providerRefundId).not.toBeNull();
    expect((await wallet(person)).balance).toBe(330);

    const { preview } = await refundAsFinance(staff, paymentId);
    expect(preview.amount.amountMinor).toBe(29_900);
    await app.jobs.drain(['billing.refund']);
    await verify();
    const refunds = await app.prisma.refund.findMany({ where: { paymentId }, orderBy: { createdAt: 'asc' } });
    expect(refunds.map((refund) => [refund.initiator, refund.status, refund.amountMinor])).toEqual([
      ['PSP', 'SUCCEEDED', 20_000],
      ['FINANCE', 'SUCCEEDED', 29_900],
    ]);
    expect(refunds[1]!.providerRefundId).not.toBeNull();
    expect((await app.prisma.payment.findUniqueOrThrow({ where: { id: paymentId } })).status).toBe('REFUNDED');
    expect((await wallet(person)).balance).toBe(0);
  });

  it('[B6-21] TV-58: the bank takes the refund and does not answer; no second refund is sent', async () => {
    const pack = await coinPack(app, 100, 9_900);
    const person = await buyer();
    const { paymentId } = await paid(person, pack);
    await refundAsFinance(staff, paymentId);
    const revokes = bank.calls.get('revoke.php') ?? 0;
    bank.refundMode = 'timeout';
    try {
      const run = await app.jobs.drain(['billing.refund']);
      expect(run.failed.length).toBeGreaterThan(0);
    } finally {
      bank.refundMode = 'ok';
    }
    expect(bank.calls.get('revoke.php')).toBe(revokes + 1);
    const refund = await app.prisma.refund.findFirstOrThrow({ where: { paymentId } });
    expect(refund.status).toBe('SUCCEEDED');
    expect(refund.providerRefundId).not.toBeNull();
  });

  it('[B6-21] a refund the bank refuses gives the coins back', async () => {
    const pack = await coinPack(app, 100, 9_900);
    const person = await buyer();
    const { paymentId } = await paid(person, pack);
    await refundAsFinance(staff, paymentId);
    expect((await wallet(person)).balance).toBe(0);
    bank.refundMode = 'refuse';
    try {
      await app.jobs.drain(['billing.refund']);
    } finally {
      bank.refundMode = 'ok';
    }
    expect((await app.prisma.refund.findFirstOrThrow({ where: { paymentId, kind: 'REFUND' } })).status).toBe('FAILED');
    expect((await wallet(person)).balance).toBe(100);
    expect((await app.prisma.payment.findUniqueOrThrow({ where: { id: paymentId } })).status).toBe('COMPLETED');
  });

  it('[B6-21] nobody refunds his own payment, and a large refund waits for a second person', async () => {
    const pack = await coinPack(app, 5_000, 1_000_000);
    const own = await app.make.staff('finance');
    const { paymentId: ownPayment } = await paid(await app.make.signIn(own.user, { platform: 'WEB', countryCode: 'KG' }), pack);
    const ownPreview = await own.client.call(finance.getRefundPreview, { params: { paymentId: ownPayment } });
    const self = await own.client.fail(finance.refundPayment, {
      params: { paymentId: ownPayment },
      body: { previewToken: ownPreview.previewToken!, ...REASON },
    });
    expect(self.code).toBe('SELF_TARGET_FORBIDDEN');
    const person = await buyer();
    const { paymentId } = await paid(person, pack);
    const { preview, result } = await refundAsFinance(staff, paymentId);
    expect(preview.needsApproval).toBe(true);
    expect(result).toMatchObject({ outcome: 'PENDING_APPROVAL' });
    expect(await app.prisma.refund.count({ where: { paymentId } })).toBe(0);
    expect((await wallet(person)).balance).toBe(5_000);
  });

  it('[B6-21] TV-54: a partial refund takes 220 coins, then a dispute takes 330; a won dispute gives them back', async () => {
    const pack = await coinPack(app, 550, 49_900);
    const person = await buyer();
    const { paymentId } = await paid(person, pack);
    const payment = await app.prisma.payment.findUniqueOrThrow({ where: { id: paymentId } });
    const billing = app.get(BillingService);
    const partial = await app.asSystem(() =>
      billing.applyRefund({
        store: 'GATEWAY',
        providerKey: PROVIDER_KEY,
        transactionId: payment.providerTransactionId,
        kind: 'REFUND',
        providerRefundId: 'bank-refund-1',
        amount: { amountMinor: 20_000, currency: 'KGS' },
        occurredAt: app.clock.now(),
        isTest: false,
      }),
    );
    expect((await app.prisma.refund.findUniqueOrThrow({ where: { id: partial.refundId } })).coinsClawedBack).toBe(220);
    expect((await wallet(person)).balance).toBe(330);

    const dispute = await staff.client.call(finance.recordDispute, {
      params: { paymentId },
      body: { providerDisputeId: 'case-77', openedAt: app.clock.now().toISOString(), feeMinor: 0 },
    });
    expect(dispute.state).toBe('OPEN');
    expect((await wallet(person)).balance).toBe(0);
    expect((await app.prisma.refund.findUniqueOrThrow({ where: { id: dispute.id } })).coinsClawedBack).toBe(330);
    const closed = await person.client.fail(shop.createCoinCheckout, { body: { productId: pack.id } });
    expect(closed.code).toBe('PURCHASES_BLOCKED');

    const won = await staff.client.call(finance.closeDispute, {
      params: { disputeId: dispute.id },
      body: { outcome: 'WON', closedAt: app.clock.now().toISOString(), ...REASON },
    });
    expect(won.state).toBe('WON');
    expect((await wallet(person)).balance).toBe(330);
    expect((await app.prisma.payment.findUniqueOrThrow({ where: { id: paymentId } })).status).toBe('PARTIALLY_REFUNDED');
  });

  it('[B6-21] TV-63: two refunds at the same moment never exceed the payment; a dispute after spending leaves the exact debt', async () => {
    const pack = await coinPack(app, 550, 10_000);
    const person = await buyer();
    const { paymentId } = await paid(person, pack);
    const payment = await app.prisma.payment.findUniqueOrThrow({ where: { id: paymentId } });
    const preview = await staff.client.call(finance.getRefundPreview, { params: { paymentId } });
    await Promise.allSettled([
      staff.client.call(finance.refundPayment, { params: { paymentId }, body: { previewToken: preview.previewToken!, ...REASON } }),
      app.asSystem(() =>
        app.get(BillingService).applyRefund({
          store: 'GATEWAY',
          providerKey: PROVIDER_KEY,
          transactionId: payment.providerTransactionId,
          kind: 'VOIDED_PURCHASE',
          providerRefundId: 'void-1',
          amount: { amountMinor: 6_000, currency: 'KGS' },
          occurredAt: app.clock.now(),
          isTest: false,
        }),
      ),
    ]);
    const refunds = await app.prisma.refund.findMany({ where: { paymentId } });
    expect(refunds.reduce((sum, refund) => sum + refund.amountMinor, 0)).toBeLessThanOrEqual(10_000);
    expect(refunds).toHaveLength(1);

    const spender = await buyer();
    const bought = await paid(spender, pack);
    await spend(spender, 450);
    await staff.client.call(finance.recordDispute, {
      params: { paymentId: bought.paymentId },
      body: { providerDisputeId: `case-${randomUUID()}`, openedAt: app.clock.now().toISOString(), feeMinor: 0 },
    });
    expect(await wallet(spender)).toMatchObject({ balance: 0, debt: 450 });
  });

  it('[B6-21] BR-726: a refund without a clear answer goes to a person when its job gives up, or after 24 hours', async () => {
    const pack = await coinPack(app, 100, 9_900);
    const item = (refundId: string) => app.prisma.reconciliationItem.findFirst({ where: { entityType: 'refund', entityId: refundId } });
    const first = await paid(await buyer(), pack);
    await refundAsFinance(staff, first.paymentId);
    bank.refundMode = 'lost';
    try {
      expect((await app.jobs.drain(['billing.refund'])).failed.length).toBeGreaterThan(1);
    } finally {
      bank.refundMode = 'ok';
    }
    const lost = await app.prisma.refund.findFirstOrThrow({ where: { paymentId: first.paymentId } });
    expect(lost).toMatchObject({ status: 'PENDING', coinsClawedBack: 100 });
    expect(await item(lost.id)).toMatchObject({ issue: 'REFUND_MISMATCH', status: 'OPEN' });

    // The job of this one has not run at all; the nightly check finds it a day later.
    const second = await paid(await buyer(), pack);
    await refundAsFinance(staff, second.paymentId);
    const waiting = await app.prisma.refund.findFirstOrThrow({ where: { paymentId: second.paymentId } });
    expect(await item(waiting.id)).toBeNull();
    const before = app.clock.now();
    app.clock.set(addMs(before, DAY + MINUTE));
    try {
      await app.jobs.runCron('billing.reconcile');
    } finally {
      app.clock.set(before);
    }
    expect(await item(waiting.id)).toMatchObject({ issue: 'REFUND_MISMATCH', status: 'OPEN' });
    await app.jobs.drain(['billing.refund']);
    expect((await app.prisma.refund.findUniqueOrThrow({ where: { id: waiting.id } })).status).toBe('SUCCEEDED');
  });

  it('[B6-21] a refund counts as sent only when its request can leave: without credentials it waits, then goes once', async () => {
    const pack = await coinPack(app, 100, 9_900);
    const { paymentId } = await paid(await buyer(), pack);
    await refundAsFinance(staff, paymentId);
    const refund = await app.prisma.refund.findFirstOrThrow({ where: { paymentId } });
    await app.asSystem(() =>
      app.prisma.inTransaction((tx) =>
        app.get(IntegrationVault).revoke(tx, gatewayVaultKey(PROVIDER_KEY), { reasonCode: 'TEST', reasonText: 'The secret key is gone' }),
      ),
    );
    const revokes = bank.calls.get('revoke.php') ?? 0;
    try {
      expect((await app.jobs.drain(['billing.refund'])).failed.length).toBeGreaterThan(1);
    } finally {
      await connectFakeBank(app);
    }
    expect(await app.prisma.paymentEvent.count({ where: { dedupeKey: `refund-sent:${refund.id}` } })).toBe(0);
    await app.asSystem(() => app.get(RefundsService).sendToBank(refund.id));
    expect(bank.calls.get('revoke.php')).toBe(revokes + 1);
    expect((await app.prisma.refund.findUniqueOrThrow({ where: { id: refund.id } })).status).toBe('SUCCEEDED');
  });
});

describe('the gateway in test mode', () => {
  beforeAll(() => connectFakeBank(app, 'SANDBOX'));

  it('[B6-19] gives TEST coins to a test account, nothing to anybody else, and no revenue', async () => {
    const pack = await coinPack(app, 100, 9_900);
    const tester = await buyer({ isTestAccount: true });
    const person = await buyer();
    const options = await person.client.call(shop.listCoinPacks);
    expect(options.paymentOptions.map((option) => option.isTestMode)).toEqual([true]);
    const forTester = await paid(tester, pack);
    const forPerson = await paid(person, pack);
    expect(await wallet(tester)).toMatchObject({ test: 100, purchased: 0 });
    expect((await wallet(person)).balance).toBe(0);
    const payments = await app.prisma.payment.findMany({ where: { id: { in: [forTester.paymentId, forPerson.paymentId] } } });
    expect(payments.map((payment) => [payment.isTest, payment.environment])).toEqual([
      [true, 'SANDBOX'],
      [true, 'SANDBOX'],
    ]);
    const revenue = await app.prisma.payment.aggregate({ where: { isTest: false, providerKey: PROVIDER_KEY, environment: 'SANDBOX' }, _sum: { grossMinor: true } });
    expect(revenue._sum.grossMinor ?? 0).toBe(0);
  });

  it('[B6-19] production refuses a provider in state SANDBOX', async () => {
    const providers = app.get(PaymentProvidersService);
    const provider = await providers.byKey(PROVIDER_KEY);
    const owner = await app.make.staff('owner');
    const production = jest.spyOn(app.get(AppConfig), 'isProduction', 'get').mockReturnValue(true);
    try {
      expect(await providers.effectiveStatus(provider, { status: () => Promise.resolve('SANDBOX') } as never)).toBe('DISABLED');
      await expect(app.asPerson(owner, () => providers.update(provider.id, { status: 'SANDBOX' }))).rejects.toMatchObject({ code: 'INVALID_STATE' });
    } finally {
      production.mockRestore();
    }
  });
});

describe('orders past their time (BR-416)', () => {
  beforeAll(() => connectFakeBank(app));

  it('[B6-20] an order the bank cannot be asked about holds up no other order, and expires after an hour', async () => {
    const pack = await coinPack(app, 100, 9_900);
    const person = await buyer();
    const pages = [await checkout(person, pack), await checkout(person, pack), await checkout(person, pack)];
    const statuses = async () =>
      (await app.prisma.checkoutSession.findMany({ where: { id: { in: pages.map((page) => page.id) } } })).map((order) => order.status);
    const checkouts = app.get(CheckoutService);
    const last = new Date(pages[2]!.expiresAt);
    const before = app.clock.now();
    bank.isDown = true;
    try {
      app.clock.set(addMs(last, MINUTE));
      const asked = bank.calls.get('get_status3.php') ?? 0;
      // One page at a time, and still every due order is asked once.
      await app.asSystem(() => checkouts.expireDue(1));
      expect((bank.calls.get('get_status3.php') ?? 0) - asked).toBeGreaterThanOrEqual(3);
      expect(await app.jobs.runCron('billing.checkout-due')).toMatchObject({ completed: { 'billing.checkout-due': 1 }, failed: [] });
      expect(await statuses()).toEqual(['REDIRECTED', 'REDIRECTED', 'REDIRECTED']);
      app.clock.set(addMs(last, HOUR + MINUTE));
      expect(await app.asSystem(() => checkouts.expireDue(1))).toBeGreaterThanOrEqual(3);
      expect(await statuses()).toEqual(['EXPIRED', 'EXPIRED', 'EXPIRED']);
    } finally {
      bank.isDown = false;
      app.clock.set(before);
    }
  });
});
