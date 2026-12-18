import type {
  ActorType,
  BillingStore,
  ClientPlatform,
  CoinBucket,
  CoinSource,
  EntitlementState,
  IntegrationStatus,
  SubscriptionPlanChangePreview,
  Money,
  PaymentMethodKind,
  ProductType,
  StoreEnvironment,
  ThreeDsStatus,
  Wallet,
} from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import type { CheckoutSession, Payment } from '@prisma/client';
import { createHash } from 'node:crypto';
import type { PrismaService, Tx } from '../../prisma/prisma.service';
import type { UserActor } from '../../kernel/context/actor';
import type { RawReply } from '../../kernel/http/raw-reply';
import { Registry } from '../../kernel/registry/registry';
import type {
  ClawbackCommand,
  ClawbackResult,
  CreditCommand,
  OperationResult,
  ReverseClawbackCommand,
} from '../wallet/wallet.types';

/**
 * Types of billing that other modules and the adapters use (ARCHITECTURE 11). Money is always in minor units of its
 * currency. "Paid" comes only from a provider answer read server to server (BR-401, BR-416).
 */

// ---- providers ---------------------------------------------------------------------------------

/** A row of `payment_providers`: one contract with a provider. Public values only; secrets live in the vault. */
export interface PaymentProviderView {
  id: string;
  key: string;
  displayName: string;
  store: BillingStore;
  adapterKey: string;
  status: IntegrationStatus;
  methods: PaymentMethodKind[];
  supportsThreeDs: boolean;
  supportsAuthCapture: boolean;
  supportsRefunds: boolean;
  supportsPartialRefunds: boolean;
  supportsRecurring: boolean;
  currencies: string[];
  countries: string[];
  config: Record<string, string>;
  feeBps: number | null;
  feeFixedMinor: number | null;
}

/** One way to pay, best first (`ProductPaymentOption` of the contract plus what the checkout needs). */
export interface PaymentOption {
  provider: PaymentProviderView;
  key: string;
  name: string;
  methods: PaymentMethodKind[];
  supportsRenewal: boolean;
  isTestMode: boolean;
}

export interface StorePurchaseRef {
  transactionId: string;
  productId: string | null;
  environment: StoreEnvironment;
}

/** What the provider says about one payment now. Built from its API answer, never from a callback or the browser. */
export interface PurchaseTruth {
  store: BillingStore;
  /** `payment_providers.key` for a gateway, '' for the stores. */
  providerKey: string;
  /** Payment id at the provider. */
  transactionId: string;
  /** Our order number, as the provider read it back. */
  merchantReference: string | null;
  state: 'PENDING' | 'AUTHORIZED' | 'CAPTURED' | 'FAILED' | 'CANCELLED' | 'REFUNDED';
  /** State in the words of the provider. */
  providerStatus: string;
  amount: Money;
  /** Refunded at the provider so far, in the currency of `amount`. */
  refundedMinor: number;
  authorizedAt: Date | null;
  capturedAt: Date | null;
  environment: StoreEnvironment;
  isTest: boolean;
  methodKind: PaymentMethodKind | null;
  threeDs: ThreeDsStatus | null;
  failureCode: CheckoutFailureCode | null;
  /** Card token for renewals (BR-626). Never a card number. */
  savedMethod: SavedMethodTruth | null;
  /** Redacted facts for finance: no tokens, no card data beyond the last four digits. */
  facts: Record<string, string | number | boolean | null>;
}
export type CheckoutFailureCode = 'DECLINED' | 'THREE_DS_FAILED' | 'TIMEOUT' | 'PROVIDER_ERROR';

export interface SavedMethodTruth {
  token: string;
  kind: PaymentMethodKind;
  last4: string | null;
  expiryMonth: number | null;
  expiryYear: number | null;
}

/** State of a subscription at its provider, or of a gateway subscription after a charge of this server. */
export interface SubscriptionTruth {
  store: BillingStore;
  providerKey: string;
  providerSubscriptionId: string;
  planId: string;
  state: 'ACTIVE' | 'IN_GRACE' | 'ON_HOLD' | 'PAUSED' | 'EXPIRED' | 'REVOKED' | 'REFUNDED';
  autoRenew: boolean;
  periodStart: Date;
  periodEnd: Date;
  graceUntil: Date | null;
  environment: StoreEnvironment;
  isTest: boolean;
  /** The payment of this period, when there is one. */
  paymentId: string | null;
}

/** A refund, void or dispute as the provider or a person reports it. */
export interface RefundTruth {
  store: BillingStore;
  providerKey: string;
  /** Payment id at the provider. */
  transactionId: string;
  kind: 'REFUND' | 'VOIDED_PURCHASE' | 'CHARGEBACK';
  providerRefundId: string;
  amount: Money;
  occurredAt: Date;
  isTest: boolean;
}

/**
 * BR-404, TV-57: Google `obfuscatedAccountId` of an account, the lower-case hex SHA-256 of `billing_uuid` written in lower
 * case with hyphens. The database fills `users.play_obfuscated_account_id` with the same value; the Google adapter of U-01
 * compares a purchase with it.
 */
export const playAccountId = (billingUuid: string): string =>
  createHash('sha256').update(billingUuid.toLowerCase(), 'utf8').digest('hex');

// ---- adapters (ARCHITECTURE 11.1) ---------------------------------------------------------------

export interface PaymentAdapter {
  readonly adapterKey: string;
  readonly store: BillingStore;
  /** Shown on the provider page of the owner. */
  readonly name: string;
  /** Public fields of `payment_providers.config` that the adapter reads. */
  readonly configFields: readonly string[];
  /** AWAITING_CONFIGURATION without credentials. Never calls the provider. */
  status(provider: PaymentProviderView): Promise<IntegrationStatus>;
  /** Reads only, never charges. */
  testConnection(provider: PaymentProviderView): Promise<{ ok: boolean; message: string }>;
  /** Server to server; the only source of "paid". */
  fetchPurchase(provider: PaymentProviderView, ref: StorePurchaseRef | { merchantReference: string }): Promise<PurchaseTruth | null>;
}

export interface CheckoutOrder {
  merchantReference: string;
  amount: Money;
  /** Shown to the buyer on the page of the bank. */
  description: string;
  /** `users.billing_uuid`, never the user id (ARCHITECTURE 11.1). */
  buyerRef: string;
  buyerEmail: string | null;
  language: string;
  /** Where the bank sends the browser back. */
  returnUrl: string;
  /** Our callback address. */
  resultUrl: string;
  expiresAt: Date;
  /** Ask the bank to keep the card for renewals (BR-626). */
  saveMethod: boolean;
}

export interface HostedCheckout {
  providerSessionId: string | null;
  url: string;
  formFields: Record<string, string> | null;
  expiresAt: Date;
}

export interface RawCallback {
  rawBody: Buffer;
  headers: Record<string, string | string[] | undefined>;
  query: URLSearchParams;
}

/** A refund of the bank as it lists them for one payment. */
export interface ProviderRefund {
  providerRefundId: string;
  amount: Money;
  state: 'PENDING' | 'SUCCEEDED' | 'FAILED';
  occurredAt: Date | null;
}

export interface SavedMethodCharge {
  token: string;
  buyerRef: string;
  merchantReference: string;
  amount: Money;
  description: string;
}

export interface HostedCheckoutAdapter extends PaymentAdapter {
  readonly capabilities: {
    threeDs: boolean;
    authCapture: boolean;
    refunds: boolean;
    partialRefunds: boolean;
    savedMethod: boolean;
    settlementFile: boolean;
  };
  /** Calls the provider with our merchant reference. Called again with the same reference after a crash (BR-416). */
  createCheckout(provider: PaymentProviderView, order: CheckoutOrder): Promise<HostedCheckout>;
  /** Over the received bytes. Throws WEBHOOK_SIGNATURE_INVALID. Takes nothing from the callback but the reference. */
  verifyCallback(
    provider: PaymentProviderView,
    req: RawCallback,
  ): Promise<{ merchantReference: string; providerEventId: string; eventType: string | null; isTest: boolean }>;
  /** Our order number in a callback whose signature was checked when it arrived. */
  callbackReference(rawBody: string): string | null;
  /** Some gateways want a signed answer. Uses only what `verifyCallback` loaded. */
  callbackReply(provider: PaymentProviderView, result: 'OK' | 'RETRY'): RawReply;
  /**
   * ACCEPTED: the bank took the refund. REFUSED: a clear no. UNKNOWN: no answer; the caller never sends it again while
   * it is unknown (BR-726).
   */
  refund?(
    provider: PaymentProviderView,
    cmd: { ref: StorePurchaseRef; amount: Money; refundReference: string },
  ): Promise<{ outcome: 'ACCEPTED' | 'REFUSED' | 'UNKNOWN'; message: string | null }>;
  /** Refunds the bank knows for one payment; how an unknown answer is cleared up. */
  listRefunds?(provider: PaymentProviderView, ref: StorePurchaseRef): Promise<ProviderRefund[]>;
  /** Renewals (BR-626). The merchant reference makes a repeat findable by `fetchPurchase`. */
  chargeSavedMethod?(provider: PaymentProviderView, cmd: SavedMethodCharge): Promise<PurchaseTruth>;
}

export const isHostedCheckout = (adapter: PaymentAdapter): adapter is HostedCheckoutAdapter =>
  'createCheckout' in adapter;

/** Code adapters by `adapterKey`. Filled by this module in `onModuleInit`; tests add their fake bank the same way. */
@Injectable()
export class PaymentAdapters extends Registry<PaymentAdapter> {
  constructor() {
    super('PaymentAdapters');
  }
}

/** Electronic receipt of the tax office for every payment by the public (BR-418, B-11). */
export interface FiscalReceiptPort {
  status(): Promise<IntegrationStatus>;
  issue(cmd: {
    paymentId: string;
    amount: Money;
    title: string;
    buyerEmail: string | null;
    kind: 'SALE' | 'REFUND';
  }): Promise<{ receiptNumber: string; url: string | null }>;
}
export const FISCAL_RECEIPTS = Symbol('FISCAL_RECEIPTS');

// ---- wallet ------------------------------------------------------------------------------------

/**
 * What billing asks of the wallet (ARCHITECTURE 9.1 and 9.3). `WalletService` provides the movements; the two reads serve
 * the refund preview and the finance pages.
 */
export abstract class BillingWallet {
  abstract balance(userId: string): Promise<Wallet>;
  abstract credit(tx: Tx, cmd: CreditCommand): Promise<OperationResult>;
  abstract clawback(tx: Tx, cmd: ClawbackCommand): Promise<ClawbackResult>;
  abstract reverseClawback(tx: Tx, cmd: ReverseClawbackCommand): Promise<OperationResult>;
  abstract purchaseLot(paymentId: string, tx?: Tx): Promise<PurchaseLot | null>;
  /** Coin debt that each refund created (BR-710), by refund id. */
  abstract debtCreated(refundIds: readonly string[]): Promise<Map<string, number>>;
}

export interface PurchaseLot {
  id: string;
  operationId: string;
  bucket: CoinBucket;
  source: CoinSource;
  originalAmount: number;
  remaining: number;
  unitValueMicros: bigint;
  unitCurrency: string | null;
  expiresAt: Date | null;
  createdAt: Date;
}

// ---- the public service ------------------------------------------------------------------------

export interface PaymentOptionsQuery {
  countryCode: string | null;
  platform: ClientPlatform;
  productType: ProductType;
  currency: string;
}

export interface ApplyPurchaseResult {
  paymentId: string;
  credited: number;
  /** The coins or the plan were already there (BR-403). */
  duplicate: boolean;
}

export interface ApplySubscriptionResult {
  subscriptionId: string;
  state: EntitlementState;
}

export interface DisputeCommand {
  paymentId: string;
  state: 'OPENED' | 'WON' | 'LOST';
  amount: Money;
  /** Case number of the bank. */
  reference: string;
  actor: { type: ActorType; id: string | null };
  /** Now, when not given. */
  occurredAt?: Date;
  /** The fee of the bank for the dispute; 0, or the recorded one when closing, when not given. */
  feeMinor?: number;
  reason?: string | null;
}

// ---- plans (modules/billing/subscriptions) -----------------------------------------------------

/**
 * What a plan payment does. Implemented by the subscriptions module, which registers it in `onModuleInit` under the key
 * `plans`; billing calls it inside the transaction that holds the payment row.
 */
export interface PlanFulfilment {
  /** First payment or renewal is captured: start or extend the subscription, keep the saved card. */
  fulfil(tx: Tx, cmd: { payment: Payment; order: CheckoutSession; truth: PurchaseTruth }): Promise<void>;
  /** A refund or a dispute of a plan payment ends its access now. */
  revoke(tx: Tx, cmd: { payment: Payment; cause: 'REFUND' | 'CHARGEBACK' }): Promise<void>;
  /** The refund failed or the dispute was won: the access of the paid period comes back. */
  restore(tx: Tx, cmd: { payment: Payment }): Promise<void>;
  /** Whether a refund of the payment would end premium at once (BR-715), for the refund preview. */
  refundEndsAccess(db: Tx | PrismaService, payment: Payment): Promise<boolean>;
  applySubscription(truth: SubscriptionTruth, boundUserId: string): Promise<ApplySubscriptionResult>;
  previewPlanChange(user: UserActor, subscriptionId: string | null, planId: string): Promise<SubscriptionPlanChangePreview>;
}
@Injectable()
export class PlanFulfilments extends Registry<PlanFulfilment> {
  constructor() {
    super('PlanFulfilments');
  }
}
