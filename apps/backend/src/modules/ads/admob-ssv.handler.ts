import type { IntegrationStatus } from '@platform/contracts';
import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { AppError } from '../../common/errors/app-error';
import {
  WebhookHandlers,
  type StoredWebhookEvent,
  type VerifiedWebhook,
  type WebhookHandler,
  type WebhookRequest,
} from '../webhooks/webhooks.types';
import { AdProvidersService } from './ad-providers.service';
import { AdmobVerifier, parseAdmobCallback } from './admob';
import { RewardedUnlocksService } from './rewarded-unlocks.service';

/**
 * `GET /ads/ssv/admob` (BR-503 to BR-508). The intake checks the signature and stores the callback once per
 * `transaction_id`; the job completes the unlock. A valid callback that opens nothing still answers 200, so AdMob stops
 * retrying.
 */
@Injectable()
export class AdmobSsvHandler implements WebhookHandler, OnModuleInit {
  readonly source = 'ADMOB_SSV' as const;
  private readonly logger = new Logger(AdmobSsvHandler.name);

  constructor(
    private readonly handlers: WebhookHandlers,
    private readonly verifier: AdmobVerifier,
    private readonly providers: AdProvidersService,
    private readonly unlocks: RewardedUnlocksService,
  ) {}

  onModuleInit(): void {
    this.handlers.add(this);
  }

  status(): IntegrationStatus {
    return this.providers.callbackStatus('ADMOB');
  }

  async verify(req: WebhookRequest): Promise<VerifiedWebhook> {
    await this.providers.requireCallbacks('ADMOB');
    const { callback, isTest } = await this.verifier.verify(req.rawBody.toString('utf8'));
    return {
      providerKey: '',
      providerEventId: callback.transactionId,
      eventType: 'reward',
      environment: isTest ? 'SANDBOX' : 'PRODUCTION',
      isTest,
    };
  }

  /** The stored query passed the signature check at intake. */
  async process(event: StoredWebhookEvent): Promise<'PROCESSED' | 'IGNORED'> {
    const callback = parseAdmobCallback(event.rawBody ?? '');
    if (!callback) throw new AppError('WEBHOOK_SIGNATURE_INVALID');
    if (!callback.customData || !callback.userId) {
      // The test callback of the AdMob console carries no session.
      this.logger.log({ webhookEventId: event.id }, 'AdMob callback without an ad session');
      return 'IGNORED';
    }
    const { outcome } = await this.unlocks.complete({
      network: 'ADMOB',
      providerEventId: callback.transactionId,
      adSessionId: callback.customData,
      userId: callback.userId,
      adUnit: callback.adUnit,
      occurredAt: callback.timestamp,
      isTest: event.isTest,
    });
    this.logger.log({ webhookEventId: event.id, outcome }, 'AdMob reward processed');
    return 'PROCESSED';
  }
}
