/**
 * Signed callbacks of payment, store, ad, AI, video and email providers.
 * Schemas for routes/webhooks.routes.ts. Name prefixes: Webhook*. Conventions: README.md.
 *
 * Every handler does the same (NFR-SEC-05, NFR-AVAIL-04):
 *   1. verify the signature over the exact bytes received (the raw query string for ad callbacks);
 *   2. store the raw event once per (source, providerKey, providerEventId) and answer; a duplicate gets the same answer;
 *   3. process it in a job, which asks the provider's API for the true state and never trusts the payload alone.
 * A callback therefore cannot grant anything by itself. Monitoring and replay are in routes/security.routes.ts.
 *
 * The provider formats below list only the fields DASTOVIA reads, and stay open to new ones. Sources: docs/research/
 * monetization.md 1.3, 2.4, 3.3 and 5 (ads, Google, Apple, Stripe), infrastructure.md 1.2 (Cloudflare Stream),
 * video-providers.md and audio-lipsync-llm.md (AI).
 */
import { z } from 'zod';

/** Header that carries the proof of origin. AI providers differ; their adapters know the header. */
export const WEBHOOK_SIGNATURE_HEADERS = {
  /** `t=<unix>,v1=<hex>`: HMAC-SHA256 of `<t>.<raw body>`. https://docs.stripe.com/webhooks */
  STRIPE: 'Stripe-Signature',
  /** OIDC token of the Pub/Sub push account: check issuer, audience and email. */
  GOOGLE_PLAY_RTDN: 'Authorization',
  /** `time=<unix>,sig1=<hex>`: HMAC-SHA256 of `<time>.<raw body>`. https://developers.cloudflare.com/stream/manage-video-library/using-webhooks/ */
  CLOUDFLARE_STREAM: 'Webhook-Signature',
} as const;

/** Oldest signed timestamp that is accepted (replay protection). Apple and ad callbacks are deduplicated by id instead. */
export const WEBHOOK_TOLERANCE_SECONDS = 300;

/** Answer to every stored callback, duplicates and valid but rejected ones included (BR-505, BR-508). */
export const WebhookAckSchema = z.object({ received: z.literal(true) });
export type WebhookAck = z.infer<typeof WebhookAckSchema>;

// ---- ad server-side verification (BR-503..508) --------------------------------------------------

/**
 * `gam-web` is Ad Manager's check for rewarded web ads. Its callback format is not public (RISKS R-009), so that route
 * answers INTEGRATION_AWAITING_CONFIGURATION until a real callback was captured. Networks without a server callback have
 * no entry here and can never unlock content (BR-503).
 */
export const WebhookAdNetworkParamSchema = z.enum(['admob', 'gam-web', 'applixir']);

/**
 * Parameters of an AdMob callback (https://developers.google.com/admob/android/ssv). The signature covers the raw query
 * string, so the handler verifies that and not these parsed values. Everything is optional here because a callback that
 * is signed but unusable still gets an acknowledgement; the handler decides (BR-508).
 */
export const WebhookAdSsvQuerySchema = z.looseObject({
  ad_network: z.string().optional(),
  ad_unit: z.string().optional(),
  /** Our ad session id. */
  custom_data: z.string().optional(),
  key_id: z.string().optional(),
  /** Logged only: the credited amount is the one of the ad session (BR-504). */
  reward_amount: z.string().optional(),
  reward_item: z.string().optional(),
  signature: z.string().optional(),
  /** Epoch milliseconds. */
  timestamp: z.string().optional(),
  /** Unique per grant; together with the network it is the idempotency key (BR-505). */
  transaction_id: z.string().optional(),
  user_id: z.string().optional(),
});
export type WebhookAdSsvQuery = z.infer<typeof WebhookAdSsvQuerySchema>;

// ---- app stores --------------------------------------------------------------------------------

/** Pub/Sub push envelope. `messageId` is the deduplication key; `data` is base64 of WebhookGoogleNotificationSchema. */
export const WebhookPubSubPushSchema = z.looseObject({
  message: z.looseObject({ messageId: z.string().min(1).max(255), data: z.string() }),
  subscription: z.string(),
});
export type WebhookPubSubPush = z.infer<typeof WebhookPubSubPushSchema>;

/** Google Play DeveloperNotification: exactly one of the notification objects is present. */
export const WebhookGoogleNotificationSchema = z.looseObject({
  version: z.string(),
  packageName: z.string(),
  eventTimeMillis: z.string(),
  subscriptionNotification: z
    .looseObject({ notificationType: z.int(), purchaseToken: z.string() })
    .optional(),
  oneTimeProductNotification: z
    .looseObject({ notificationType: z.int(), purchaseToken: z.string(), sku: z.string() })
    .optional(),
  voidedPurchaseNotification: z
    .looseObject({
      purchaseToken: z.string(),
      orderId: z.string(),
      productType: z.int(),
      refundType: z.int(),
    })
    .optional(),
  /** Chargeback that Google lets the developer answer within 24 hours. */
  pendingRefundReviewNotification: z
    .looseObject({ pendingRefundToken: z.string(), orderId: z.string(), refundReason: z.int() })
    .optional(),
  testNotification: z.looseObject({ version: z.string() }).optional(),
});
export type WebhookGoogleNotification = z.infer<typeof WebhookGoogleNotificationSchema>;

/** App Store Server Notifications V2: one JWS, verified with Apple's App Store Server Library. */
export const WebhookAppStoreBodySchema = z.looseObject({ signedPayload: z.string().min(1) });
export type WebhookAppStoreBody = z.infer<typeof WebhookAppStoreBodySchema>;

/** Decoded `signedPayload`. `notificationUUID` is the deduplication key. */
export const WebhookAppStoreNotificationSchema = z.looseObject({
  notificationType: z.string(),
  subtype: z.string().optional(),
  notificationUUID: z.string().min(1).max(255),
  signedDate: z.int(),
  data: z
    .looseObject({
      bundleId: z.string(),
      /** `Sandbox` purchases only ever credit test coins (BR-801, BR-802). */
      environment: z.string(),
      signedTransactionInfo: z.string().optional(),
      signedRenewalInfo: z.string().optional(),
    })
    .optional(),
});
export type WebhookAppStoreNotification = z.infer<typeof WebhookAppStoreNotificationSchema>;

// ---- AI, email and payment providers -----------------------------------------------------------

/**
 * Adapter key as stored in `webhook_events.provider_key`, for example `kling`; for a payment gateway the `key` of its
 * payment_providers row. The adapter knows signature, format and the answer its provider expects.
 */
export const WebhookProviderKeySchema = z
  .string()
  .min(1)
  .max(48)
  .regex(/^[a-z0-9]+([_-][a-z0-9]+)*$/);

/**
 * Not every provider signs its callbacks. For those the job registers its callback URL with a random single-job `token`.
 * Signed or not, a callback only makes the gateway poll the job at the provider (BR-1226).
 */
export const WebhookAiQuerySchema = z.object({ token: z.string().min(20).max(256).optional() });
export type WebhookAiQuery = z.infer<typeof WebhookAiQuerySchema>;

export const WebhookAiAckSchema = WebhookAckSchema.extend({
  /** Echo of the challenge that some providers send to check a new callback URL. */
  challenge: z.string().optional(),
});
export type WebhookAiAck = z.infer<typeof WebhookAiAckSchema>;
