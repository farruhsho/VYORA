import { randomInt } from 'node:crypto';
import type { TestApp } from '../../../test/harness';
import { IntegrationVault } from '../../kernel/integrations/integration-vault';
import { gatewayVaultKey } from './freedompay.adapter';
import { fpReplyXml, fpSignature, fpText, fpVerify, toDecimal, toXml, type FpFields } from './freedompay.protocol';
import { GatewayUnreachableError, type GatewayAnswer } from './gateway-http';
import { PaymentProvidersService } from './payment-providers.service';

/**
 * A Freedom Pay of the tests, flagged as such: it speaks the real wire format (signed form fields in, signed XML out)
 * over an in-process transport, and keeps its own books. Nothing here runs outside the tests.
 */
export const FAKE_BANK = { isTest: true, merchantId: '550011', secretKey: 'fake-bank-secret-only-for-tests' } as const;
export const PROVIDER_KEY = 'freedom-pay';

interface BankRefund {
  id: string;
  amountMinor: number;
  status: 'ok' | 'failed';
}
interface BankOrder {
  orderId: string;
  paymentId: string;
  amountMinor: number;
  currency: string;
  status: 'new' | 'ok' | 'failed' | 'pending';
  captured: boolean;
  testing: boolean;
  cardToken: string | null;
  refunds: BankRefund[];
  /** TV-48: what the status request says instead of the order amount. */
  reportedAmount: string | null;
  paidAt: Date | null;
}

export class FakeBank {
  readonly orders = new Map<string, BankOrder>();
  /** Script name → number of calls. */
  readonly calls = new Map<string, number>();
  readonly initsByOrder = new Map<string, number>();
  /** Charges of a saved card, by merchant reference. */
  readonly chargesByOrder = new Map<string, number>();
  /** The clock of the test, for the payment time the bank reports. */
  clock: () => Date = () => new Date();
  /**
   * What the next refund call does: answer, refuse, take the refund and then not answer (TV-58), or lose the request on
   * its way, so that the bank never knows the refund.
   */
  refundMode: 'ok' | 'refuse' | 'timeout' | 'lost' = 'ok';
  /** What the next charge of a saved card does. */
  chargeMode: 'ok' | 'decline' | 'timeout' = 'ok';
  /** Nothing answers at all. */
  isDown = false;
  private next = randomInt(1_000_000, 9_000_000);

  /** The transport of `GatewayHttp`. */
  async postForm(url: string, fields: readonly (readonly [string, string])[]): Promise<GatewayAnswer> {
    await Promise.resolve();
    const script = scriptOf(url);
    this.calls.set(script, (this.calls.get(script) ?? 0) + 1);
    if (this.isDown) throw new GatewayUnreachableError('The fake bank is down');
    const form: FpFields = fields;
    if (!fpVerify(script, form, FAKE_BANK.secretKey) || fpText(form, 'pg_merchant_id') !== FAKE_BANK.merchantId) {
      return this.answer(script, [['pg_status', 'error'], ['pg_error_code', '9998'], ['pg_error_description', 'Wrong signature']]);
    }
    switch (script) {
      case 'init_payment.php':
        return this.init(script, form);
      case 'get_status3.php':
        return this.status(script, form);
      case 'revoke.php':
        return this.revoke(script, form);
      case 'init':
        return this.cardInit(script, form);
      case 'direct':
        return this.cardDirect(script, form);
      default:
        return { status: 404, body: 'not found' };
    }
  }

  /** The buyer pays on the page of the bank. */
  pay(orderId: string, outcome: 'ok' | 'failed' | 'pending' = 'ok'): BankOrder {
    const order = this.orders.get(orderId);
    if (!order) throw new Error(`The fake bank has no order ${orderId}`);
    order.status = outcome;
    order.captured = outcome === 'ok';
    order.cardToken = outcome === 'ok' ? `tok_${order.paymentId}` : null;
    order.paidAt = this.clock();
    return order;
  }

  /** Somebody refunds in the merchant portal of the bank, without our API. */
  refundAtPortal(orderId: string, amountMinor: number): void {
    this.orders.get(orderId)!.refunds.push({ id: String(this.next++), amountMinor, status: 'ok' });
  }

  /** The signed form the bank posts to our result URL. */
  callback(orderId: string, overrides: Record<string, string> = {}): string {
    const order = this.orders.get(orderId)!;
    const fields: [string, string][] = [
      ['pg_order_id', order.orderId],
      ['pg_payment_id', order.paymentId],
      ['pg_amount', toDecimal(order.amountMinor, order.currency)],
      ['pg_currency', order.currency],
      ['pg_result', order.status === 'ok' ? '1' : '0'],
      ['pg_testing_mode', order.testing ? '1' : '0'],
      ['pg_salt', `salt${randomInt(1_000_000)}`],
      ...Object.entries(overrides),
    ];
    fields.push(['pg_sig', fpSignature(PROVIDER_KEY, fields, FAKE_BANK.secretKey)]);
    return new URLSearchParams(fields).toString();
  }

  private init(script: string, form: FpFields): GatewayAnswer {
    const orderId = fpText(form, 'pg_order_id')!;
    this.initsByOrder.set(orderId, (this.initsByOrder.get(orderId) ?? 0) + 1);
    const currency = fpText(form, 'pg_currency') ?? 'KGS';
    let order = this.orders.get(orderId);
    if (!order) {
      order = {
        orderId,
        paymentId: String(this.next++),
        amountMinor: Math.round(Number(fpText(form, 'pg_amount')) * 100),
        currency,
        status: 'new',
        captured: false,
        testing: fpText(form, 'pg_testing_mode') === '1',
        cardToken: null,
        refunds: [],
        reportedAmount: null,
        paidAt: null,
      };
      this.orders.set(orderId, order);
    }
    return this.answer(script, [
      ['pg_status', 'ok'],
      ['pg_payment_id', order.paymentId],
      ['pg_redirect_url', `https://customer.freedompay.kg/pay.html?customer=${order.paymentId}`],
      ['pg_redirect_url_type', 'need data'],
    ]);
  }

  private status(script: string, form: FpFields): GatewayAnswer {
    const byOrder = fpText(form, 'pg_order_id');
    const byPayment = fpText(form, 'pg_payment_id');
    const order = byOrder ? this.orders.get(byOrder) : [...this.orders.values()].find((item) => item.paymentId === byPayment);
    if (!order) return this.answer(script, [['pg_status', 'error'], ['pg_error_code', '340'], ['pg_error_description', 'Payment not found']]);
    const refunded = order.refunds.filter((refund) => refund.status === 'ok').reduce((sum, refund) => sum + refund.amountMinor, 0);
    return this.answer(script, [
      ['pg_status', 'ok'],
      ['pg_payment_id', order.paymentId],
      ['pg_order_id', order.orderId],
      ['pg_amount', order.reportedAmount ?? toDecimal(order.amountMinor, order.currency)],
      ['pg_currency', order.currency],
      ['pg_payment_status', order.status === 'new' ? 'pending' : order.status],
      ['pg_captured', order.captured ? '1' : '0'],
      ['pg_testing_mode', order.testing ? '1' : '0'],
      ['pg_payment_method', 'bankcard'],
      ['pg_card_pan', '4405-62XX-XXXX-1234'],
      ['pg_card_exp', '12/30'],
      ...(order.cardToken ? ([['pg_card_token', order.cardToken]] as [string, string][]) : []),
      ['pg_payment_date', bishkekTime(order.paidAt ?? this.clock())],
      ['pg_refund_amount', toDecimal(refunded, order.currency)],
      ...(order.refunds.length === 0
        ? []
        : ([
            [
              'pg_refund_payments',
              order.refunds.map((refund): [string, FpFields] => [
                'pg_refund_payment',
                [
                  ['pg_payment_id', refund.id],
                  ['pg_amount', toDecimal(refund.amountMinor, order.currency)],
                  ['pg_payment_status', refund.status],
                  ['pg_payment_date', bishkekTime(this.clock())],
                ],
              ]),
            ],
          ] as [string, FpFields][])),
    ]);
  }

  private revoke(script: string, form: FpFields): GatewayAnswer {
    const order = [...this.orders.values()].find((item) => item.paymentId === fpText(form, 'pg_payment_id'));
    if (!order) return this.answer(script, [['pg_status', 'error'], ['pg_error_description', 'Payment not found']]);
    if (this.refundMode === 'lost') throw new GatewayUnreachableError('The refund never reached the fake bank');
    if (this.refundMode === 'refuse') {
      return this.answer(script, [['pg_status', 'error'], ['pg_error_code', '600'], ['pg_error_description', 'Refund refused']]);
    }
    const amountMinor = Math.round(Number(fpText(form, 'pg_refund_amount') ?? '0') * 100) || order.amountMinor;
    order.refunds.push({ id: String(this.next++), amountMinor, status: 'ok' });
    if (this.refundMode === 'timeout') throw new GatewayUnreachableError('The fake bank took the refund and never answered');
    return this.answer(script, [['pg_status', 'ok']]);
  }

  private cardInit(script: string, form: FpFields): GatewayAnswer {
    const orderId = fpText(form, 'pg_order_id')!;
    let order = this.orders.get(orderId);
    if (!order) {
      order = {
        orderId,
        paymentId: String(this.next++),
        amountMinor: Math.round(Number(fpText(form, 'pg_amount')) * 100),
        currency: fpText(form, 'pg_currency') ?? 'KGS',
        status: 'new',
        captured: false,
        testing: false,
        cardToken: fpText(form, 'pg_card_token'),
        refunds: [],
        reportedAmount: null,
        paidAt: null,
      };
      this.orders.set(orderId, order);
    }
    return this.answer(script, [['pg_status', 'ok'], ['pg_payment_id', order.paymentId]]);
  }

  private cardDirect(script: string, form: FpFields): GatewayAnswer {
    const order = [...this.orders.values()].find((item) => item.paymentId === fpText(form, 'pg_payment_id'))!;
    this.chargesByOrder.set(order.orderId, (this.chargesByOrder.get(order.orderId) ?? 0) + 1);
    order.paidAt = this.clock();
    if (this.chargeMode === 'timeout') {
      order.status = 'ok';
      order.captured = true;
      throw new GatewayUnreachableError('The fake bank charged the card and never answered');
    }
    order.status = this.chargeMode === 'ok' ? 'ok' : 'failed';
    order.captured = this.chargeMode === 'ok';
    return this.answer(script, [
      ['pg_status', 'ok'],
      ['pg_payment_id', order.paymentId],
      ['pg_payment_status', order.status],
      ['pg_captured', order.captured ? '1' : '0'],
      ['pg_amount', toDecimal(order.amountMinor, order.currency)],
      ['pg_currency', order.currency],
      ...(order.cardToken ? ([['pg_card_token', order.cardToken]] as [string, string][]) : []),
    ]);
  }

  private answer(script: string, fields: FpFields): GatewayAnswer {
    const flat = fields.every(([, value]) => typeof value === 'string');
    const body = flat ? fpReplyXml(script, fields, FAKE_BANK.secretKey) : toXml(signed(script, fields));
    return { status: 200, body };
  }
}

/** Nested answers are signed over the flattened names, as the PHP example of the bank does. */
function signed(script: string, fields: FpFields): FpFields {
  const salted: FpFields = [...fields, ['pg_salt', `salt${randomInt(1_000_000)}`]];
  return [...salted, ['pg_sig', fpSignature(script, salted, FAKE_BANK.secretKey)]];
}

/** `pg_payment_date` is local time of Bishkek, UTC+6. */
const bishkekTime = (at: Date) => new Date(at.getTime() + 6 * 3_600_000).toISOString().slice(0, 19).replace('T', ' ');

function scriptOf(url: string): string {
  const path = new URL(url).pathname;
  if (path.endsWith('/card/init')) return 'init';
  if (path.endsWith('/card/direct')) return 'direct';
  return path.split('/').pop()!;
}

/** Freedom Pay with the credentials of the fake bank, ACTIVE, on the web in Kyrgyzstan for coins and plans. */
export async function connectFakeBank(app: TestApp, status: 'ACTIVE' | 'SANDBOX' = 'ACTIVE'): Promise<void> {
  await app.asSystem(() =>
    app.prisma.inTransaction((tx) =>
      app.get(IntegrationVault).set(tx, gatewayVaultKey(PROVIDER_KEY), { secret_key: FAKE_BANK.secretKey }, {
        reasonCode: 'TEST',
        reasonText: 'Credentials of the fake bank of the tests',
      }),
    ),
  );
  const provider = await app.prisma.paymentProvider.update({
    where: { key: PROVIDER_KEY },
    data: { status, config: { merchantId: FAKE_BANK.merchantId }, currencies: ['KGS', 'USD'] },
  });
  await app.prisma.paymentRoute.updateMany({ where: { providerId: provider.id, countryCode: 'KG', platform: 'WEB' }, data: { isEnabled: true } });
  await app.get(PaymentProvidersService).refresh();
}

/** One active coin pack with a som price for Kyrgyzstan, and a USD price for every other country. */
export async function coinPack(
  app: TestApp,
  coins: number,
  amountMinor: number,
  options: { firstOffer?: boolean; currency?: string; countryCode?: string } = {},
) {
  return app.prisma.product.create({
    data: {
      sku: `test_coins_${coins}_${randomInt(1_000_000)}`,
      type: 'COIN_PACK',
      coins,
      isFirstPurchaseOffer: options.firstOffer ?? false,
      isActive: true,
      pricePoints: {
        create: [
          {
            store: 'GATEWAY',
            countryCode: options.countryCode ?? 'KG',
            currency: options.currency ?? 'KGS',
            amountMinor,
            effectiveFrom: new Date(app.clock.now().getTime() - 60_000),
          },
        ],
      },
    },
  });
}
