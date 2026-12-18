import type {
  AdminRewardPolicy,
  AdminRewardPolicyList,
  AdminSetRewardPolicyRequest,
  ClientPlatform,
} from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import { AppError, notFound } from '../../common/errors/app-error';
import { AuditService, type OverrideReason } from '../../kernel/audit/audit.service';
import { Clock } from '../../kernel/clock/clock';
import { ContextService } from '../../kernel/context/request-context';
import { USER_DIRECTORY, PortsService, type UserDirectoryPort } from '../../kernel/ports/ports';
import { SettingsService } from '../../kernel/settings/settings.service';
import { iso, isoOrNull } from '../../kernel/util/time';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { nextMidnight } from '../users/time-zones';
import type { NewRewardPolicy, RewardPolicyView } from './ads.types';

/** The default row of every country without its own (BR-217). */
export const ANY_COUNTRY = 'ZZ';

/** Versions of the rules of rewarded unlocks (BR-217). A version never changes: a save retires it and adds the next. */
@Injectable()
export class RewardPoliciesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly settings: SettingsService,
    private readonly context: ContextService,
    private readonly ports: PortsService,
    private readonly clock: Clock,
  ) {}

  /** The most exact live version: country and platform, country, platform, default. */
  async resolve(
    countryCode: string | null,
    platform: ClientPlatform,
    at: Date,
    tx?: Tx,
  ): Promise<RewardPolicyView> {
    const country = countryCode ?? ANY_COUNTRY;
    const rows = await (tx ?? this.prisma).rewardedUnlockPolicy.findMany({
      where: {
        countryCode: { in: [...new Set([country, ANY_COUNTRY])] },
        OR: [{ platform }, { platform: null }],
        effectiveFrom: { lte: at },
        retiredAt: null,
      },
    });
    const rank = (row: RewardPolicyView) =>
      (row.countryCode === ANY_COUNTRY ? 2 : 0) + (row.platform === null ? 1 : 0);
    const [best] = rows.sort((a, b) => rank(a) - rank(b) || b.version - a.version);
    if (!best) throw new Error('No default rule of rewarded unlocks: the migration adds one');
    return best;
  }

  /** Zone whose midnight starts a new reward day for everybody (BR-216). */
  async resetTimeZone(tx?: Tx): Promise<string> {
    const read = <K extends 'rewards.unlock.reset_time_zone' | 'platform.time_zone'>(key: K) =>
      tx ? this.settings.getInTx(tx, key) : this.settings.get(key);
    return (await read('rewards.unlock.reset_time_zone')) ?? (await read('platform.time_zone'));
  }

  /** Retires the live version of the same country and platform and adds the next one, valid at once. */
  async publish(tx: Tx, next: NewRewardPolicy, reason: OverrideReason): Promise<RewardPolicyView> {
    const now = this.clock.now();
    const country = next.countryCode ?? ANY_COUNTRY;
    // Two saves of the same rule at once must not leave two live versions.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`reward-policy:${country}:${next.platform ?? '*'}`}, 0))`;
    const live = await tx.rewardedUnlockPolicy.findFirst({
      where: { countryCode: country, platform: next.platform, retiredAt: null },
    });
    if (live) await tx.rewardedUnlockPolicy.update({ where: { id: live.id }, data: { retiredAt: now } });
    const created = await tx.rewardedUnlockPolicy.create({
      data: {
        countryCode: country,
        platform: next.platform,
        isEnabled: next.isEnabled,
        dailyLimit: next.dailyLimit,
        weeklyLimit: next.weeklyLimit,
        titleDailyLimit: next.titleDailyLimit,
        cooldownSeconds: next.cooldownSeconds,
        minAccountAgeHours: next.minAccountAgeHours,
        requireVerifiedEmail: next.requireVerifiedEmail,
        maxRiskScore: next.maxRiskScore,
        allowedScopes: next.allowedScopes,
        durationMode: next.durationMode,
        durationHours: next.durationHours,
        fixedEndAt: next.fixedEndAt,
        effectiveFrom: now,
        createdById: next.createdById,
        reasonText: reason.reasonText,
        createdAt: now,
      },
    });
    this.audit.record(tx, {
      action: 'ads.reward_policy.publish',
      entityType: 'rewarded_unlock_policy',
      entityId: created.id,
      before: live ? auditOf(live) : { countryCode: country, platform: next.platform, policy: null },
      after: auditOf(created),
      ...reason,
    });
    return created;
  }

  // ---- admin routes (A20) -----------------------------------------------------------------------

  async list(includeRetired: boolean): Promise<AdminRewardPolicyList> {
    const rows = await this.prisma.rewardedUnlockPolicy.findMany({
      where: includeRetired ? {} : { retiredAt: null },
      orderBy: [{ countryCode: 'asc' }, { platform: 'asc' }, { version: 'desc' }],
    });
    const resetTimeZone = await this.resetTimeZone();
    const nextResetAt = await nextMidnight(this.prisma, this.clock.now(), resetTimeZone);
    return { resetTimeZone, nextResetAt: iso(nextResetAt), items: await this.views(rows) };
  }

  async set(request: AdminSetRewardPolicyRequest): Promise<AdminRewardPolicy> {
    const actor = this.context.user();
    const { reasonText, fixedEndAt, ...rule } = request;
    const created = await this.prisma.inTransaction((tx) =>
      this.publish(
        tx,
        { ...rule, fixedEndAt: fixedEndAt === null ? null : new Date(fixedEndAt), createdById: actor.userId },
        { reasonCode: 'OTHER', reasonText },
      ),
    );
    const [view] = await this.views([created]);
    return view!;
  }

  /** The country or platform falls back to the next wider rule. The default itself cannot end. */
  async retire(policyId: string, reason: OverrideReason): Promise<AdminRewardPolicy> {
    const retired = await this.prisma.inTransaction(async (tx) => {
      const [row] = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM rewarded_unlock_policies WHERE id = ${policyId}::uuid FOR UPDATE`;
      if (!row) throw notFound('reward policy');
      const live = await tx.rewardedUnlockPolicy.findUniqueOrThrow({ where: { id: policyId } });
      if (live.retiredAt !== null) throw new AppError('INVALID_STATE', { currentState: 'RETIRED' });
      if (live.countryCode === ANY_COUNTRY && live.platform === null) {
        throw new AppError('INVALID_STATE', { currentState: 'DEFAULT' });
      }
      const done = await tx.rewardedUnlockPolicy.update({
        where: { id: policyId },
        data: { retiredAt: this.clock.now() },
      });
      this.audit.record(tx, {
        action: 'ads.reward_policy.retire',
        entityType: 'rewarded_unlock_policy',
        entityId: policyId,
        before: auditOf(live),
        after: auditOf(done),
        ...reason,
      });
      return done;
    });
    const [view] = await this.views([retired]);
    return view!;
  }

  private async views(rows: readonly RewardPolicyView[]): Promise<AdminRewardPolicy[]> {
    const ids = rows.flatMap((row) => (row.createdById ? [row.createdById] : []));
    const people = ids.length
      ? await this.ports.require<UserDirectoryPort>(USER_DIRECTORY).refs(ids)
      : new Map<string, { id: string; displayName: string }>();
    return rows.map((row) => {
      const person = row.createdById ? people.get(row.createdById) : undefined;
      return {
        id: row.id,
        version: row.version,
        countryCode: row.countryCode === ANY_COUNTRY ? null : row.countryCode,
        platform: row.platform,
        isEnabled: row.isEnabled,
        dailyLimit: row.dailyLimit,
        weeklyLimit: row.weeklyLimit,
        titleDailyLimit: row.titleDailyLimit,
        cooldownSeconds: row.cooldownSeconds,
        minAccountAgeHours: row.minAccountAgeHours,
        requireVerifiedEmail: row.requireVerifiedEmail,
        maxRiskScore: row.maxRiskScore,
        allowedScopes: row.allowedScopes,
        durationMode: row.durationMode,
        durationHours: row.durationHours,
        fixedEndAt: isoOrNull(row.fixedEndAt),
        effectiveFrom: iso(row.effectiveFrom),
        retiredAt: isoOrNull(row.retiredAt),
        reasonText: row.reasonText,
        createdBy: person ? { id: person.id, displayName: person.displayName } : null,
        createdAt: iso(row.createdAt),
      };
    });
  }
}

/** Every rule value, for the before and after of the audit record. */
function auditOf(row: RewardPolicyView) {
  return {
    version: row.version,
    countryCode: row.countryCode,
    platform: row.platform,
    isEnabled: row.isEnabled,
    dailyLimit: row.dailyLimit,
    weeklyLimit: row.weeklyLimit,
    titleDailyLimit: row.titleDailyLimit,
    cooldownSeconds: row.cooldownSeconds,
    minAccountAgeHours: row.minAccountAgeHours,
    requireVerifiedEmail: row.requireVerifiedEmail,
    maxRiskScore: row.maxRiskScore,
    allowedScopes: row.allowedScopes,
    durationMode: row.durationMode,
    durationHours: row.durationHours,
    fixedEndAt: isoOrNull(row.fixedEndAt),
    retiredAt: isoOrNull(row.retiredAt),
  };
}
