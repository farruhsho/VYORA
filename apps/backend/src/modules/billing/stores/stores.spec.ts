/**
 * In-app purchases of the stores, end to end over HTTP with a real database. Everything that Apple or Google would sign
 * is signed here with TEST ONLY keys (fixtures/README.md); Apple's own verification code runs unchanged against a test
 * root, and the Google calls go to a stand-in of SafeHttpClient. No network.
 */
import { routes } from '@platform/contracts';
import { createHash, generateKeyPairSync, randomUUID, sign, verify, X509Certificate, type KeyObject } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { TestApp } from '../../../../test/harness';
import { IntegrationVault } from '../../../kernel/integrations/integration-vault';
import { SafeHttpClient } from '../../../kernel/http-client/safe-http.client';
import { AppleRoots } from './apple-store.client';
import { fromMilliunits } from './store-purchases.service';
import { AppStoreNotificationsHandler, GooglePlayNotificationsHandler } from './store-webhooks';

const { monetization, webhooks } = routes;
const pem = (name: string) => readFileSync(join(__dirname, 'fixtures', name), 'utf8');
const der = (name: string) => new X509Certificate(pem(name)).raw.toString('base64');
const TEST_ROOT_SHA256 = createHash('sha256').update(new X509Certificate(pem('root.pem')).raw).digest('hex');
const LEAF_KEY = pem('leaf.key.pem');
const BUNDLE = 'com.dastovia.app';
const PACKAGE = 'com.dastovia.app';
const AUDIENCE = 'https://api.example.test/webhooks/google-play';
const PUSH_ACCOUNT = 'pubsub-push@example-test.iam.gserviceaccount.com';
const APPLE_SKU = 'com.dastovia.coins.test100';
const GOOGLE_SKU = 'coins.test100';

const googleSigner = generateKeyPairSync('rsa', { modulusLength: 2048 });
const playAccount = generateKeyPairSync('rsa', { modulusLength: 2048 });

/** Google's endpoints, answered in this process. */
const play = {
  purchases: new Map<string, Record<string, unknown>>(),
  consumed: [] as string[],
  /** What purchases.voidedpurchases lists. */
  voided: [] as Record<string, unknown>[],
  tokenRequests: 0,
};
const fakeHttp = {
  request(url: string, opts: { method?: string; body?: string | Buffer }) {
    const json = (status: number, value: unknown) =>
      Promise.resolve({ status, headers: {}, body: Buffer.from(JSON.stringify(value ?? {})) });
    if (url === 'https://oauth2.googleapis.com/token') {
      play.tokenRequests += 1;
      const assertion = new URLSearchParams(String(opts.body)).get('assertion') ?? '';
      const [head = '', body = '', signature = ''] = assertion.split('.');
      const ok = createVerifyOk(`${head}.${body}`, signature, playAccount.publicKey);
      return ok ? json(200, { access_token: 'test-access-token', expires_in: 3600 }) : json(400, { error: 'invalid_grant' });
    }
    if (url === 'https://www.googleapis.com/oauth2/v3/certs') {
      return json(200, { keys: [{ ...googleSigner.publicKey.export({ format: 'jwk' }), kid: 'g1', alg: 'RS256', use: 'sig' }] });
    }
    if (/\/applications\/[^/]+\/purchases\/voidedpurchases\?/.test(url)) {
      return json(200, { voidedPurchases: play.voided });
    }
    const match = /\/applications\/([^/]+)\/purchases\/products\/([^/]+)\/tokens\/([^/:]+)(:consume)?$/.exec(url);
    if (match) {
      const [, pkg, sku, token, consume] = match.map((part) => (part ? decodeURIComponent(part) : part));
      const purchase = pkg === PACKAGE ? play.purchases.get(`${sku}|${token}`) : undefined;
      if (!purchase) return json(404, { error: { code: 404 } });
      if (consume) {
        play.consumed.push(token!);
        purchase.consumptionState = 1;
        return json(200, {});
      }
      return json(200, purchase);
    }
    return json(404, {});
  },
};

function createVerifyOk(data: string, signature: string, key: KeyObject): boolean {
  try {
    return verify('sha256', Buffer.from(data), key, Buffer.from(signature, 'base64url'));
  } catch {
    return false;
  }
}

const part = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');

/** A JWS as StoreKit 2 signs it: ES256 over header.payload, with the x5c chain. */
function appleJws(payload: Record<string, unknown>, { leaf = 'leaf.pem', root = 'root.pem' } = {}) {
  const head = `${part({ alg: 'ES256', x5c: [der(leaf), der('intermediate.pem'), der(root)] })}.${part(payload)}`;
  const signature = sign('sha256', Buffer.from(head), { key: LEAF_KEY, dsaEncoding: 'ieee-p1363' });
  return `${head}.${signature.toString('base64url')}`;
}

function appleTransaction(fields: Record<string, unknown> = {}) {
  const id = String(Math.floor(Math.random() * 1e15));
  return {
    transactionId: id,
    originalTransactionId: id,
    bundleId: BUNDLE,
    productId: APPLE_SKU,
    purchaseDate: Date.now(),
    signedDate: Date.now(),
    quantity: 1,
    type: 'Consumable',
    inAppOwnershipType: 'PURCHASED',
    environment: 'Sandbox',
    storefront: 'KGZ',
    storefrontId: '143567',
    price: 1990,
    currency: 'USD',
    transactionReason: 'PURCHASE',
    ...fields,
  };
}

function pushToken(claims: Record<string, unknown> = {}, key = googleSigner.privateKey) {
  const now = Math.floor(Date.now() / 1000);
  const head = `${part({ alg: 'RS256', kid: 'g1', typ: 'JWT' })}.${part({
    iss: 'https://accounts.google.com',
    aud: AUDIENCE,
    email: PUSH_ACCOUNT,
    email_verified: true,
    iat: now,
    exp: now + 600,
    ...claims,
  })}`;
  return `${head}.${sign('sha256', Buffer.from(head), key).toString('base64url')}`;
}

function pushBody(notification: Record<string, unknown>) {
  return JSON.stringify({
    message: {
      messageId: randomUUID(),
      data: Buffer.from(JSON.stringify({ version: '1.0', packageName: PACKAGE, eventTimeMillis: String(Date.now()), ...notification })).toString('base64'),
    },
    subscription: 'projects/test/subscriptions/play',
  });
}

let app: TestApp;
const reason = { reasonCode: 'TEST' as const, reasonText: 'Store spec' };

beforeAll(async () => {
  app = await TestApp.start({
    override: (builder) =>
      builder
        .overrideProvider(AppleRoots)
        .useValue({ fingerprints: () => [TEST_ROOT_SHA256] })
        .overrideProvider(SafeHttpClient)
        .useValue(fakeHttp),
  });
  await app.asSystem(() =>
    app.prisma.inTransaction(async (tx) => {
      const product = await tx.product.create({
        data: { sku: `test.store.coins.${randomUUID().slice(0, 8)}`, type: 'COIN_PACK', coins: 100, isActive: true },
      });
      await tx.productStoreSku.createMany({
        data: [
          { productId: product.id, store: 'APPLE', storeProductId: APPLE_SKU },
          { productId: product.id, store: 'GOOGLE', storeProductId: GOOGLE_SKU },
        ],
      });
      await tx.pricePoint.create({
        data: { productId: product.id, store: 'GOOGLE', countryCode: 'ZZ', currency: 'USD', amountMinor: 199, effectiveFrom: new Date(0) },
      });
    }),
  );
});
afterAll(() => app.close());

async function configureStores() {
  await app.asSystem(() =>
    app.prisma.inTransaction(async (tx) => {
      const vault = app.get(IntegrationVault);
      await vault.set(
        tx,
        'apple-app-store',
        {
          bundle_id: BUNDLE,
          app_apple_id: '1234567890',
          issuer_id: 'test-issuer',
          key_id: 'TESTKEY123',
          private_key_pem: generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
        },
        reason,
      );
      await vault.set(
        tx,
        'google-play',
        {
          package_name: PACKAGE,
          service_account_json: JSON.stringify({
            client_email: 'play-api@example-test.iam.gserviceaccount.com',
            private_key: playAccount.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
          }),
          rtdn_audience: AUDIENCE,
          rtdn_service_account: PUSH_ACCOUNT,
        },
        reason,
      );
    }),
  );
}

async function switchSales(status: 'SANDBOX' | 'DISABLED' | 'AWAITING_CONFIGURATION') {
  await app.prisma.paymentProvider.updateMany({ where: { key: { in: ['apple-app-store', 'google-play'] } }, data: { status } });
  await app.get(AppStoreNotificationsHandler).refreshStatus();
  await app.get(GooglePlayNotificationsHandler).refreshStatus();
}

const testBuyer = () => app.make.signedIn({ data: { isTestAccount: true } });

describe('store purchases', () => {
  it('answer "awaiting configuration" without credentials or while the owner keeps sales off, never a fake success', async () => {
    const { client } = await testBuyer();
    const apple = await client.fail(monetization.submitApplePurchase, { body: { signedTransaction: appleJws(appleTransaction()) } });
    expect([apple.status, apple.code]).toEqual([503, 'INTEGRATION_AWAITING_CONFIGURATION']);
    const google = await client.fail(monetization.submitGooglePurchase, { body: { storeProductId: GOOGLE_SKU, purchaseToken: 'x' } });
    expect([google.status, google.code]).toEqual([503, 'INTEGRATION_AWAITING_CONFIGURATION']);
    const hook = await app.client().send(webhooks.receiveAppStore, { rawBody: '{}' });
    expect(hook.status).toBe(503);

    await configureStores();
    await switchSales('DISABLED');
    expect((await client.fail(monetization.submitApplePurchase, { body: { signedTransaction: appleJws(appleTransaction()) } })).code).toBe(
      'INTEGRATION_AWAITING_CONFIGURATION',
    );
  });

  it('credits an App Store coin pack once, through the ledger, and refuses what Apple did not sign', async () => {
    await configureStores();
    await switchSales('SANDBOX');
    const { client, user } = await testBuyer();
    const transaction = appleTransaction({ appAccountToken: user.billingUuid });
    const signedTransaction = appleJws(transaction);
    const first = await client.call(monetization.submitApplePurchase, { body: { signedTransaction } });
    expect(first.status).toBe('COMPLETED');
    expect(first.wallet.test).toBe(100);
    const again = await client.call(monetization.submitApplePurchase, { body: { signedTransaction } });
    expect(again.payment?.id).toBe(first.payment?.id);
    expect(again.wallet.test).toBe(100);
    const payment = await app.prisma.payment.findFirstOrThrow({ where: { providerTransactionId: transaction.transactionId } });
    expect(payment).toMatchObject({ provider: 'APPLE', grossMinor: 199, currency: 'USD', isTest: true, status: 'COMPLETED' });
    expect(await app.prisma.coinLot.count({ where: { paymentId: payment.id } })).toBe(1);

    const stranger = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
    const [head, body] = appleJws(appleTransaction()).split('.');
    const forged = `${head}.${body}.${sign('sha256', Buffer.from(`${head}.${body}`), { key: stranger.privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url')}`;
    for (const signed of [
      forged,
      appleJws(appleTransaction(), { leaf: 'leaf-no-oid.pem' }),
      appleJws(appleTransaction({ bundleId: 'com.other.app' })),
      appleJws(appleTransaction({ environment: 'Xcode' })),
      // More than one unit: refused, not under-credited.
      appleJws(appleTransaction({ appAccountToken: user.billingUuid, quantity: 3, price: 5970 })),
    ]) {
      const refused = await client.fail(monetization.submitApplePurchase, { body: { signedTransaction: signed } });
      expect([refused.status, refused.code]).toEqual([422, 'PURCHASE_NOT_VERIFIED']);
    }
  });

  it('sends a purchase to the account the app named, and takes the coins back when Apple refunds it', async () => {
    await configureStores();
    await switchSales('SANDBOX');
    const { client } = await testBuyer();
    const { client: ownerClient, user: owner } = await testBuyer();
    const transaction = appleTransaction({ appAccountToken: owner.billingUuid });
    const answer = await client.call(monetization.submitApplePurchase, { body: { signedTransaction: appleJws(transaction) } });
    expect(answer).toMatchObject({ status: 'CREDITED_OTHER_ACCOUNT', payment: null });
    expect((await ownerClient.call(monetization.submitApplePurchase, { body: { signedTransaction: appleJws(transaction) } })).wallet.test).toBe(100);

    const notification = {
      notificationType: 'REFUND',
      notificationUUID: randomUUID(),
      version: '2.0',
      signedDate: Date.now(),
      data: {
        bundleId: BUNDLE,
        appAppleId: 1234567890,
        environment: 'Sandbox',
        signedTransactionInfo: appleJws({ ...transaction, revocationDate: Date.now(), revocationReason: 0 }),
      },
    };
    const rawBody = JSON.stringify({ signedPayload: appleJws(notification) });
    expect((await app.client().send(webhooks.receiveAppStore, { rawBody })).status).toBe(200);
    await app.jobs.drain();
    const payment = await app.prisma.payment.findFirstOrThrow({ where: { providerTransactionId: transaction.transactionId } });
    expect(payment.status).toBe('REFUNDED');
    expect((await ownerClient.call(routes.wallet.getWallet)).test).toBe(0);
    // StoreKit then hands the app the revoked transaction, which it reports: the same refund, not a second one.
    const revoked = appleJws({ ...transaction, revocationDate: Date.now(), revocationReason: 0 });
    expect((await ownerClient.call(monetization.submitApplePurchase, { body: { signedTransaction: revoked } })).wallet.test).toBe(0);
    expect(await app.prisma.refund.count({ where: { paymentId: payment.id } })).toBe(1);
    expect(await app.prisma.reconciliationItem.count({ where: { entityId: payment.id, issue: 'REFUND_MISMATCH' } })).toBe(0);
    const forged = JSON.stringify({ signedPayload: appleJws(notification, { root: 'intermediate.pem' }) });
    expect((await app.client().send(webhooks.receiveAppStore, { rawBody: forged })).status).toBe(400);
  });

  it('verifies a Google Play purchase with the API, credits it once and consumes it; a voided purchase takes the coins back', async () => {
    await configureStores();
    await switchSales('SANDBOX');
    const { client, user } = await testBuyer();
    const token = `token-${randomUUID()}`;
    const orderId = `GPA.${Math.floor(Math.random() * 1e12)}`;
    play.purchases.set(`${GOOGLE_SKU}|${token}`, {
      orderId,
      purchaseState: 0,
      consumptionState: 0,
      acknowledgementState: 0,
      purchaseTimeMillis: String(Date.now()),
      purchaseType: 0,
      regionCode: 'KG',
      obfuscatedExternalAccountId: user.playObfuscatedAccountId ?? undefined,
    });
    const body = { storeProductId: GOOGLE_SKU, purchaseToken: token };
    const first = await client.call(monetization.submitGooglePurchase, { body });
    expect(first).toMatchObject({ status: 'COMPLETED', wallet: { test: 100 } });
    expect(play.consumed).toContain(token);
    expect((await client.call(monetization.submitGooglePurchase, { body })).wallet.test).toBe(100);
    const unknown = await client.fail(monetization.submitGooglePurchase, { body: { storeProductId: GOOGLE_SKU, purchaseToken: 'unknown' } });
    expect(unknown.code).toBe('PURCHASE_NOT_VERIFIED');

    const voided = pushBody({ voidedPurchaseNotification: { purchaseToken: token, orderId, productType: 2, refundType: 1 } });
    const refused = await app.client().send(webhooks.receiveGooglePlay, { rawBody: voided, headers: { authorization: `Bearer ${pushToken({ aud: 'https://other.example' })}` } });
    expect(refused.status).toBe(400);
    // A void that Google's own list does not have is not applied, however well the push is signed.
    const unconfirmed = await app.client().send(webhooks.receiveGooglePlay, { rawBody: voided, headers: { authorization: `Bearer ${pushToken()}` } });
    expect(unconfirmed.status).toBe(200);
    await app.jobs.drain();
    expect((await client.call(routes.wallet.getWallet)).test).toBe(100);

    play.voided.push({ purchaseToken: token, orderId, voidedTimeMillis: String(Date.now()), voidedSource: 0, voidedReason: 1 });
    const again = pushBody({ voidedPurchaseNotification: { purchaseToken: token, orderId, productType: 2, refundType: 1 } });
    const accepted = await app.client().send(webhooks.receiveGooglePlay, { rawBody: again, headers: { authorization: `Bearer ${pushToken()}` } });
    expect(accepted.status).toBe(200);
    await app.jobs.drain();
    expect((await client.call(routes.wallet.getWallet)).test).toBe(0);
  });

  it('voids a Google purchase that had no order id by its token, and refuses promo and multi-unit purchases', async () => {
    await configureStores();
    await switchSales('SANDBOX');
    const { client, user } = await testBuyer();
    const base = {
      purchaseState: 0,
      consumptionState: 0,
      acknowledgementState: 0,
      purchaseTimeMillis: String(Date.now()),
      purchaseType: 0,
      regionCode: 'KG',
      obfuscatedExternalAccountId: user.playObfuscatedAccountId ?? undefined,
    };
    const token = `token-${randomUUID()}`;
    play.purchases.set(`${GOOGLE_SKU}|${token}`, { ...base });
    expect((await client.call(monetization.submitGooglePurchase, { body: { storeProductId: GOOGLE_SKU, purchaseToken: token } })).wallet.test).toBe(100);
    play.voided.push({ purchaseToken: token, voidedTimeMillis: String(Date.now()) });
    const voided = pushBody({ voidedPurchaseNotification: { purchaseToken: token, orderId: 'GPA.0000-unknown', productType: 2, refundType: 1 } });
    expect((await app.client().send(webhooks.receiveGooglePlay, { rawBody: voided, headers: { authorization: `Bearer ${pushToken()}` } })).status).toBe(200);
    await app.jobs.drain();
    expect((await client.call(routes.wallet.getWallet)).test).toBe(0);

    const promo = `token-${randomUUID()}`;
    play.purchases.set(`${GOOGLE_SKU}|${promo}`, { ...base, orderId: `GPA.${Date.now()}`, purchaseType: 1 });
    const refusedPromo = await client.fail(monetization.submitGooglePurchase, { body: { storeProductId: GOOGLE_SKU, purchaseToken: promo } });
    expect([refusedPromo.status, refusedPromo.code]).toEqual([503, 'INTEGRATION_AWAITING_CONFIGURATION']);
    const many = `token-${randomUUID()}`;
    play.purchases.set(`${GOOGLE_SKU}|${many}`, { ...base, orderId: `GPA.${Date.now() + 1}`, quantity: 3 });
    expect((await client.fail(monetization.submitGooglePurchase, { body: { storeProductId: GOOGLE_SKU, purchaseToken: many } })).code).toBe(
      'PURCHASE_NOT_VERIFIED',
    );
    expect(play.consumed).not.toContain(promo);
    expect(play.consumed).not.toContain(many);
    expect((await client.call(routes.wallet.getWallet)).test).toBe(0);
  });

  it('turns Apple milliunits into minor units of the currency', () => {
    expect(fromMilliunits(1990, 'USD')).toBe(199);
    expect(fromMilliunits(990_000, 'KGS')).toBe(99_000);
    expect(fromMilliunits(1_200_000, 'JPY')).toBe(1200);
  });
});
