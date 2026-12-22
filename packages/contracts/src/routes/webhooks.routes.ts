/** Routes of the webhooks domain. Schemas and the common handling of callbacks: ../webhooks.ts. */
import { z } from 'zod';
import { defineRoutes } from '../route';
import {
  WebhookAckSchema,
  WebhookAdNetworkParamSchema,
  WebhookAdSsvQuerySchema,
  WebhookAiAckSchema,
  WebhookAiQuerySchema,
  WebhookProviderKeySchema,
} from '../webhooks';

const CALLBACK_ERRORS = ['WEBHOOK_SIGNATURE_INVALID', 'INTEGRATION_AWAITING_CONFIGURATION'] as const;

export const webhooksRoutes = defineRoutes('webhooks', {
  // ---- payments and stores ----
  receiveStripe: {
    method: 'POST',
    path: '/webhooks/stripe',
    auth: 'public',
    description:
      'Stripe events: payments, subscriptions, refunds, disputes. Deduplicated by event id (BR-401, BR-403)',
    rawBody: true,
    response: WebhookAckSchema,
    rateLimit: 'webhook',
    errors: CALLBACK_ERRORS,
  },
  receiveGooglePlay: {
    method: 'POST',
    path: '/webhooks/google-play',
    auth: 'public',
    description:
      'Google Play real-time developer notifications through Pub/Sub push (PREM-004). Deduplicated by message id',
    rawBody: true,
    response: WebhookAckSchema,
    rateLimit: 'webhook',
    errors: CALLBACK_ERRORS,
  },
  receiveAppStore: {
    method: 'POST',
    path: '/webhooks/app-store',
    auth: 'public',
    description:
      'App Store Server Notifications V2, production and sandbox: the signed environment decides (BR-801). Deduplicated by notification UUID',
    rawBody: true,
    response: WebhookAckSchema,
    rateLimit: 'webhook',
    errors: CALLBACK_ERRORS,
  },

  receiveAppleSignIn: {
    method: 'POST',
    path: '/webhooks/apple-sign-in',
    auth: 'public',
    description:
      'Sign in with Apple server-to-server notifications: consent-revoked, account-delete, email-disabled, email-enabled. A JWT signed by Apple for our client id; a revoked consent unlinks the Apple sign-in',
    rawBody: true,
    response: WebhookAckSchema,
    rateLimit: 'webhook',
    errors: CALLBACK_ERRORS,
  },

  receivePaymentGateway: {
    method: 'POST',
    path: '/webhooks/payments/:providerKey',
    auth: 'public',
    description:
      'Result callback of a bank or payment gateway. The payment state is then read from its API and compared with the order: amount, currency, reference (BR-416)',
    params: z.object({ providerKey: WebhookProviderKeySchema }),
    rawBody: true,
    response: WebhookAckSchema,
    rateLimit: 'webhook',
    errors: CALLBACK_ERRORS,
  },

  // ---- advertising ----
  receiveAdVerification: {
    method: 'GET',
    path: '/ads/ssv/:network',
    auth: 'public',
    description:
      'Server-side verification of a rewarded ad. A valid but rejected callback also answers 200, so the network stops retrying (BR-503..508)',
    params: z.object({ network: WebhookAdNetworkParamSchema }),
    query: WebhookAdSsvQuerySchema,
    response: WebhookAckSchema,
    rateLimit: 'webhook',
    errors: CALLBACK_ERRORS,
  },

  // ---- media, AI, email ----
  receiveCloudflareStream: {
    method: 'POST',
    path: '/webhooks/cloudflare-stream',
    auth: 'public',
    description: 'Cloudflare Stream: a video is ready or failed. The job reads the video details again',
    rawBody: true,
    response: WebhookAckSchema,
    rateLimit: 'webhook',
    errors: CALLBACK_ERRORS,
  },
  receiveAiProvider: {
    method: 'POST',
    path: '/webhooks/ai/:providerKey',
    auth: 'public',
    description:
      'Progress callback of an AI provider. It only makes the gateway poll the job, so a forged one changes nothing',
    params: z.object({ providerKey: WebhookProviderKeySchema }),
    query: WebhookAiQuerySchema,
    rawBody: true,
    response: WebhookAiAckSchema,
    rateLimit: 'webhook',
    errors: CALLBACK_ERRORS,
  },
  receiveEmailProvider: {
    method: 'POST',
    path: '/webhooks/email/:providerKey',
    auth: 'public',
    description:
      'Delivery, bounce and complaint events of the email provider. Bounced addresses are suppressed',
    params: z.object({ providerKey: WebhookProviderKeySchema }),
    rawBody: true,
    response: WebhookAckSchema,
    rateLimit: 'webhook',
    errors: CALLBACK_ERRORS,
  },
});
