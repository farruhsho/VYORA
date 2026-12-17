import type { EntitlementState, PlanAdExperience, PlanContentAccess, PlanTier } from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import type { Entitlement, Prisma, SubscriptionPlan } from '@prisma/client';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { AuditService } from '../../kernel/audit/audit.service';
import { CacheService } from '../../kernel/cache/cache.service';
import { Clock } from '../../kernel/clock/clock';
import { OutboxService } from '../../kernel/events/outbox.service';
import { iso } from '../../kernel/util/time';
import type {
  CompPremiumCommand,
  EffectivePlan,
  EntitlementTransition,
  PlanBenefits,
  QualityHeight,
} from './access.types';

const FREE_PLAN_TTL_SECONDS = 30;
const LIVE_STATES: readonly EntitlementState[] = ['ACTIVE', 'GRACE'];

/**
 * Who has which plan until when (BR-600 to BR-626). `billing` translates the state of a provider into a transition, this
 * class stores it. Every change is one locked row plus one history row.
 */
@Injectable()
export class EntitlementsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cache: CacheService,
    private readonly clock: Clock,
    private readonly outbox: OutboxService,
    private readonly audit: AuditService,
  ) {}

  /**
   * Writes the state that the provider reports now. Deliveries can be late, repeated or out of order: the last write is
   * the newest truth, and one that changes nothing leaves no trace.
   */
  async apply(tx: Tx, e: EntitlementTransition): Promise<{ entitlementId: string; state: EntitlementState }> {
    const key = keyOf(e);
    // Two first deliveries of one purchase must not create two rows. There is no row to lock yet.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`entitlement:${JSON.stringify(key)}`}, 0))`;
    const found = await tx.entitlement.findFirst({
      where: key,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
    if (found && found.userId !== e.userId)
      throw new Error(`Entitlement ${found.id} belongs to another account`);
    const row = found ? await this.lock(tx, found.id) : null;
    const data = {
      state: e.to,
      planId: e.planId,
      startsAt: e.startsAt,
      periodEnd: e.periodEnd,
      graceEndsAt: e.graceEndsAt,
      accessUntil: LIVE_STATES.includes(e.to) ? e.accessUntil : null,
      autoRenew: e.autoRenew,
      // The paid period keeps what was sold with it (BR-601). Only a new period or another plan brings new benefits.
      ...(row && row.planId === e.planId && row.periodEnd >= e.periodEnd ? {} : benefitColumns(e.benefits)),
    };
    if (row && !isDifferent(row, data)) return { entitlementId: row.id, state: row.state };
    const saved = row
      ? await tx.entitlement.update({ where: { id: row.id }, data: { ...data, version: { increment: 1 } } })
      : await tx.entitlement.create({
          data: {
            ...data,
            ...benefitColumns(e.benefits),
            userId: e.userId,
            source: e.source,
            subscriptionId: e.subscriptionId,
            paymentId: e.paymentId,
            promotionId: e.promotionId,
            isTest: e.isTest,
          },
        });
    await this.remember(tx, saved, row?.state ?? null, {
      event: e.event,
      webhookEventId: e.webhookEventId,
      actorType: e.actor.type,
      actorId: e.actor.id,
    });
    return { entitlementId: saved.id, state: saved.state };
  }

  /** Benefits of all live rows together, or the FREE plan (BR-610). A period stacked after another one waits (BR-223). */
  async effective(userId: string, at: Date, tx?: Tx): Promise<EffectivePlan> {
    const rows = await (tx ?? this.prisma).entitlement.findMany({
      where: { userId, state: { in: [...LIVE_STATES] }, startsAt: { lte: at }, accessUntil: { gt: at } },
      orderBy: { accessUntil: 'desc' },
    });
    const free = await this.freePlan(tx);
    return {
      accessUntil: rows[0]?.accessUntil ?? null,
      benefits: rows.map(benefitsOf).reduce(union, free),
      entitlements: rows.map(({ id, planId, contentAccess }) => ({ id, planId, contentAccess })),
    };
  }

  /** A plan as a gift of the team (ADMIN_COMP). The caller has checked permission and, above the threshold, approval. */
  async grantComp(tx: Tx, cmd: CompPremiumCommand): Promise<{ entitlementId: string }> {
    const saved = await tx.entitlement.create({
      data: {
        ...benefitColumns(cmd.benefits),
        userId: cmd.userId,
        source: 'ADMIN_COMP',
        state: 'ACTIVE',
        planId: cmd.planId,
        startsAt: cmd.startsAt,
        periodEnd: cmd.accessUntil,
        accessUntil: cmd.accessUntil,
        grantedById: cmd.grantedBy.userId,
        reasonCode: cmd.reason.reasonCode,
        reasonText: cmd.reason.reasonText,
        approvalId: cmd.approvalId,
        isTest: cmd.isTest,
      },
    });
    await this.remember(tx, saved, null, {
      event: 'ADMIN_GRANTED',
      webhookEventId: null,
      actorType: 'STAFF',
      actorId: cmd.grantedBy.userId,
    });
    this.audit.record(tx, {
      action: 'access.premium.grant',
      entityType: 'entitlement',
      entityId: saved.id,
      after: { userId: cmd.userId, planId: cmd.planId, accessUntil: iso(cmd.accessUntil) },
      ...cmd.reason,
      ...(cmd.approvalId ? { approvalId: cmd.approvalId } : {}),
    });
    return { entitlementId: saved.id };
  }

  /**
   * Closes rows whose time is over, for lists and notifications. Access ended at `access_until` already. Returns the
   * number of closed rows, at most `limit`.
   */
  expireDue(limit: number): Promise<number> {
    const at = this.clock.now();
    return this.prisma.inTransaction(async (tx) => {
      const due = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM entitlements
         WHERE state IN ('ACTIVE', 'GRACE') AND access_until <= ${at}
         ORDER BY access_until LIMIT ${limit} FOR UPDATE SKIP LOCKED`;
      for (const { id } of due) {
        const before = await tx.entitlement.findUniqueOrThrow({ where: { id } });
        const saved = await tx.entitlement.update({
          where: { id },
          data: { state: 'EXPIRED', accessUntil: null, version: { increment: 1 } },
        });
        await this.remember(tx, saved, before.state, {
          event: before.state === 'GRACE' ? 'GRACE_EXPIRED' : 'EXPIRED',
          webhookEventId: null,
          actorType: 'SYSTEM',
          actorId: null,
        });
      }
      return due.length;
    });
  }

  /** What everybody has (BR-600). The row is configuration, so it may be 30 seconds old outside a transaction. */
  async freePlan(tx?: Tx): Promise<PlanBenefits> {
    if (tx) return this.readFreePlan(tx);
    return this.cache.wrap('access:free-plan', FREE_PLAN_TTL_SECONDS, () => this.readFreePlan(this.prisma));
  }

  private async readFreePlan(db: Tx | PrismaService): Promise<PlanBenefits> {
    const plan = await db.subscriptionPlan.findFirst({
      where: { tier: 'FREE', isActive: true },
      orderBy: { createdAt: 'asc' },
    });
    return plan ? benefitsOf({ ...plan, planTier: plan.tier }) : BR_601_FREE;
  }

  private async lock(tx: Tx, id: string): Promise<Entitlement> {
    await tx.$queryRaw`SELECT 1 FROM entitlements WHERE id = ${id}::uuid FOR UPDATE`;
    return tx.entitlement.findUniqueOrThrow({ where: { id } });
  }

  private async remember(
    tx: Tx,
    saved: Entitlement,
    from: EntitlementState | null,
    cause: Pick<
      Prisma.EntitlementEventUncheckedCreateInput,
      'event' | 'webhookEventId' | 'actorType' | 'actorId'
    >,
  ): Promise<void> {
    const occurredAt = this.clock.now();
    await tx.entitlementEvent.create({
      data: { entitlementId: saved.id, fromState: from, toState: saved.state, occurredAt, ...cause },
    });
    if (from === saved.state) return;
    await this.outbox.publish(tx, 'entitlement.changed', {
      userId: saved.userId,
      entitlementId: saved.id,
      from,
      to: saved.state,
    });
  }
}

/** Start values of BR-601, used while the plan table has no FREE row. */
const BR_601_FREE: PlanBenefits = {
  tier: 'FREE',
  contentAccess: 'FREE_ONLY',
  adExperience: 'FULL_ADS',
  earlyAccess: false,
  maxQualityHeight: 720,
  maxStreams: 1,
  maxDevices: 5,
  downloadsAllowed: false,
};

/** What makes a row the same purchase. */
function keyOf(e: EntitlementTransition): Prisma.EntitlementWhereInput {
  switch (e.source) {
    case 'SUBSCRIPTION':
      if (e.subscriptionId) return { source: e.source, subscriptionId: e.subscriptionId };
      break;
    case 'PREMIUM_PASS':
      if (e.paymentId) return { source: e.source, paymentId: e.paymentId };
      break;
    case 'PROMO':
      if (e.promotionId)
        return { source: e.source, userId: e.userId, promotionId: e.promotionId, startsAt: e.startsAt };
      break;
    case 'ADMIN_COMP':
      throw new Error('Staff grants go through grantComp');
  }
  throw new Error(`An entitlement of source ${e.source} needs the id of its purchase`);
}

type BenefitRow = Pick<
  SubscriptionPlan,
  | 'contentAccess'
  | 'adExperience'
  | 'earlyAccess'
  | 'maxQualityHeight'
  | 'maxStreams'
  | 'maxDevices'
  | 'downloadsAllowed'
> & { planTier: PlanTier };

const benefitsOf = (row: BenefitRow): PlanBenefits => ({
  tier: row.planTier,
  contentAccess: row.contentAccess,
  adExperience: row.adExperience,
  earlyAccess: row.earlyAccess,
  maxQualityHeight: row.maxQualityHeight as QualityHeight,
  maxStreams: row.maxStreams,
  maxDevices: row.maxDevices,
  downloadsAllowed: row.downloadsAllowed,
});
const benefitColumns = ({ tier, ...benefits }: PlanBenefits) => ({ planTier: tier, ...benefits });

/** From least to most. A CUSTOM plan has no fixed place, so any standard tier beside it gives the name. */
const TIERS: readonly PlanTier[] = ['FREE', 'CUSTOM', 'BASIC', 'STANDARD', 'PREMIUM'];
const CONTENT: readonly PlanContentAccess[] = ['FREE_ONLY', 'SELECTED', 'STANDARD', 'ALL'];
const ADS: readonly PlanAdExperience[] = ['FULL_ADS', 'REDUCED_ADS', 'AD_FREE'];
const best = <T>(order: readonly T[], a: T, b: T): T => (order.indexOf(a) >= order.indexOf(b) ? a : b);

const union = (a: PlanBenefits, b: PlanBenefits): PlanBenefits => ({
  tier: best(TIERS, a.tier, b.tier),
  contentAccess: best(CONTENT, a.contentAccess, b.contentAccess),
  adExperience: best(ADS, a.adExperience, b.adExperience),
  earlyAccess: a.earlyAccess || b.earlyAccess,
  maxQualityHeight: Math.max(a.maxQualityHeight, b.maxQualityHeight) as QualityHeight,
  maxStreams: Math.max(a.maxStreams, b.maxStreams),
  maxDevices: Math.max(a.maxDevices, b.maxDevices),
  downloadsAllowed: a.downloadsAllowed || b.downloadsAllowed,
});

const isDifferent = (row: Entitlement, next: Partial<Entitlement>): boolean =>
  (Object.keys(next) as (keyof Entitlement)[]).some((key) => {
    const [a, b] = [row[key], next[key]];
    return a instanceof Date && b instanceof Date ? a.getTime() !== b.getTime() : a !== b;
  });
