import { Injectable, SetMetadata, type OnApplicationBootstrap } from '@nestjs/common';
import { DiscoveryService, MetadataScanner } from '@nestjs/core';
import type { Tx } from '../../prisma/prisma.service';
import { CryptoService } from '../crypto/crypto.service';
import { JobHandler, PermanentJobError, type JobHandlerOf } from '../jobs/job-handler';
import type { QueuePayloads } from '../jobs/jobs.registry';
import { JobsService } from '../jobs/jobs.service';
import type { DomainEventName, DomainEvents, EventMeta } from './domain-events';

const SUBSCRIPTION_METADATA = 'platform:domain-event';

interface Subscription {
  name: DomainEventName;
  id: string;
}
type Listener = (payload: never, meta: EventMeta) => Promise<void>;

/**
 * Calls the method for every event of this name: `(payload: DomainEvents[E], meta: EventMeta) => Promise<void>`.
 * `id` names the subscriber in the queue, for example `rewards.referral`. Do not change it while jobs may wait.
 */
export const OnDomainEvent = <E extends DomainEventName>(name: E, opts: { id: string }): MethodDecorator =>
  SetMetadata(SUBSCRIPTION_METADATA, { name, id: opts.id } satisfies Subscription);

@Injectable()
export class EventSubscribers implements OnApplicationBootstrap {
  private readonly listeners = new Map<string, { name: DomainEventName; call: Listener }>();

  constructor(
    private readonly discovery: DiscoveryService,
    private readonly scanner: MetadataScanner,
  ) {}

  onApplicationBootstrap(): void {
    for (const { instance, metatype } of this.discovery.getProviders()) {
      if (!instance || typeof metatype !== 'function' || !metatype.prototype) continue;
      const prototype = metatype.prototype as Record<string, unknown>;
      for (const method of this.scanner.getAllMethodNames(prototype)) {
        const fn = prototype[method];
        if (typeof fn !== 'function') continue;
        const subscription = Reflect.getMetadata(SUBSCRIPTION_METADATA, fn) as Subscription | undefined;
        if (!subscription) continue;
        if (this.listeners.has(subscription.id))
          throw new Error(`Event subscriber ${subscription.id} exists twice`);
        this.listeners.set(subscription.id, {
          name: subscription.name,
          call: (fn as Listener).bind(instance),
        });
      }
    }
  }

  idsFor(name: DomainEventName): string[] {
    return [...this.listeners].filter(([, listener]) => listener.name === name).map(([id]) => id);
  }

  find(id: string): Listener | undefined {
    return this.listeners.get(id)?.call;
  }
}

@Injectable()
export class OutboxService {
  constructor(
    private readonly jobs: JobsService,
    private readonly subscribers: EventSubscribers,
    private readonly crypto: CryptoService,
  ) {}

  /** One job per subscriber in the caller's transaction, so each subscriber retries alone. */
  async publish<E extends DomainEventName>(tx: Tx, name: E, payload: DomainEvents[E]): Promise<void> {
    const eventId = this.crypto.newId();
    for (const subscriberId of this.subscribers.idsFor(name)) {
      await this.jobs.enqueue(
        'events.handle',
        { eventId, name, subscriberId, payload },
        { tx, dedupeKey: `${eventId}:${subscriberId}` },
      );
    }
  }
}

@Injectable()
@JobHandler('events.handle')
export class EventsHandler implements JobHandlerOf<'events.handle'> {
  constructor(private readonly subscribers: EventSubscribers) {}

  async handle({ eventId, name, subscriberId, payload }: QueuePayloads['events.handle']): Promise<void> {
    const listener = this.subscribers.find(subscriberId);
    if (!listener)
      throw new PermanentJobError('UNKNOWN_SUBSCRIBER', `No subscriber ${subscriberId} in this build`);
    await listener(payload as never, { eventId, name: name as DomainEventName });
  }
}
