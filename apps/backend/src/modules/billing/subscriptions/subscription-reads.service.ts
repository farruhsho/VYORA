import type { FinanceSubscription, FinanceSubscriptionDetail, Page, SubscriptionStatus } from '@platform/contracts';
import { parseSort } from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import type { BillingStore, Subscription, SubscriptionPlan } from '@prisma/client';
import { notFound } from '../../../common/errors/app-error';
import { PrismaService } from '../../../prisma/prisma.service';
import { decodeDateCursor, keysetWhere, toPage } from '../../../kernel/util/pagination';
import { iso, isoOrNull } from '../../../kernel/util/time';
import { DirectoryService } from '../../users/directory.service';
import { userRef, type UserRefs } from '../payments.service';

export interface SubscriptionListQuery {
  userId?: string;
  status?: SubscriptionStatus[];
  provider?: BillingStore;
  planId?: string;
  autoRenew?: boolean;
  includeTest: boolean;
  sort: 'createdAt' | '-createdAt' | 'currentPeriodEnd' | '-currentPeriodEnd';
  cursor?: string;
  limit: number;
}

/** Subscriptions for finance (A22). The history is the event log of their entitlements. */
@Injectable()
export class SubscriptionReads {
  constructor(
    private readonly prisma: PrismaService,
    private readonly directory: DirectoryService,
  ) {}

  async list(query: SubscriptionListQuery): Promise<Page<FinanceSubscription>> {
    const { field, direction } = parseSort(query.sort);
    const column = field as 'createdAt' | 'currentPeriodEnd';
    const rows = await this.prisma.subscription.findMany({
      where: {
        AND: [
          query.includeTest ? {} : { isTest: false },
          query.userId ? { userId: query.userId } : {},
          query.status ? { status: { in: query.status } } : {},
          query.provider ? { provider: query.provider } : {},
          query.planId ? { planId: query.planId } : {},
          query.autoRenew === undefined ? {} : { autoRenew: query.autoRenew },
          keysetWhere(column, decodeDateCursor(query.cursor), direction),
        ],
      },
      include: { plan: true },
      orderBy: [{ [column]: direction }, { id: direction }],
      take: query.limit + 1,
    });
    const users = await this.directory.refs(rows.slice(0, query.limit).map((row) => row.userId));
    return toPage(rows, query.limit, (row) => [iso(row[column]), row.id], (row) => view(row, users));
  }

  async get(subscriptionId: string): Promise<FinanceSubscriptionDetail> {
    const row = await this.prisma.subscription.findUnique({ where: { id: subscriptionId }, include: { plan: true } });
    if (!row) throw notFound('subscription');
    const [users, events] = await Promise.all([
      this.directory.refs([row.userId]),
      this.prisma.entitlementEvent.findMany({
        where: { entitlement: { subscriptionId } },
        include: { entitlement: { select: { id: true, userId: true } } },
        orderBy: [{ occurredAt: 'asc' }, { id: 'asc' }],
        take: 500,
      }),
    ]);
    return {
      ...view(row, users),
      lastTransferAt: isoOrNull(row.lastTransferAt),
      events: events.map((event) => ({
        id: event.id,
        entitlementId: event.entitlementId,
        subscriptionId,
        user: userRef(event.entitlement.userId, users),
        event: event.event,
        fromState: event.fromState,
        toState: event.toState,
        actorType: event.actorType,
        webhookEventId: event.webhookEventId,
        occurredAt: iso(event.occurredAt),
      })),
    };
  }
}

function view(row: Subscription & { plan: SubscriptionPlan }, users: UserRefs): FinanceSubscription {
  return {
    id: row.id,
    user: userRef(row.userId, users),
    plan: { id: row.plan.id, code: row.plan.code },
    provider: row.provider,
    providerKey: row.provider === 'GATEWAY' ? row.providerKey : '',
    storeProductId: row.storeProductId,
    nextChargeAt: isoOrNull(row.nextChargeAt),
    status: row.status,
    autoRenew: row.autoRenew,
    currentPeriodStart: iso(row.currentPeriodStart),
    currentPeriodEnd: iso(row.currentPeriodEnd),
    graceUntil: isoOrNull(row.graceUntil),
    holdUntil: isoOrNull(row.holdUntil),
    pausedUntil: isoOrNull(row.pausedUntil),
    trialEndsAt: isoOrNull(row.trialEndsAt),
    isTrial: row.isTrial,
    cancelReason: row.cancelReason,
    environment: row.environment,
    isTest: row.isTest,
    lastSyncedAt: isoOrNull(row.lastSyncedAt),
    createdAt: iso(row.createdAt),
  };
}
