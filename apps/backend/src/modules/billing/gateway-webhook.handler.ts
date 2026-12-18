import type { IntegrationStatus } from '@platform/contracts';
import { Injectable, type OnModuleInit } from '@nestjs/common';
import { AppError } from '../../common/errors/app-error';
import type { RawReply } from '../../kernel/http/raw-reply';
import {
  WebhookHandlers,
  type StoredWebhookEvent,
  type VerifiedWebhook,
  type WebhookHandler,
  type WebhookRequest,
} from '../webhooks/webhooks.types';
import { CheckoutService } from './checkout.service';
import { PaymentProvidersService } from './payment-providers.service';

/**
 * Callbacks of bank gateways, `POST /webhooks/payments/:providerKey` (ARCHITECTURE 11.3). A callback is only a hint:
 * the job reads the payment from the bank and `confirm` decides (BR-416).
 */
@Injectable()
export class GatewayWebhookHandler implements WebhookHandler, OnModuleInit {
  readonly source = 'PAYMENT_GATEWAY' as const;

  constructor(
    private readonly registry: WebhookHandlers,
    private readonly providers: PaymentProvidersService,
    private readonly checkouts: CheckoutService,
  ) {}

  onModuleInit(): void {
    this.registry.add(this);
  }

  status(providerKey?: string | null): IntegrationStatus {
    return providerKey ? this.providers.stateOf(providerKey) : 'AWAITING_CONFIGURATION';
  }

  async verify(req: WebhookRequest): Promise<VerifiedWebhook> {
    if (!req.providerKey) throw new AppError('WEBHOOK_SIGNATURE_INVALID');
    const provider = await this.providers.byKey(req.providerKey);
    const verified = await this.providers.hostedAdapterOf(provider).verifyCallback(provider, {
      rawBody: req.rawBody,
      headers: req.headers,
      query: req.query,
    });
    return {
      providerKey: provider.key,
      providerEventId: verified.providerEventId,
      eventType: verified.eventType,
      environment: verified.isTest ? 'SANDBOX' : 'PRODUCTION',
      isTest: verified.isTest,
    };
  }

  async process(event: StoredWebhookEvent): Promise<'PROCESSED' | 'IGNORED'> {
    const provider = await this.providers.byKey(event.providerKey);
    const reference = this.providers.hostedAdapterOf(provider).callbackReference(event.rawBody);
    if (!reference) return 'IGNORED';
    return (await this.checkouts.confirm(reference)) === 'UNKNOWN' ? 'IGNORED' : 'PROCESSED';
  }

  reply(event: VerifiedWebhook): RawReply {
    const provider = this.providers.cachedView(event.providerKey);
    if (!provider) throw new AppError('INTEGRATION_AWAITING_CONFIGURATION', { integration: event.providerKey });
    return this.providers.hostedAdapterOf(provider).callbackReply(provider, 'OK');
  }
}
