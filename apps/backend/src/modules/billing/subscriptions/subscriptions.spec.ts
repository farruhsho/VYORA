import { ROLE_KEYS, routes, type AdminCreatePlanRequest } from '@platform/contracts';
import type { PlanPeriod, PlanTier, Subscription } from '@prisma/client';
import { randomInt, randomUUID } from 'node:crypto';
import { API_PREFIX } from '@platform/contracts';
import { TestApp, type SignedIn } from '../../../../test/harness';
import { ContextService } from '../../../kernel/context/request-context';
import { IntegrationVault } from '../../../kernel/integrations/integration-vault';
import { DAY, MINUTE, addMs, iso } from '../../../kernel/util/time';
import { EntitlementsService } from '../../access/entitlements.service';
import { UserDataContributors } from '../../users/users.types';
import { RENEWAL_TERMS_VERSION } from '../billing.texts';
import { FAKE_BANK, FakeBank, PROVIDER_KEY, coinPack, connectFakeBank } from '../fake-bank.fixture-spec';
import { gatewayVaultKey } from '../freedompay.adapter';
import { PaymentProvidersService } from '../payment-providers.service';
import { GatewayHttp } from '../gateway-http';
import { SubscriptionsModule } from './subscriptions.module';
import { SubscriptionsService } from './subscriptions.service';

const { monetization: shop, admin } = routes;

const bank = new FakeBank();
let app: TestApp;

beforeAll(async () => {
  app = await TestApp.start({
    imports: [SubscriptionsModule],
    override: (builder) => builder.overrideProvider(GatewayHttp).useValue(bank),
  });
  // Whole seconds, as the bank reports its payment times.
  app.clock.set(new Date(Math.floor(Date.now() / 1000) * 1000));
  bank.clock = () => app.clock.now();
  await app.prisma.fxRate.create({
    data: { rateDate: addMs(app.clock.now(), -2 * DAY), currency: 'KGS', usdPerUnit: '0.0115', source: 'test' },
  });
  await connectFakeBank(app);
});
afterAll(() => app.close());

const buyer = () => app.make.signedIn({ platform: 'WEB', countryCode: 'KG' });
/** The same person signed in at the instant the clock shows: a token of an earlier period has expired by then. */
const now = async (person: SignedIn) => (await app.make.signIn(person.user, { platform: 'WEB', countryCode: 'KG' })).client;

/** An active plan with its product and a som price for Kyrgyzstan; `isAutoRenewing` false makes it a pass. */
async function plan(tier: PlanTier, period: PlanPeriod, amountMinor: number, periodDays: number | null = null, isAutoRenewing = true) {
  const created = await app.prisma.subscriptionPlan.create({
    data: {
      code: `${tier}_${period}_${randomInt(1_000_000)}`.toLowerCase(),
      tier,
      period,
      periodDays,
      isAutoRenewing,
      graceDays: 7,
      contentAccess: 'STANDARD',
      adExperience: 'AD_FREE',
      maxQualityHeight: 1080,
      maxStreams: 2,
      maxDevices: 5,
      isActive: true,
    },
  });
  const product = await app.prisma.product.create({
    data: {
      sku: created.code,
      type: 'SUBSCRIPTION',
      planId: created.id,
      isActive: true,
      pricePoints: {
        create: [{ store: 'GATEWAY', countryCode: 'KG', currency: 'KGS', amountMinor, effectiveFrom: addMs(app.clock.now(), -MINUTE) }],
      },
    },
  });
  return { ...created, productId: product.id };
}

async function pay(checkoutId: string): Promise<void> {
  const order = await app.prisma.checkoutSession.findUniqueOrThrow({ where: { id: checkoutId } });
  bank.pay(order.merchantReference);
  const reply = await app.client().request('POST', `${API_PREFIX}/webhooks/payments/${PROVIDER_KEY}`, {
    raw: bank.callback(order.merchantReference),
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  });
  expect(reply.status).toBe(200);
  await app.jobs.drain(['webhooks.process']);
  expect((await app.prisma.checkoutSession.findUniqueOrThrow({ where: { id: checkoutId } })).status).toBe('COMPLETED');
}

async function subscribe(person: SignedIn, planId: string, extra: { planChangeQuotedAt?: string } = {}): Promise<Subscription> {
  const page = await (await now(person)).call(shop.createSubscriptionCheckout, {
    body: { planId, renewalTermsVersion: RENEWAL_TERMS_VERSION, ...extra },
  });
  await pay(page.id);
  return app.prisma.subscription.findFirstOrThrow({
    where: { userId: person.user.id, planId, status: 'ACTIVE' },
    orderBy: { createdAt: 'desc' },
  });
}

const reload = (subscription: Pick<Subscription, 'id'>) =>
  app.prisma.subscription.findUniqueOrThrow({ where: { id: subscription.id } });

/** The renewal crons at this instant. */
async function renewAt(at: Date) {
  app.clock.set(at);
  await app.jobs.runCron('billing.renew-due');
  await app.jobs.drain(['billing.renew', 'webhooks.process']);
}

const hasAccess = async (person: SignedIn) =>
  (await app.get(EntitlementsService).effective(person.user.id, app.clock.now())).accessUntil !== null;

const renewalOrders = (subscription: Pick<Subscription, 'userId'>) =>
  app.prisma.checkoutSession.findMany({
    where: { userId: subscription.userId, purpose: 'SUBSCRIPTION_RENEWAL' },
    orderBy: { createdAt: 'asc' },
  });

/** Finance previews and starts a refund of the whole payment; returns the preview it confirmed. */
async function refundAsFinance(paymentId: string) {
  const staff = await app.make.staff('finance');
  const preview = await staff.client.call(routes.finance.getRefundPreview, { params: { paymentId } });
  await staff.client.call(routes.finance.refundPayment, {
    params: { paymentId },
    body: { previewToken: preview.previewToken!, reasonCode: 'SUPPORT_COMPENSATION', reasonText: 'The buyer asked for his money back' },
  });
  return preview;
}

describe('buying a web plan (BR-611, BR-626)', () => {
  it('[B6-22] needs the accepted renewal terms, starts the plan and keeps the card sealed', async () => {
    const premium = await plan('PREMIUM', 'MONTHLY', 49_900);
    const person = await buyer();
    const refused = await person.client.fail(shop.createSubscriptionCheckout, { body: { planId: premium.id } });
    expect(refused.code).toBe('RENEWAL_CONSENT_REQUIRED');
    const subscription = await subscribe(person, premium.id);
    expect(subscription).toMatchObject({ status: 'ACTIVE', autoRenew: true, renewalAmountMinor: 49_900, renewalCurrency: 'KGS' });
    expect(subscription.nextChargeAt).toEqual(subscription.currentPeriodEnd);
    expect(subscription.currentPeriodEnd.getTime() - subscription.currentPeriodStart.getTime()).toBe(30 * DAY);
    const method = await app.prisma.savedPaymentMethod.findUniqueOrThrow({ where: { id: subscription.savedPaymentMethodId! } });
    expect(Buffer.from(method.tokenCiphertext).toString('utf8')).not.toContain('tok_');
    const overview = await person.client.call(shop.getEntitlements);
    expect(overview).toMatchObject({ isActive: true, tier: 'PREMIUM' });
    expect(overview.items[0]).toMatchObject({ subscriptionId: subscription.id, store: 'GATEWAY', autoRenew: true });
    // W2-4 CR3, CR9: the plan to match against /store/plans, and the gateway to pay again with.
    expect(overview.items[0]).toMatchObject({ planId: premium.id, providerKey: PROVIDER_KEY });
  });

  it('[W2-4 CR8] sells a pass without renewal terms or a saved card, and it ends by itself', async () => {
    const pass = await plan('PREMIUM', 'CUSTOM', 9_900, 7, false);
    const person = await buyer();
    const page = await person.client.call(shop.createSubscriptionCheckout, { body: { planId: pass.id } });
    const order = await app.prisma.checkoutSession.findUniqueOrThrow({ where: { id: page.id } });
    expect(order).toMatchObject({ renewalAmountMinor: null, recurringConsentVersion: null, recurringConsentAt: null });
    await pay(page.id);
    const bought = await app.prisma.subscription.findFirstOrThrow({ where: { userId: person.user.id, planId: pass.id } });
    expect(bought).toMatchObject({ status: 'ACTIVE', autoRenew: false, nextChargeAt: null, savedPaymentMethodId: null, renewalAmountMinor: null });
    expect(bought.currentPeriodEnd.getTime() - bought.currentPeriodStart.getTime()).toBe(7 * DAY);
    expect(await app.prisma.savedPaymentMethod.count({ where: { userId: person.user.id } })).toBe(0);
    expect(await hasAccess(person)).toBe(true);
    const [item] = (await (await now(person)).call(shop.getEntitlements)).items;
    expect(item).toMatchObject({ planId: pass.id, providerKey: PROVIDER_KEY, autoRenew: false });

    // Nothing is charged at the end: the pass expires.
    await renewAt(addMs(bought.currentPeriodEnd, MINUTE));
    expect(await renewalOrders(bought)).toEqual([]);
    expect(await reload(bought)).toMatchObject({ status: 'EXPIRED', autoRenew: false });
    expect(await hasAccess(person)).toBe(false);
  });

  it('[B6-22] refuses a second renewing web plan without a fresh quote', async () => {
    const basic = await plan('BASIC', 'MONTHLY', 19_900);
    const premium = await plan('PREMIUM', 'MONTHLY', 49_900);
    const person = await buyer();
    await subscribe(person, basic.id);
    const second = await person.client.fail(shop.createSubscriptionCheckout, {
      body: { planId: premium.id, renewalTermsVersion: RENEWAL_TERMS_VERSION },
    });
    expect(second.code).toBe('CONFLICT');
  });

  it('[B6-22] BR-611: a second tab gets no second plan order, and late money for a plan nobody replaced delivers nothing', async () => {
    const premium = await plan('PREMIUM', 'MONTHLY', 49_900);
    const person = await buyer();
    const body = { planId: premium.id, renewalTermsVersion: RENEWAL_TERMS_VERSION };
    bank.isDown = true;
    try {
      expect((await (await now(person)).fail(shop.createSubscriptionCheckout, { body })).code).toBe('SERVICE_UNAVAILABLE');
    } finally {
      bank.isDown = false;
    }
    const [unsent] = await app.prisma.checkoutSession.findMany({ where: { userId: person.user.id } });
    // The page of that order never reached the buyer, so a retry with another key replaces it.
    const first = await (await now(person)).call(shop.createSubscriptionCheckout, { body });
    expect(await app.prisma.checkoutSession.findUniqueOrThrow({ where: { id: unsent!.id } })).toMatchObject({ status: 'CANCELLED' });
    expect((await (await now(person)).fail(shop.createSubscriptionCheckout, { body })).code).toBe('CONFLICT');

    // Past its time on our side, the first page may still be paid at the bank while a second one is open.
    app.clock.set(addMs(new Date(first.expiresAt), MINUTE));
    const second = await (await now(person)).call(shop.createSubscriptionCheckout, { body });
    await pay(first.id);
    await pay(second.id);
    const plans = await app.prisma.subscription.findMany({ where: { userId: person.user.id } });
    expect(plans).toEqual([expect.objectContaining({ status: 'ACTIVE', autoRenew: true })]);
    const extra = await app.prisma.payment.findUniqueOrThrow({
      where: { id: (await app.prisma.checkoutSession.findUniqueOrThrow({ where: { id: second.id } })).paymentId! },
    });
    expect(extra).toMatchObject({ status: 'COMPLETED', subscriptionId: null });
    expect(await app.prisma.reconciliationItem.findFirst({ where: { entityId: extra.id } })).toMatchObject({ issue: 'STATUS_MISMATCH', status: 'OPEN' });
    expect(await app.prisma.savedPaymentMethod.count({ where: { userId: person.user.id } })).toBe(1);
  });
});

describe('the catalogue of the owner (BR-600, BR-601)', () => {
  it('[B6-22] the owner sets up a plan with its product and price, and it is sold; every other role is refused each change', async () => {
    const owner = await app.make.staff('owner');
    const standard = (languageCode: string): AdminCreatePlanRequest => ({
      code: `standard_${randomInt(1_000_000)}`,
      tier: 'STANDARD',
      period: 'MONTHLY',
      periodDays: null,
      isAutoRenewing: true,
      trialDays: 0,
      graceDays: 7,
      benefits: {
        contentAccess: 'STANDARD',
        adExperience: 'AD_FREE',
        earlyAccess: false,
        maxQualityHeight: 1080,
        maxStreams: 2,
        maxDevices: 5,
        downloadsAllowed: false,
        monthlyBonusCoins: 0,
      },
      isActive: false,
      sortOrder: 5,
      translations: [{ languageCode, name: 'Standard', description: null, extraBenefits: [] }],
    });
    const unknown = await owner.client.fail(admin.createPlan, { body: standard('xx') });
    expect(unknown).toMatchObject({ code: 'LANGUAGE_NOT_SUPPORTED', details: { languageCode: 'xx' } });
    const created = await owner.client.call(admin.createPlan, { body: standard('en-US') });
    const product = await owner.client.call(admin.createProduct, { body: { type: 'SUBSCRIPTION', sku: created.code, planId: created.id } });
    const price = await owner.client.call(admin.createProductPrice, {
      params: { productId: product.id },
      body: { store: 'GATEWAY', countryCode: 'KG', amountMinor: 29_900, currency: 'KGS', taxInclusive: true },
    });
    await owner.client.call(admin.updateProduct, { params: { productId: product.id }, body: { isActive: true } });
    await owner.client.call(admin.updatePlan, { params: { planId: created.id }, body: { isActive: true } });
    const person = await buyer();
    const offered = (await person.client.call(shop.listPlans)).items.find((item) => item.id === created.id);
    expect(offered?.offer).toMatchObject({ price: { amountMinor: 29_900, currency: 'KGS' } });
    expect(await subscribe(person, created.id)).toMatchObject({ status: 'ACTIVE', renewalAmountMinor: 29_900 });
    for (const action of ['billing.plan.create', 'billing.product.create', 'billing.price.create', 'billing.plan.update']) {
      expect(await app.prisma.auditLog.count({ where: { action, actorUserId: owner.user.id } })).toBe(1);
    }

    const everybodyElse = await app.make.staff(...ROLE_KEYS.filter((role) => role !== 'owner'));
    const provider = await app.prisma.paymentProvider.findUniqueOrThrow({ where: { key: PROVIDER_KEY } });
    const refusals = [
      await everybodyElse.client.fail(admin.createProduct, { body: { type: 'COIN_PACK', sku: `coins_${randomInt(1_000_000)}`, coins: 10 } }),
      await everybodyElse.client.fail(admin.updateProduct, { params: { productId: product.id }, body: { isActive: false } }),
      await everybodyElse.client.fail(admin.createProductPrice, {
        params: { productId: product.id },
        body: { store: 'GATEWAY', countryCode: 'KG', amountMinor: 100, currency: 'KGS', taxInclusive: true },
      }),
      await everybodyElse.client.fail(admin.endProductPrice, { params: { productId: product.id, priceId: price.id } }),
      await everybodyElse.client.fail(admin.createPlan, {
        body: { code: `basic_${randomInt(1_000_000)}`, tier: 'BASIC', period: 'MONTHLY', periodDays: null, isAutoRenewing: true, trialDays: 0, graceDays: 7, benefits: { contentAccess: 'STANDARD', adExperience: 'AD_FREE', earlyAccess: false, maxQualityHeight: 720, maxStreams: 1, maxDevices: 2, downloadsAllowed: false, monthlyBonusCoins: 0 }, isActive: false, sortOrder: 1, translations: [{ languageCode: 'en-US', name: 'Basic', description: null, extraBenefits: [] }] },
      }),
      await everybodyElse.client.fail(admin.updatePlan, { params: { planId: created.id }, body: { isActive: false } }),
      await everybodyElse.client.fail(admin.updatePaymentProvider, { params: { paymentProviderId: provider.id }, body: { status: 'DISABLED' } }),
      await everybodyElse.client.fail(admin.setPaymentRoutes, { params: { paymentProviderId: provider.id }, body: { routes: [] } }),
    ];
    expect(refusals.map((error) => error.code)).toEqual(Array(8).fill('FORBIDDEN'));
    expect(await app.prisma.pricePoint.count({ where: { productId: product.id } })).toBe(1);
    expect((await app.prisma.paymentProvider.findUniqueOrThrow({ where: { id: provider.id } })).status).toBe('ACTIVE');
  });
});

describe('renewals (BR-623, BR-626)', () => {
  it('[B6-22] TV-52: the renewal charges the accepted 499.00, not the new list price 599.00', async () => {
    const premium = await plan('PREMIUM', 'MONTHLY', 49_900);
    const person = await buyer();
    const subscription = await subscribe(person, premium.id);
    await app.prisma.pricePoint.updateMany({ where: { productId: premium.productId }, data: { effectiveTo: app.clock.now() } });
    await app.prisma.pricePoint.create({
      data: { productId: premium.productId, store: 'GATEWAY', countryCode: 'KG', currency: 'KGS', amountMinor: 59_900, effectiveFrom: app.clock.now() },
    });
    await renewAt(subscription.nextChargeAt!);
    const [order] = await renewalOrders(subscription);
    expect(order).toMatchObject({ amountMinor: 49_900, status: 'COMPLETED' });
    expect(bank.orders.get(order!.merchantReference)?.amountMinor).toBe(49_900);
    const renewed = await reload(subscription);
    expect(renewed).toMatchObject({ status: 'ACTIVE', chargeAttempts: 0, currentPeriodStart: subscription.currentPeriodEnd });
    expect(renewed.currentPeriodEnd).toEqual(addMs(subscription.currentPeriodEnd, 30 * DAY));
    expect(await app.prisma.payment.count({ where: { subscriptionId: subscription.id } })).toBe(2);
    // Without the accepted price the database refuses a renewing gateway plan.
    await expect(
      app.prisma.subscription.update({ where: { id: subscription.id }, data: { renewalAmountMinor: null } }),
    ).rejects.toThrow(/ck_subscriptions_gateway/);
  });

  it('[B6-22] a declined renewal goes to GRACE with access, and a retry brings it back', async () => {
    const premium = await plan('PREMIUM', 'MONTHLY', 49_900);
    const person = await buyer();
    const subscription = await subscribe(person, premium.id);
    const end = subscription.currentPeriodEnd;
    bank.chargeMode = 'decline';
    try {
      await renewAt(end);
    } finally {
      bank.chargeMode = 'ok';
    }
    const grace = await reload(subscription);
    expect(grace).toMatchObject({ status: 'IN_GRACE', chargeAttempts: 1, graceUntil: addMs(end, 7 * DAY), nextChargeAt: addMs(end, DAY) });
    expect(await hasAccess(person)).toBe(true);
    const mail = await app.mail(person.user.email!);
    expect(mail?.subject).toMatch(/could not be renewed/);
    expect(mail?.text).toContain(`We will try again on ${iso(addMs(end, DAY)).slice(0, 10)} ${iso(addMs(end, DAY)).slice(11, 16)} UTC`);
    await renewAt(addMs(end, DAY));
    const back = await reload(subscription);
    expect(back).toMatchObject({ status: 'ACTIVE', chargeAttempts: 0, graceUntil: null, currentPeriodStart: end });
    const events = await app.prisma.entitlementEvent.findMany({ where: { entitlement: { subscriptionId: subscription.id } }, orderBy: { occurredAt: 'asc' } });
    expect(events.map((event) => event.event)).toEqual(['PURCHASED', 'RENEWAL_FAILED_GRACE', 'RECOVERED']);
  });

  it('[B6-22] retries run out: ON_HOLD without access, paying again restores the plan, and day 30 ends it', async () => {
    const premium = await plan('PREMIUM', 'MONTHLY', 49_900);
    const person = await buyer();
    const subscription = await subscribe(person, premium.id);
    const end = subscription.currentPeriodEnd;
    bank.chargeMode = 'decline';
    try {
      for (const day of [0, 1, 3, 6, 7]) await renewAt(addMs(end, day * DAY));
    } finally {
      bank.chargeMode = 'ok';
    }
    const hold = await reload(subscription);
    expect(hold).toMatchObject({ status: 'ON_HOLD', holdUntil: addMs(end, 30 * DAY) });
    expect(await hasAccess(person)).toBe(false);
    // Paying the same plan on hold settles it: one subscription, ACTIVE, with a fresh period.
    const again = await subscribe(person, premium.id);
    expect(again.id).toBe(subscription.id);
    expect(again.currentPeriodStart).toEqual(app.clock.now());
    expect(await hasAccess(person)).toBe(true);

    const other = await buyer();
    const lapsed = await subscribe(other, premium.id);
    bank.chargeMode = 'decline';
    try {
      for (const day of [0, 1, 3, 6, 7, 14, 21, 28, 30]) await renewAt(addMs(lapsed.currentPeriodEnd, day * DAY));
    } finally {
      bank.chargeMode = 'ok';
    }
    expect(await reload(lapsed)).toMatchObject({ status: 'EXPIRED', autoRenew: false, nextChargeAt: null });
    expect(await hasAccess(other)).toBe(false);
  });

  it('[B6-22] paying the same plan in GRACE settles the open period', async () => {
    const premium = await plan('PREMIUM', 'MONTHLY', 49_900);
    const person = await buyer();
    const subscription = await subscribe(person, premium.id);
    bank.chargeMode = 'decline';
    try {
      await renewAt(subscription.currentPeriodEnd);
    } finally {
      bank.chargeMode = 'ok';
    }
    expect((await reload(subscription)).status).toBe('IN_GRACE');
    const again = await subscribe(person, premium.id);
    expect(again).toMatchObject({ id: subscription.id, status: 'ACTIVE', chargeAttempts: 0 });
    expect(await app.prisma.subscription.count({ where: { userId: person.user.id } })).toBe(1);
  });

  it('[B6-22] a charge without an answer is asked about and never sent twice', async () => {
    const premium = await plan('PREMIUM', 'MONTHLY', 49_900);
    const person = await buyer();
    const subscription = await subscribe(person, premium.id);
    bank.chargeMode = 'timeout';
    try {
      await renewAt(subscription.nextChargeAt!);
    } finally {
      bank.chargeMode = 'ok';
    }
    expect((await reload(subscription)).currentPeriodStart).toEqual(subscription.currentPeriodStart);
    // A minute later `billing.sync` asks the bank for the order and finds the charge.
    const [pending] = await renewalOrders(subscription);
    expect(await app.jobs.waiting('billing.sync')).toContainEqual({ store: PROVIDER_KEY, transactionId: pending!.merchantReference });
    app.clock.set(addMs(subscription.nextChargeAt!, 2 * MINUTE));
    await app.jobs.drain(['billing.sync']);
    expect((await reload(subscription)).currentPeriodStart).toEqual(subscription.currentPeriodEnd);
    await renewAt(addMs(subscription.nextChargeAt!, 5 * MINUTE));
    await renewAt(addMs(subscription.nextChargeAt!, 10 * MINUTE));
    const orders = await renewalOrders(subscription);
    expect(orders).toHaveLength(1);
    expect(bank.chargesByOrder.get(orders[0]!.merchantReference)).toBe(1);
    expect(await reload(subscription)).toMatchObject({ status: 'ACTIVE', currentPeriodStart: subscription.currentPeriodEnd });
    expect(await app.prisma.payment.count({ where: { subscriptionId: subscription.id } })).toBe(2);
  });
});

describe('cancellation and change of plan (BR-613, BR-614)', () => {
  it('[B6-23] a cancelled plan plays until the end of the period, then locks, and is never charged', async () => {
    const premium = await plan('PREMIUM', 'MONTHLY', 49_900);
    const person = await buyer();
    const subscription = await subscribe(person, premium.id);
    const overview = await person.client.call(shop.cancelSubscription, { params: { subscriptionId: subscription.id } });
    expect(overview.items[0]).toMatchObject({ autoRenew: false, accessUntil: iso(subscription.currentPeriodEnd) });
    expect(await reload(subscription)).toMatchObject({ status: 'ACTIVE', autoRenew: false, nextChargeAt: null });
    app.clock.set(addMs(subscription.currentPeriodEnd, -MINUTE));
    expect(await hasAccess(person)).toBe(true);
    await renewAt(addMs(subscription.currentPeriodEnd, MINUTE));
    expect((await reload(subscription)).status).toBe('EXPIRED');
    expect(await hasAccess(person)).toBe(false);
    expect((await app.mail(person.user.email!))?.subject).toMatch(/your plan has ended/);
    expect((await (await now(person)).call(shop.getEntitlements)).isActive).toBe(false);
    expect(await renewalOrders(subscription)).toHaveLength(0);
  });

  it('[B6-23] a cancellation can be taken back while the period runs', async () => {
    const premium = await plan('PREMIUM', 'MONTHLY', 49_900);
    const person = await buyer();
    const subscription = await subscribe(person, premium.id);
    await person.client.call(shop.cancelSubscription, { params: { subscriptionId: subscription.id } });
    await person.client.call(shop.resumeSubscription, { params: { subscriptionId: subscription.id } });
    expect(await reload(subscription)).toMatchObject({ autoRenew: true, nextChargeAt: subscription.currentPeriodEnd });
  });

  it('[B6-23] TV-51: an upgrade counts the rest of the old period by value', async () => {
    const basic = await plan('BASIC', 'ANNUAL', 365_000);
    const premium = await plan('PREMIUM', 'WEEKLY', 35_000);
    const person = await buyer();
    const old = await subscribe(person, basic.id);
    app.clock.set(addMs(old.currentPeriodStart, 65 * DAY));
    const client = await now(person);
    const preview = await client.call(shop.previewPlanChange, {
      params: { subscriptionId: old.id },
      query: { planId: premium.id },
    });
    expect(preview).toMatchObject({
      starts: 'NOW',
      dueNow: { amountMinor: 35_000, currency: 'KGS' },
      credit: { amountMinor: 300_000, currency: 'KGS' },
      extraDays: 60,
      renewsAt: iso(addMs(app.clock.now(), 67 * DAY)),
    });
    app.clock.advance(11 * MINUTE);
    const stale = await client.fail(shop.createSubscriptionCheckout, {
      body: { planId: premium.id, renewalTermsVersion: RENEWAL_TERMS_VERSION, planChangeQuotedAt: preview.quotedAt },
    });
    expect(stale.code).toBe('CONFLICT');
    app.clock.advance(-11 * MINUTE);
    const upgraded = await subscribe(person, premium.id, { planChangeQuotedAt: preview.quotedAt });
    expect(upgraded.currentPeriodEnd).toEqual(addMs(app.clock.now(), 67 * DAY));
    expect(upgraded.nextChargeAt).toEqual(upgraded.currentPeriodEnd);
    expect(await reload(old)).toMatchObject({ status: 'SUPERSEDED', supersededById: upgraded.id, autoRenew: false, nextChargeAt: null });
    expect((await client.call(shop.getEntitlements)).tier).toBe('PREMIUM');
  });

  it('[B6-23] a downgrade waits for the period end and then renews at the new price', async () => {
    const premium = await plan('PREMIUM', 'MONTHLY', 49_900);
    const basic = await plan('BASIC', 'MONTHLY', 19_900);
    const person = await buyer();
    const subscription = await subscribe(person, premium.id);
    const preview = await person.client.call(shop.previewPlanChange, {
      params: { subscriptionId: subscription.id },
      query: { planId: basic.id },
    });
    expect(preview).toMatchObject({ starts: 'PERIOD_END', dueNow: { amountMinor: 0 }, renewalPrice: { amountMinor: 19_900 } });
    const late = await person.client.fail(shop.changePlan, {
      params: { subscriptionId: subscription.id },
      body: { planId: basic.id, quotedAt: iso(addMs(app.clock.now(), -11 * MINUTE)), renewalTermsVersion: RENEWAL_TERMS_VERSION },
    });
    expect(late.code).toBe('CONFLICT');
    await person.client.call(shop.changePlan, {
      params: { subscriptionId: subscription.id },
      body: { planId: basic.id, quotedAt: preview.quotedAt, renewalTermsVersion: RENEWAL_TERMS_VERSION },
    });
    expect(await reload(subscription)).toMatchObject({ planId: premium.id, nextPlanId: basic.id, renewalAmountMinor: 19_900 });
    await renewAt(subscription.nextChargeAt!);
    expect(await reload(subscription)).toMatchObject({ planId: basic.id, nextPlanId: null, status: 'ACTIVE' });
    const [order] = await renewalOrders(subscription);
    expect(order?.amountMinor).toBe(19_900);
  });

  it('[B6-23] BR-626: cancelling drops a waiting downgrade with its price, so the resumed plan renews as it was paid', async () => {
    const premium = await plan('PREMIUM', 'MONTHLY', 49_900);
    const basic = await plan('BASIC', 'MONTHLY', 19_900);
    const person = await buyer();
    const subscription = await subscribe(person, premium.id);
    const client = await now(person);
    const preview = await client.call(shop.previewPlanChange, { params: { subscriptionId: subscription.id }, query: { planId: basic.id } });
    await client.call(shop.changePlan, {
      params: { subscriptionId: subscription.id },
      body: { planId: basic.id, quotedAt: preview.quotedAt, renewalTermsVersion: RENEWAL_TERMS_VERSION },
    });
    await client.call(shop.cancelSubscription, { params: { subscriptionId: subscription.id } });
    expect(await reload(subscription)).toMatchObject({ autoRenew: false, nextPlanId: null, renewalAmountMinor: 49_900, renewalCurrency: 'KGS' });
    await client.call(shop.resumeSubscription, { params: { subscriptionId: subscription.id } });
    await renewAt(subscription.nextChargeAt!);
    const [order] = await renewalOrders(subscription);
    expect(order).toMatchObject({ amountMinor: 49_900, status: 'COMPLETED' });
    expect(await reload(subscription)).toMatchObject({ planId: premium.id, status: 'ACTIVE', renewalAmountMinor: 49_900 });
  });

  it('[B6-23] BR-613: a refund of the old payment takes the extra days of the upgrade back, and a failed one returns them', async () => {
    const basic = await plan('BASIC', 'ANNUAL', 365_000);
    const premium = await plan('PREMIUM', 'WEEKLY', 35_000);
    const person = await buyer();
    const old = await subscribe(person, basic.id);
    app.clock.set(addMs(old.currentPeriodStart, 65 * DAY));
    const quote = await (await now(person)).call(shop.previewPlanChange, { params: { subscriptionId: old.id }, query: { planId: premium.id } });
    const upgraded = await subscribe(person, premium.id, { planChangeQuotedAt: quote.quotedAt });
    const start = upgraded.currentPeriodStart;
    expect(upgraded).toMatchObject({ currentPeriodEnd: addMs(start, 67 * DAY), periodValueMinor: 335_000 });
    const oldPayment = await app.prisma.payment.findFirstOrThrow({ where: { subscriptionId: old.id } });
    // W2-3: the applied credit has its own columns on the new plan, not the facts of a payment.
    const upgradePayment = await app.prisma.payment.findFirstOrThrow({ where: { subscriptionId: upgraded.id } });
    expect(upgraded).toMatchObject({ upgradeCreditDays: 60, upgradeCreditTakenMs: 0n, upgradeCreditPaymentId: upgradePayment.id });
    expect(upgradePayment.verificationFacts).not.toHaveProperty('upgradeExtraDays');
    expect(old).toMatchObject({ upgradeCreditDays: 0, upgradeCreditTakenMs: 0n, upgradeCreditPaymentId: null });

    // Within the 7 paid days the refund shortens the new plan and ends nothing.
    bank.refundMode = 'refuse';
    try {
      expect((await refundAsFinance(oldPayment.id)).endsPremium).toBe(false);
      expect(await reload(upgraded)).toMatchObject({
        status: 'ACTIVE',
        currentPeriodEnd: addMs(start, 7 * DAY),
        nextChargeAt: addMs(start, 7 * DAY),
        periodValueMinor: 35_000,
        upgradeCreditTakenMs: BigInt(60 * DAY),
      });
      expect(await hasAccess(person)).toBe(true);
      await app.jobs.drain(['billing.refund']);
    } finally {
      bank.refundMode = 'ok';
    }
    expect(await app.prisma.refund.findFirstOrThrow({ where: { paymentId: oldPayment.id } })).toMatchObject({ status: 'FAILED' });
    expect(await reload(upgraded)).toMatchObject({
      currentPeriodEnd: addMs(start, 67 * DAY),
      nextChargeAt: addMs(start, 67 * DAY),
      periodValueMinor: 335_000,
      upgradeCreditDays: 60,
      upgradeCreditTakenMs: 0n,
    });

    // After the 7 paid days only extra days are left: the refund ends premium at once.
    app.clock.set(addMs(start, 10 * DAY));
    expect((await refundAsFinance(oldPayment.id)).endsPremium).toBe(true);
    expect(await reload(upgraded)).toMatchObject({
      status: 'ACTIVE',
      currentPeriodEnd: app.clock.now(),
      nextChargeAt: app.clock.now(),
      upgradeCreditTakenMs: BigInt(57 * DAY),
    });
    expect(await hasAccess(person)).toBe(false);
    await app.jobs.drain(['billing.refund']);
    expect(await app.prisma.payment.findUniqueOrThrow({ where: { id: oldPayment.id } })).toMatchObject({ status: 'REFUNDED' });
    const events = await app.prisma.entitlementEvent.findMany({
      where: { entitlement: { subscriptionId: upgraded.id } },
      orderBy: [{ occurredAt: 'asc' }, { createdAt: 'asc' }],
    });
    expect(events.map((event) => event.event)).toEqual(['PLAN_CHANGED', 'REFUNDED', 'REFUND_REVERSED', 'REFUNDED']);
  });

  it('[B6-23] BR-613: when the old plan renews while the upgrade page is open, the period it just paid is counted', async () => {
    const basic = await plan('BASIC', 'MONTHLY', 30_000);
    const premium = await plan('PREMIUM', 'MONTHLY', 60_000);
    const person = await buyer();
    const old = await subscribe(person, basic.id);
    app.clock.set(addMs(old.currentPeriodEnd, -5 * MINUTE));
    const quote = await (await now(person)).call(shop.previewPlanChange, { params: { subscriptionId: old.id }, query: { planId: premium.id } });
    expect(quote).toMatchObject({ starts: 'NOW', extraDays: 0 });
    const page = await (await now(person)).call(shop.createSubscriptionCheckout, {
      body: { planId: premium.id, renewalTermsVersion: RENEWAL_TERMS_VERSION, planChangeQuotedAt: quote.quotedAt },
    });
    await renewAt(old.currentPeriodEnd);
    expect(await reload(old)).toMatchObject({ status: 'ACTIVE', currentPeriodStart: old.currentPeriodEnd });
    await pay(page.id);
    const upgraded = await app.prisma.subscription.findFirstOrThrow({ where: { userId: person.user.id, planId: premium.id } });
    // 300.00 of 30 unused days buy 15 days of the plan at 600.00.
    expect(upgraded.currentPeriodEnd).toEqual(addMs(upgraded.currentPeriodStart, 45 * DAY));
    expect(await reload(old)).toMatchObject({ status: 'SUPERSEDED', supersededById: upgraded.id });
  });

  it('[B6-23] a refund of the plan payment ends the access at once', async () => {
    const premium = await plan('PREMIUM', 'MONTHLY', 49_900);
    const person = await buyer();
    const subscription = await subscribe(person, premium.id);
    const staff = await app.make.staff('finance');
    const payment = await app.prisma.payment.findFirstOrThrow({ where: { subscriptionId: subscription.id } });
    const preview = await staff.client.call(routes.finance.getRefundPreview, { params: { paymentId: payment.id } });
    expect(preview).toMatchObject({ endsPremium: true, clawback: { total: 0 } });
    await staff.client.call(routes.finance.refundPayment, {
      params: { paymentId: payment.id },
      body: { previewToken: preview.previewToken!, reasonCode: 'SUPPORT_COMPENSATION', reasonText: 'The buyer asked for his money back' },
    });
    expect(await reload(subscription)).toMatchObject({ status: 'REFUNDED', autoRenew: false, nextChargeAt: null });
    expect(await hasAccess(person)).toBe(false);
    const detail = await staff.client.call(routes.finance.getSubscription, { params: { subscriptionId: subscription.id } });
    expect(detail.events.map((event) => event.event)).toEqual(['PURCHASED', 'REFUNDED']);
  });
});

describe('paying again in GRACE or ON_HOLD (W2-4 CR9)', () => {
  const OTHER = 'freedom-pay-second';

  /** A second gateway on the same adapter, offered first in Kyrgyzstan for plans. */
  async function secondGateway() {
    const main = await app.prisma.paymentProvider.findUniqueOrThrow({ where: { key: PROVIDER_KEY } });
    const { id: _id, key: _key, createdAt: _created, updatedAt: _updated, config, ...fields } = main;
    const other = await app.prisma.paymentProvider.upsert({
      where: { key: OTHER },
      create: { ...fields, config: config ?? {}, key: OTHER, displayName: 'Second gateway' },
      update: { status: main.status },
    });
    await app.asSystem(() =>
      app.prisma.inTransaction((tx) =>
        app.get(IntegrationVault).set(tx, gatewayVaultKey(OTHER), { secret_key: FAKE_BANK.secretKey }, {
          reasonCode: 'TEST',
          reasonText: 'Credentials of the second fake gateway of the tests',
        }),
      ),
    );
    const route = await app.prisma.paymentRoute.findFirstOrThrow({
      where: { providerId: main.id, countryCode: 'KG', platform: 'WEB', productType: 'SUBSCRIPTION' },
    });
    await app.prisma.paymentRoute.upsert({
      where: { countryCode_platform_productType_providerId: { countryCode: 'KG', platform: 'WEB', productType: 'SUBSCRIPTION', providerId: other.id } },
      create: { providerId: other.id, countryCode: 'KG', platform: 'WEB', productType: 'SUBSCRIPTION', priority: 0, isEnabled: true },
      update: { priority: 0, isEnabled: true },
    });
    await app.prisma.paymentRoute.update({ where: { id: route.id }, data: { priority: route.priority + 1 } });
    await app.get(PaymentProvidersService).refresh();
    return async () => {
      await app.prisma.paymentRoute.update({ where: { id: route.id }, data: { priority: route.priority } });
      await app.prisma.paymentRoute.updateMany({ where: { providerId: other.id }, data: { isEnabled: false } });
      await app.get(PaymentProvidersService).refresh();
    };
  }

  it('uses the gateway of the plan when none is named, and refuses another one with CONFLICT before any money moves', async () => {
    const premium = await plan('PREMIUM', 'MONTHLY', 49_900);
    const person = await buyer();
    const subscription = await subscribe(person, premium.id);
    bank.chargeMode = 'decline';
    try {
      await renewAt(subscription.currentPeriodEnd);
    } finally {
      bank.chargeMode = 'ok';
    }
    expect((await reload(subscription)).status).toBe('IN_GRACE');
    const restore = await secondGateway();
    try {
      const options = (await (await now(person)).call(shop.listPlans)).paymentOptions.map(({ key }) => key);
      expect(options.slice(0, 2)).toEqual([OTHER, PROVIDER_KEY]);
      const [item] = (await (await now(person)).call(shop.getEntitlements)).items;
      expect(item).toMatchObject({ state: 'GRACE', planId: premium.id, providerKey: PROVIDER_KEY });

      const body = { planId: premium.id, renewalTermsVersion: RENEWAL_TERMS_VERSION };
      const refused = await (await now(person)).fail(shop.createSubscriptionCheckout, { body: { ...body, paymentOption: OTHER } });
      expect(refused.code).toBe('CONFLICT');
      expect(await app.prisma.checkoutSession.count({ where: { userId: person.user.id, providerKey: OTHER } })).toBe(0);

      // Without a named option the gateway of the plan is taken, although another one is listed first.
      const page = await (await now(person)).call(shop.createSubscriptionCheckout, { body });
      expect(await app.prisma.checkoutSession.findUniqueOrThrow({ where: { id: page.id } })).toMatchObject({ providerKey: PROVIDER_KEY });
      await pay(page.id);
      expect(await reload(subscription)).toMatchObject({ status: 'ACTIVE', chargeAttempts: 0 });
    } finally {
      await restore();
    }
  });
});

describe('personal data (BR-1430, BR-1432)', () => {
  it('exports orders, payments and plans without the card token; erasing stops every charge', async () => {
    const premium = await plan('PREMIUM', 'MONTHLY', 49_900);
    const person = await buyer();
    const subscription = await subscribe(person, premium.id);
    const pack = await coinPack(app, 100, 9_900);
    const open = await (await now(person)).call(shop.createCoinCheckout, { body: { productId: pack.id } });
    const contributors = app.get(UserDataContributors);
    const files: Record<string, string> = {};
    for (const key of ['billing', 'billing-plans']) {
      for await (const { path, content } of contributors.get(key)!.export(person.user.id)) files[path] = content.toString();
    }
    const method = await app.prisma.savedPaymentMethod.findUniqueOrThrow({ where: { id: subscription.savedPaymentMethodId! } });
    expect(JSON.parse(files['billing/payments.json']!)).toMatchObject([{ kind: 'SUBSCRIPTION_INITIAL', grossMinor: 49_900, currency: 'KGS' }]);
    expect(JSON.parse(files['billing/orders.json']!)).toHaveLength(2);
    expect(JSON.parse(files['billing/payment-methods.json']!)).toMatchObject([{ kind: method.kind, last4: method.last4 }]);
    expect(JSON.parse(files['billing/plans.json']!)).toMatchObject([{ id: subscription.id, status: 'ACTIVE', autoRenew: true }]);
    expect(Object.values(files).join('')).not.toMatch(/token|tok_/i);

    await app.prisma.inTransaction(async (tx) => {
      for (const key of ['billing', 'billing-plans']) await contributors.get(key)!.erase(tx, person.user.id);
    });
    expect(await reload(subscription)).toMatchObject({ status: 'ACTIVE', autoRenew: false, nextChargeAt: null, cancelReason: 'ACCOUNT_DELETED' });
    const erased = await app.prisma.savedPaymentMethod.findUniqueOrThrow({ where: { id: method.id } });
    expect(erased.revokedAt).not.toBeNull();
    expect(Buffer.from(erased.tokenCiphertext).equals(Buffer.from(method.tokenCiphertext))).toBe(false);
    expect((await app.prisma.checkoutSession.findUniqueOrThrow({ where: { id: open.id } })).status).toBe('CANCELLED');
    await renewAt(subscription.currentPeriodEnd);
    expect(await renewalOrders(subscription)).toHaveLength(0);
    expect((await reload(subscription)).status).toBe('EXPIRED');
  });
});

describe('the gateway in test mode (TV-23)', () => {
  beforeAll(() => connectFakeBank(app, 'SANDBOX'));
  afterAll(() => connectFakeBank(app, 'ACTIVE'));

  it('[B6-22] gives a test plan to a test account only; a sandbox payment of anybody else delivers nothing', async () => {
    const premium = await plan('PREMIUM', 'MONTHLY', 49_900);
    const body = { planId: premium.id, renewalTermsVersion: RENEWAL_TERMS_VERSION };
    const person = await buyer();
    expect((await (await now(person)).fail(shop.createSubscriptionCheckout, { body })).code).toBe('PRODUCT_NOT_AVAILABLE');
    const tester = await app.make.signedIn({ platform: 'WEB', countryCode: 'KG', data: { isTestAccount: true } });
    expect(await subscribe(tester, premium.id)).toMatchObject({ status: 'ACTIVE', isTest: true, environment: 'SANDBOX' });
    expect(await hasAccess(tester)).toBe(true);

    // An order of the test mode that an ordinary account holds anyway, for example one opened before this rule.
    const actor = await app.asPerson({ client: await now(person) }, () => Promise.resolve(app.get(ContextService).user()));
    const page = await app.as(
      { ...actor, isTestAccount: true },
      () => app.get(SubscriptionsService).checkout({ ...actor, isTestAccount: true }, { countryCode: 'KG', platform: 'WEB' }, { ...body, acceptDoubleBilling: false }),
      { idempotency: { key: randomUUID(), requestHash: 'a'.repeat(64) } },
    );
    await pay(page.id);
    const order = await app.prisma.checkoutSession.findUniqueOrThrow({ where: { id: page.id } });
    expect(await app.prisma.payment.findUniqueOrThrow({ where: { id: order.paymentId! } })).toMatchObject({
      status: 'COMPLETED',
      isTest: true,
      subscriptionId: null,
    });
    expect(await app.prisma.subscription.count({ where: { userId: person.user.id } })).toBe(0);
    expect(await hasAccess(person)).toBe(false);
  });
});
