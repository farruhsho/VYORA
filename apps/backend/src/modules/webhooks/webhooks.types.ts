import type { IntegrationStatus } from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import type { StoreEnvironment, WebhookEvent, WebhookSource } from '@prisma/client';
import type { IncomingHttpHeaders } from 'node:http';
import type { RawReply } from '../../kernel/http/raw-reply';
import { Registry } from '../../kernel/registry/registry';

export interface WebhookRequest {
  /** Exactly the received bytes. For ad callbacks (GET) the raw query string. */
  rawBody: Buffer;
  headers: IncomingHttpHeaders;
  query: URLSearchParams;
  /** Key of the payment gateway, AI or e-mail provider in the path. */
  providerKey: string | null;
}
export interface VerifiedWebhook {
  /** Empty when the source is one provider. */
  providerKey: string;
  providerEventId: string;
  eventType: string | null;
  environment: StoreEnvironment | null;
  isTest: boolean;
}
export type StoredWebhookEvent = WebhookEvent;

/** One source of callbacks. Registered in `onModuleInit` by the module that understands them. */
export interface WebhookHandler {
  readonly source: WebhookSource;
  status(providerKey?: string | null): IntegrationStatus;
  /** Over the exact received bytes. Throws WEBHOOK_SIGNATURE_INVALID. No database writes. */
  verify(req: WebhookRequest): Promise<VerifiedWebhook>;
  /**
   * Runs in the job, at least once and sometimes twice in parallel. It reads the truth from the API of the provider and
   * writes in its own transaction with its own idempotency key.
   */
  process(event: StoredWebhookEvent): Promise<'PROCESSED' | 'IGNORED'>;
  /**
   * For callbacks that prove nothing: an unsigned hint that only starts a poll, or the check of a new callback address.
   * They are answered and never stored. Null: verify and store it like the others.
   */
  acknowledge?(req: WebhookRequest): Promise<{ challenge?: string } | null>;
  /** Some gateways expect their own text instead of our JSON. */
  reply?(event: VerifiedWebhook): RawReply;
}

@Injectable()
export class WebhookHandlers extends Registry<WebhookHandler> {
  constructor() {
    super('WebhookHandlers');
  }

  add(handler: WebhookHandler): void {
    this.register(handler.source, handler);
  }
}
