import type { IntegrationStatus } from '@platform/contracts';
import { Injectable, type OnModuleInit } from '@nestjs/common';
import { AppError } from '../../../common/errors/app-error';
import { Clock } from '../../../kernel/clock/clock';
import {
  WebhookHandlers,
  type StoredWebhookEvent,
  type VerifiedWebhook,
  type WebhookHandler,
  type WebhookRequest,
} from '../../webhooks/webhooks.types';
import { PaymentProvidersService } from '../payment-providers.service';
import { AppleStoreClient, type AppleTransaction } from './apple-store.client';
import { GooglePlayClient } from './google-play.client';
import {
  appleRefundId,
  googleTokenTransactionId,
  refusalOf,
  STORE_PROVIDER,
  StorePurchasesService,
} from './store-purchases.service';

/** The intake answers AWAITING_CONFIGURATION until the store's credentials exist; the row switch decides the sales. */
abstract class StoreHandler implements OnModuleInit {
  private known: IntegrationStatus = 'AWAITING_CONFIGURATION';
  private timer: NodeJS.Timeout | null = null;

  constructor(
    protected readonly registry: WebhookHandlers,
    protected readonly providers: PaymentProvidersService,
    private readonly providerKey: string,
  ) {}

  abstract register(): void;

  onModuleInit(): void {
    this.register();
    // `status` must answer without waiting (webhooks.types), so the state is read every minute.
    const read = async () => {
      const provider = await this.providers.byKey(this.providerKey).catch(() => null);
      this.known = provider ? await this.providers.effectiveStatus(provider) : 'AWAITING_CONFIGURATION';
    };
    void read().catch(() => undefined);
    this.timer = setInterval(() => void read().catch(() => undefined), 60_000);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /** Notifications are taken while the owner tests too (SANDBOX); a DISABLED store still reports refunds. */
  status(): IntegrationStatus {
    return this.known === 'DISABLED' ? 'ACTIVE' : this.known;
  }

  /** For tests and the admin: read the state now. */
  async refreshStatus(): Promise<void> {
    const provider = await this.providers.byKey(this.providerKey).catch(() => null);
    this.known = provider ? await this.providers.effectiveStatus(provider) : 'AWAITING_CONFIGURATION';
  }
}

/** App Store Server Notifications V2 at POST /webhooks/app-store. The signed payload is the truth (JWS, Apple root). */
@Injectable()
export class AppStoreNotificationsHandler extends StoreHandler implements WebhookHandler {
  readonly source = 'APPLE_ASSN_V2' as const;

  constructor(
    registry: WebhookHandlers,
    providers: PaymentProvidersService,
    private readonly apple: AppleStoreClient,
    private readonly purchases: StorePurchasesService,
    private readonly clock: Clock,
  ) {
    super(registry, providers, STORE_PROVIDER.APPLE);
  }

  register(): void {
    this.registry.add(this);
  }

  async verify(req: WebhookRequest): Promise<VerifiedWebhook> {
    const notification = await this.apple.verifyNotification(signedPayloadOf(req.rawBody));
    return {
      providerKey: '',
      providerEventId: notification.notificationUUID,
      eventType: [notification.notificationType, notification.subtype].filter(Boolean).join('.').slice(0, 64) || null,
      environment: notification.isSandbox ? 'SANDBOX' : 'PRODUCTION',
      isTest: notification.isSandbox,
    };
  }

  async process(event: StoredWebhookEvent): Promise<'PROCESSED' | 'IGNORED'> {
    const notification = await this.apple.verifyNotification(signedPayloadOf(Buffer.from(event.rawBody, 'utf8')));
    const transaction = notification.transaction as AppleTransaction | null;
    if (!transaction?.transactionId) return 'IGNORED';
    const type = String(notification.notificationType);
    if (type === 'REFUND' || type === 'REVOKE') {
      const at = typeof transaction.revocationDate === 'number' ? new Date(transaction.revocationDate) : this.clock.now();
      // Same refund id as a revoked transaction the app reports later (claim): one refund, counted once.
      return this.purchases.refund('APPLE', transaction.transactionId, appleRefundId(transaction.transactionId), 'REFUND', at);
    }
    if (type === 'ONE_TIME_CHARGE') {
      // Only when the app named the account (appAccountToken); otherwise the app reports it after the purchase.
      if (!transaction.appAccountToken) return 'IGNORED';
      const claim = this.purchases.appleClaim({ ...transaction, isSandbox: notification.isSandbox } as AppleTransaction);
      if (refusalOf(claim)) return 'IGNORED';
      await this.purchases.claim(claim, null);
      return 'PROCESSED';
    }
    // Subscriptions, consumption requests and tests: nothing to do until store plans are built.
    return 'IGNORED';
  }
}

/** Google Play real-time developer notifications at POST /webhooks/google-play, as Pub/Sub push with an OIDC token. */
@Injectable()
export class GooglePlayNotificationsHandler extends StoreHandler implements WebhookHandler {
  readonly source = 'GOOGLE_PLAY_RTDN' as const;

  constructor(
    registry: WebhookHandlers,
    providers: PaymentProvidersService,
    private readonly google: GooglePlayClient,
    private readonly purchases: StorePurchasesService,
    private readonly clock: Clock,
  ) {
    super(registry, providers, STORE_PROVIDER.GOOGLE);
  }

  register(): void {
    this.registry.add(this);
  }

  async verify(req: WebhookRequest): Promise<VerifiedWebhook> {
    const authorization = req.headers.authorization;
    await this.google.verifyPushToken(Array.isArray(authorization) ? authorization[0] : authorization);
    const { messageId, notification } = pushOf(req.rawBody);
    const credentials = await this.google.require();
    if (notification.packageName !== credentials.packageName) throw new AppError('WEBHOOK_SIGNATURE_INVALID');
    return {
      providerKey: '',
      providerEventId: messageId,
      eventType: typeOf(notification),
      environment: null,
      isTest: notification.testNotification !== undefined,
    };
  }

  /**
   * The notification only names a token; the truth is read from Google's API. A Google-signed push token proves little
   * when no push service account is set (any project can push with our audience), so a void is applied only after
   * purchases.voidedpurchases lists it.
   */
  async process(event: StoredWebhookEvent): Promise<'PROCESSED' | 'IGNORED'> {
    const { notification } = pushOf(Buffer.from(event.rawBody, 'utf8'));
    const voided = notification.voidedPurchaseNotification;
    if (voided?.orderId || voided?.purchaseToken) {
      // A purchase without an order id is stored under its token hash.
      const ids = [voided.orderId, voided.purchaseToken ? googleTokenTransactionId(voided.purchaseToken) : undefined].filter(
        (id): id is string => typeof id === 'string' && id.length > 0,
      );
      const payment = await this.purchases.paymentOf('GOOGLE', ids);
      if (!payment?.providerTransactionId) return 'IGNORED';
      const eventAt = notification.eventTimeMillis ? new Date(Number(notification.eventTimeMillis)) : this.clock.now();
      const since = Number.isNaN(eventAt.getTime()) ? this.clock.now() : eventAt;
      const confirmed = await this.google.voidedPurchase(
        { ...(voided.purchaseToken ? { purchaseToken: voided.purchaseToken } : {}), ...(voided.orderId ? { orderId: voided.orderId } : {}) },
        since,
      );
      // Google's list may lag behind the push: retried with backoff, then a dead letter for the owner to look at.
      if (!confirmed) throw new Error('The voided purchase is not in Google Play voided purchases (yet)');
      const at = confirmed.voidedTimeMillis ? new Date(Number(confirmed.voidedTimeMillis)) : since;
      return this.purchases.refund('GOOGLE', payment.providerTransactionId, `voided:${payment.providerTransactionId}`, 'VOIDED_PURCHASE', at);
    }
    const product = notification.oneTimeProductNotification;
    if (product?.notificationType === 1 && product.sku && product.purchaseToken) {
      const purchase = await this.google.productPurchase(product.sku, product.purchaseToken);
      if (!purchase?.obfuscatedExternalAccountId || purchase.purchaseState !== 0) return 'IGNORED';
      const claim = this.purchases.googleClaim(product.sku, product.purchaseToken, purchase);
      if (refusalOf(claim)) return 'IGNORED';
      const outcome = await this.purchases.claim(claim, null);
      await this.purchases.consumeAfterCredit(product.sku, product.purchaseToken, purchase, outcome);
      return 'PROCESSED';
    }
    return 'IGNORED';
  }
}

function signedPayloadOf(rawBody: Buffer): string {
  try {
    const { signedPayload } = JSON.parse(rawBody.toString('utf8')) as { signedPayload?: unknown };
    if (typeof signedPayload === 'string' && signedPayload.length < 100_000) return signedPayload;
  } catch {
    // below
  }
  throw new AppError('WEBHOOK_SIGNATURE_INVALID');
}

interface PlayNotification {
  version?: string;
  packageName?: string;
  eventTimeMillis?: string;
  oneTimeProductNotification?: { notificationType?: number; purchaseToken?: string; sku?: string };
  subscriptionNotification?: { notificationType?: number; purchaseToken?: string; subscriptionId?: string };
  voidedPurchaseNotification?: { purchaseToken?: string; orderId?: string; productType?: number; refundType?: number };
  testNotification?: { version?: string };
}

function pushOf(rawBody: Buffer): { messageId: string; notification: PlayNotification } {
  try {
    const body = JSON.parse(rawBody.toString('utf8')) as { message?: { messageId?: unknown; data?: unknown } };
    const messageId = body.message?.messageId;
    const data = body.message?.data;
    if (typeof messageId !== 'string' || typeof data !== 'string') throw new Error('shape');
    return { messageId, notification: JSON.parse(Buffer.from(data, 'base64').toString('utf8')) as PlayNotification };
  } catch {
    throw new AppError('WEBHOOK_SIGNATURE_INVALID');
  }
}

function typeOf(notification: PlayNotification): string {
  if (notification.voidedPurchaseNotification) return 'VOIDED_PURCHASE';
  if (notification.oneTimeProductNotification) return `ONE_TIME_${notification.oneTimeProductNotification.notificationType ?? 0}`;
  if (notification.subscriptionNotification) return `SUBSCRIPTION_${notification.subscriptionNotification.notificationType ?? 0}`;
  return notification.testNotification ? 'TEST' : 'UNKNOWN';
}
