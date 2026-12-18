import type { IntegrationStatus, PaymentMethodKind } from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import { AppError } from '../../common/errors/app-error';
import { AppConfig } from '../../config/app-config.service';
import { Clock } from '../../kernel/clock/clock';
import { RawReply } from '../../kernel/http/raw-reply';
import { IntegrationVault } from '../../kernel/integrations/integration-vault';
import type {
  CheckoutFailureCode,
  CheckoutOrder,
  HostedCheckout,
  HostedCheckoutAdapter,
  PaymentProviderView,
  ProviderRefund,
  PurchaseTruth,
  RawCallback,
  SavedMethodCharge,
  SavedMethodTruth,
  StorePurchaseRef,
} from './billing.types';
import {
  fpList,
  fpReplyXml,
  fpSigned,
  fpText,
  fpVerify,
  fromDecimal,
  parseForm,
  parseXml,
  toDecimal,
  type FpFields,
} from './freedompay.protocol';
import { GatewayHttp, GatewayRefusedError, GatewayUnreachableError } from './gateway-http';

const API = 'https://api.freedompay.kg';
const TIMEOUT_MS = 15_000;
/** The bank keeps a payment page between 5 minutes and 7 days. */
const MIN_LIFETIME_S = 300;
const MAX_LIFETIME_S = 604_800;
/** Payment dates of the bank carry no zone; Freedom Pay Kyrgyzstan works in Bishkek time. UNVERIFIED until the sandbox. */
const BANK_OFFSET = '+06:00';

/** Vault key of a gateway contract (`integration_credentials.integration_key`). */
export const gatewayVaultKey = (providerKey: string) => `gateway-${providerKey}`;

/**
 * Hosted page of Freedom Pay (BR-416, research/payments-kyrgyzstan-2026-12.md 4.1). Its callback is signed with MD5 only,
 * so the callback yields nothing but our order number; `get_status3.php` and the comparison with our order decide.
 * Without a merchant id and secret key it answers AWAITING_CONFIGURATION and calls nobody.
 */
@Injectable()
export class FreedomPayAdapter implements HostedCheckoutAdapter {
  readonly adapterKey = 'freedompay';
  readonly store = 'GATEWAY' as const;
  readonly name = 'Freedom Pay';
  readonly configFields = ['merchantId'] as const;
  readonly capabilities = {
    threeDs: true,
    authCapture: false,
    refunds: true,
    partialRefunds: true,
    savedMethod: true,
    settlementFile: false,
  };
  /** Secrets loaded by `verifyCallback`, for the signed answer of the same request. */
  private readonly replySecrets = new Map<string, string>();

  constructor(
    private readonly vault: IntegrationVault,
    private readonly http: GatewayHttp,
    private readonly config: AppConfig,
    private readonly clock: Clock,
  ) {}

  async status(provider: PaymentProviderView): Promise<IntegrationStatus> {
    if (provider.status === 'DISABLED') return 'DISABLED';
    return (await this.credentials(provider)) ? provider.status : 'AWAITING_CONFIGURATION';
  }

  async testConnection(provider: PaymentProviderView): Promise<{ ok: boolean; message: string }> {
    const credentials = await this.credentials(provider);
    if (!credentials) return { ok: false, message: 'Merchant id or secret key is missing' };
    try {
      // An order that does not exist: a signed answer proves merchant id and key without touching money.
      await this.call(provider, credentials, 'get_status3.php', [['pg_order_id', `connection-test-${this.clock.now().getTime()}`]]);
      return { ok: true, message: 'The gateway answered with a valid signature' };
    } catch (error) {
      if (error instanceof GatewayRefusedError && error.providerCode !== null) {
        return { ok: true, message: `The gateway answered with a valid signature (${error.message})` };
      }
      return { ok: false, message: error instanceof Error ? error.message : String(error) };
    }
  }

  async createCheckout(provider: PaymentProviderView, order: CheckoutOrder): Promise<HostedCheckout> {
    const credentials = await this.require(provider);
    const lifetime = Math.round((order.expiresAt.getTime() - this.clock.now().getTime()) / 1000);
    const fields: [string, string][] = [
      ['pg_order_id', order.merchantReference],
      ['pg_amount', toDecimal(order.amount.amountMinor, order.amount.currency)],
      ['pg_currency', order.amount.currency],
      ['pg_description', order.description.slice(0, 250)],
      ['pg_result_url', order.resultUrl],
      ['pg_request_method', 'POST'],
      ['pg_success_url', order.returnUrl],
      ['pg_success_url_method', 'GET'],
      ['pg_failure_url', order.returnUrl],
      ['pg_failure_url_method', 'GET'],
      ['pg_lifetime', String(Math.min(MAX_LIFETIME_S, Math.max(MIN_LIFETIME_S, lifetime)))],
      ['pg_language', order.language.startsWith('ru') ? 'ru' : 'en'],
      ['pg_user_id', order.buyerRef],
      ['pg_testing_mode', provider.status === 'SANDBOX' ? '1' : '0'],
    ];
    if (order.buyerEmail) fields.push(['pg_user_contact_email', order.buyerEmail]);
    if (order.saveMethod) fields.push(['pg_recurring_start', '1'], ['pg_recurring_lifetime', '156']);
    const answer = await this.call(provider, credentials, 'init_payment.php', fields);
    const url = fpText(answer, 'pg_redirect_url');
    if (!url?.startsWith('https://')) throw new GatewayRefusedError(null, 'The gateway returned no payment page');
    return { providerSessionId: fpText(answer, 'pg_payment_id'), url, formFields: null, expiresAt: order.expiresAt };
  }

  async verifyCallback(
    provider: PaymentProviderView,
    req: RawCallback,
  ): Promise<{ merchantReference: string; providerEventId: string; eventType: string | null; isTest: boolean }> {
    const credentials = await this.credentials(provider);
    if (!credentials) throw new AppError('INTEGRATION_AWAITING_CONFIGURATION', { integration: provider.key });
    const fields = parseForm(req.rawBody);
    const reference = fpText(fields, 'pg_order_id');
    const paymentId = fpText(fields, 'pg_payment_id');
    if (!reference || !paymentId || !fpVerify(this.callbackScript(provider), fields, credentials.secretKey)) {
      throw new AppError('WEBHOOK_SIGNATURE_INVALID');
    }
    this.replySecrets.set(provider.key, credentials.secretKey);
    return {
      merchantReference: reference,
      providerEventId: `${paymentId}:${fpText(fields, 'pg_result') ?? ''}`.slice(0, 255),
      eventType: 'result',
      isTest: fpText(fields, 'pg_testing_mode') === '1',
    };
  }

  callbackReference(rawBody: string): string | null {
    return fpText(parseForm(rawBody), 'pg_order_id');
  }

  callbackReply(provider: PaymentProviderView, result: 'OK' | 'RETRY'): RawReply {
    const secret = this.replySecrets.get(provider.key);
    if (!secret || result === 'RETRY') return new RawReply('text/plain', 'retry', 503);
    const body = fpReplyXml(
      this.callbackScript(provider),
      [
        ['pg_status', 'ok'],
        ['pg_description', 'accepted'],
      ],
      secret,
    );
    return new RawReply('application/xml; charset=utf-8', body);
  }

  async fetchPurchase(
    provider: PaymentProviderView,
    ref: StorePurchaseRef | { merchantReference: string },
  ): Promise<PurchaseTruth | null> {
    const credentials = await this.require(provider);
    const by: [string, string] =
      'merchantReference' in ref ? ['pg_order_id', ref.merchantReference] : ['pg_payment_id', ref.transactionId];
    let answer: FpFields;
    try {
      answer = await this.call(provider, credentials, 'get_status3.php', [by]);
    } catch (error) {
      // The bank does not know an order whose page was never created. Anything else stays an error.
      if (error instanceof GatewayRefusedError && /not\s*found|не\s*найден/i.test(error.message)) return null;
      throw error;
    }
    return this.truthOf(provider, answer);
  }

  async refund(
    provider: PaymentProviderView,
    cmd: { ref: StorePurchaseRef; amount: { amountMinor: number; currency: string }; refundReference: string },
  ): Promise<{ outcome: 'ACCEPTED' | 'REFUSED' | 'UNKNOWN'; message: string | null }> {
    const credentials = await this.require(provider);
    try {
      await this.call(provider, credentials, 'revoke.php', [
        ['pg_payment_id', cmd.ref.transactionId],
        ['pg_refund_amount', toDecimal(cmd.amount.amountMinor, cmd.amount.currency)],
      ]);
      return { outcome: 'ACCEPTED', message: null };
    } catch (error) {
      if (error instanceof GatewayRefusedError) return { outcome: 'REFUSED', message: error.message };
      if (error instanceof GatewayUnreachableError) return { outcome: 'UNKNOWN', message: error.message };
      throw error;
    }
  }

  async listRefunds(provider: PaymentProviderView, ref: StorePurchaseRef): Promise<ProviderRefund[]> {
    const credentials = await this.require(provider);
    const answer = await this.call(provider, credentials, 'get_status3.php', [['pg_payment_id', ref.transactionId]]);
    const currency = fpText(answer, 'pg_currency') ?? '';
    return fpList(answer, 'pg_refund_payments').flatMap(([, item]): ProviderRefund[] => {
      if (typeof item === 'string') return [];
      const id = fpText(item, 'pg_payment_id');
      const amount = fromDecimal(fpText(item, 'pg_amount'), currency);
      if (!id || amount === null) return [];
      const status = (fpText(item, 'pg_payment_status') ?? '').toLowerCase();
      return [
        {
          providerRefundId: id,
          amount: { amountMinor: Math.abs(amount), currency },
          state: ['ok', 'success'].includes(status) ? 'SUCCEEDED' : ['failed', 'error'].includes(status) ? 'FAILED' : 'PENDING',
          occurredAt: this.bankDate(fpText(item, 'pg_payment_date')),
        },
      ];
    });
  }

  async chargeSavedMethod(provider: PaymentProviderView, cmd: SavedMethodCharge): Promise<PurchaseTruth> {
    const credentials = await this.require(provider);
    const merchantId = credentials.merchantId;
    const init = await this.call(provider, credentials, 'init', [
      ['pg_amount', toDecimal(cmd.amount.amountMinor, cmd.amount.currency)],
      ['pg_currency', cmd.amount.currency],
      ['pg_order_id', cmd.merchantReference],
      ['pg_user_id', cmd.buyerRef],
      ['pg_card_token', cmd.token],
      ['pg_description', cmd.description.slice(0, 250)],
    ], `${API}/v1/merchant/${encodeURIComponent(merchantId)}/card/init`);
    const paymentId = fpText(init, 'pg_payment_id');
    if (!paymentId) throw new GatewayRefusedError(null, 'The gateway returned no payment id');
    const direct = await this.call(provider, credentials, 'direct', [['pg_payment_id', paymentId]],
      `${API}/v1/merchant/${encodeURIComponent(merchantId)}/card/direct`);
    // The answer of the charge names no order; the status request gives the whole truth.
    return this.truthOf(provider, [...direct, ['pg_order_id', cmd.merchantReference]]);
  }

  // ---- helpers ---------------------------------------------------------------------------------

  private async credentials(provider: PaymentProviderView): Promise<{ merchantId: string; secretKey: string } | null> {
    const merchantId = provider.config.merchantId;
    const fields = await this.vault.get(gatewayVaultKey(provider.key));
    const secretKey = fields?.secret_key;
    return merchantId && secretKey ? { merchantId, secretKey } : null;
  }

  private async require(provider: PaymentProviderView): Promise<{ merchantId: string; secretKey: string }> {
    const credentials = await this.credentials(provider);
    if (!credentials) throw new AppError('INTEGRATION_AWAITING_CONFIGURATION', { integration: provider.key });
    return credentials;
  }

  /** The result address ends in the provider key, which is the "script name" of the callback signature. */
  private callbackScript(provider: PaymentProviderView): string {
    return provider.key;
  }

  /** Signs, posts, checks the signed answer. A refusal of the bank throws GatewayRefusedError. */
  private async call(
    provider: PaymentProviderView,
    credentials: { merchantId: string; secretKey: string },
    script: string,
    fields: [string, string][],
    url = `${API}/${script}`,
  ): Promise<FpFields> {
    const signed = fpSigned(script, [['pg_merchant_id', credentials.merchantId], ...fields], credentials.secretKey);
    const answer = await this.http.postForm(url, signed, TIMEOUT_MS);
    if (answer.status >= 500) throw new GatewayUnreachableError(`${provider.key} answered ${answer.status}`);
    let parsed: FpFields;
    try {
      parsed = answer.body.trimStart().startsWith('{') ? jsonFields(answer.body) : parseXml(answer.body);
    } catch (error) {
      throw new GatewayUnreachableError(`${provider.key} gave an unreadable answer`, { cause: error });
    }
    const status = fpText(parsed, 'pg_status');
    // A signed answer must carry a valid signature. An unsigned refusal is still a refusal of the bank.
    if (fpText(parsed, 'pg_sig') !== null && !fpVerify(script, parsed, credentials.secretKey)) {
      throw new GatewayUnreachableError(`${provider.key} answered with a wrong signature`);
    }
    if (status !== 'ok') {
      throw new GatewayRefusedError(
        fpText(parsed, 'pg_error_code'),
        fpText(parsed, 'pg_error_description') ?? fpText(parsed, 'pg_description') ?? `pg_status ${status ?? 'missing'}`,
      );
    }
    if (answer.status >= 400) throw new GatewayUnreachableError(`${provider.key} answered ${answer.status}`);
    return parsed;
  }

  private truthOf(provider: PaymentProviderView, answer: FpFields): PurchaseTruth {
    const currency = fpText(answer, 'pg_currency') ?? '';
    const amount = fromDecimal(fpText(answer, 'pg_amount'), currency);
    const transactionId = fpText(answer, 'pg_payment_id');
    if (amount === null || amount < 0 || !transactionId || !/^[A-Z]{3}$/.test(currency)) {
      throw new GatewayUnreachableError(`${provider.key} named no amount, currency or payment`);
    }
    const status = (fpText(answer, 'pg_payment_status') ?? fpText(answer, 'pg_transaction_status') ?? '').toLowerCase();
    const captured = fpText(answer, 'pg_captured') !== '0';
    const state = stateOf(status, captured);
    const paidAt = this.bankDate(fpText(answer, 'pg_payment_date'));
    const pan = fpText(answer, 'pg_card_pan');
    const methodKind = methodOf(fpText(answer, 'pg_payment_method'), fpText(answer, 'pg_card_brand') ?? fpText(answer, 'pg_card_name'), pan);
    const isTest = fpText(answer, 'pg_testing_mode') === '1' || provider.status === 'SANDBOX';
    const refunded = Math.abs(fromDecimal(fpText(answer, 'pg_refund_amount'), currency) ?? 0)
      + Math.abs(fromDecimal(fpText(answer, 'pg_revoke_amount'), currency) ?? 0);
    return {
      store: 'GATEWAY',
      providerKey: provider.key,
      transactionId,
      merchantReference: fpText(answer, 'pg_order_id'),
      state,
      providerStatus: status || 'unknown',
      amount: { amountMinor: amount, currency },
      refundedMinor: refunded,
      authorizedAt: state === 'AUTHORIZED' || state === 'CAPTURED' ? (paidAt ?? this.clock.now()) : null,
      capturedAt: state === 'CAPTURED' || state === 'REFUNDED' ? (paidAt ?? this.clock.now()) : null,
      environment: isTest ? 'SANDBOX' : 'PRODUCTION',
      isTest,
      methodKind,
      threeDs: null,
      failureCode: state === 'FAILED' ? failureOf(fpText(answer, 'pg_failure_code'), fpText(answer, 'pg_failure_description')) : null,
      savedMethod: savedMethodOf(fpText(answer, 'pg_card_token'), methodKind, pan, fpText(answer, 'pg_card_exp')),
      facts: {
        providerStatus: status || null,
        captured,
        paymentMethod: fpText(answer, 'pg_payment_method'),
        cardLast4: last4(pan),
        bankReference: fpText(answer, 'pg_reference'),
        testingMode: isTest,
      },
    };
  }

  private bankDate(text: string | null): Date | null {
    const match = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})$/.exec(text?.trim() ?? '');
    if (!match) return null;
    const at = new Date(`${match[1]}T${match[2]}${BANK_OFFSET}`);
    return Number.isNaN(at.getTime()) ? null : at;
  }
}

function stateOf(status: string, captured: boolean): PurchaseTruth['state'] {
  switch (status) {
    case 'ok':
    case 'success':
      return captured ? 'CAPTURED' : 'AUTHORIZED';
    case 'revoked':
    case 'refunded':
    case 'refund':
      return 'REFUNDED';
    case 'failed':
    case 'error':
      return 'FAILED';
    case 'incomplete':
    case 'canceled':
    case 'cancelled':
      return 'CANCELLED';
    default:
      // partial, pending, new, process: the buyer or the bank has not finished.
      return 'PENDING';
  }
}

function failureOf(code: string | null, description: string | null): CheckoutFailureCode {
  return /3-?d|secure|authenticat/i.test(`${code ?? ''} ${description ?? ''}`) ? 'THREE_DS_FAILED' : 'DECLINED';
}

function methodOf(method: string | null, brand: string | null, pan: string | null): PaymentMethodKind | null {
  const name = (brand ?? '').toLowerCase();
  if (/elcard|элкарт/.test(name) || pan?.startsWith('9417')) return 'ELCARD';
  if (/visa|^vi$/.test(name) || pan?.startsWith('4')) return 'VISA';
  if (/master|^mc$/.test(name) || /^(5[1-5]|2[2-7])/.test(pan ?? '')) return 'MASTERCARD';
  if (/union|^up$/.test(name) || pan?.startsWith('62')) return 'UNIONPAY';
  if (method === 'wallet' || method === 'mobile_commerce') return 'E_WALLET';
  if (method === 'internetbank') return 'BANK_QR';
  return method ? 'OTHER' : null;
}

const last4 = (pan: string | null): string | null => {
  const digits = /(\d{4})$/.exec(pan ?? '')?.[1];
  return digits ?? null;
};

function savedMethodOf(
  token: string | null,
  kind: PaymentMethodKind | null,
  pan: string | null,
  expiry: string | null,
): SavedMethodTruth | null {
  if (!token) return null;
  const [, month, year] = /^(\d{1,2})\s*\/\s*(\d{2,4})$/.exec(expiry ?? '') ?? [];
  return {
    token,
    kind: kind ?? 'OTHER',
    last4: last4(pan),
    expiryMonth: month ? Number(month) : null,
    expiryYear: year ? (year.length === 2 ? 2000 + Number(year) : Number(year)) : null,
  };
}

/** Some card endpoints answer JSON with the same field names. */
function jsonFields(body: string): FpFields {
  const value: unknown = JSON.parse(body);
  const toFields = (object: Record<string, unknown>): FpFields =>
    Object.entries(object).flatMap(([name, item]): [string, string | FpFields][] => {
      if (item === null || item === undefined) return [];
      if (Array.isArray(item)) return [[name, item.map((entry, index) => [String(index), typeof entry === 'object' && entry ? toFields(entry as Record<string, unknown>) : String(entry)] as const)]];
      if (typeof item === 'object') return [[name, toFields(item as Record<string, unknown>)]];
      return [[name, String(item)]];
    });
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error('not an object');
  return toFields(value as Record<string, unknown>);
}
