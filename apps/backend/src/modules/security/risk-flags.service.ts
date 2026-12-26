import {
  hasPermission,
  type DecideRiskFlagRequest,
  type Page,
  type RiskFlagDecision,
  type RiskFlagDetail,
  type RiskFlagKind,
  type RiskFlagStatus,
  type RiskFlagSummary,
  type SetRiskRewardHoldRequest,
} from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import type { Prisma, RiskFlag } from '@prisma/client';
import { AppError, notFound } from '../../common/errors/app-error';
import { AuditService } from '../../kernel/audit/audit.service';
import { Clock } from '../../kernel/clock/clock';
import type { UserActor } from '../../kernel/context/actor';
import { ContextService } from '../../kernel/context/request-context';
import { decodeCursor, encodeCursor } from '../../kernel/util/pagination';
import { DAY, addMs, iso, isoOrNull } from '../../kernel/util/time';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { DevicesService } from '../auth/devices.service';
import { SecurityPeople, cleanSignals, type PersonRef } from './security-refs';

export interface RiskFlagQuery {
  kind?: RiskFlagKind[] | undefined;
  status?: RiskFlagStatus[] | undefined;
  userId?: string | undefined;
  minScore?: number | undefined;
  sort: 'createdAt' | '-createdAt' | 'score' | '-score';
  cursor?: string | undefined;
  limit: number;
}

/** What finance sees with `security.risk.payment.read`: flags about payments and refunds only. */
export const PAYMENT_KINDS: readonly RiskFlagKind[] = [
  'REFUND_ABUSE',
  'CHARGEBACK',
  'PAYMENT_FRAUD',
  'WEB_PURCHASE_BLOCK',
];
/** Points of BR-541, in the order they add up to a score. */
const POINT_KEYS = ['deviceScore', 'manyAccounts', 'datacenterIp', 'capStreak'] as const;
const HOLD_MAX_DAYS = 30;
/** A browser or phone clock may run ahead of the server: a hold asked for the full 30 days is cut to 30, not refused. */
const HOLD_CLOCK_SKEW_MS = 60 * 60 * 1000;
const ACCOUNTS_WINDOW_DAYS = 30;

/**
 * The review queue of `risk_flags` (A45). Deciding a flag is a state change with a reason; holding rewards changes the
 * block of the device that `RiskService` sets itself (BR-541): it stops rewarded unlocks only, coins and plans stay.
 */
@Injectable()
export class RiskFlagsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly devices: DevicesService,
    private readonly people: SecurityPeople,
    private readonly audit: AuditService,
    private readonly context: ContextService,
    private readonly clock: Clock,
  ) {}

  async list(query: RiskFlagQuery): Promise<Page<RiskFlagSummary>> {
    const byScore = query.sort.endsWith('score');
    const direction = query.sort.startsWith('-') ? 'desc' : 'asc';
    const cursor = decodeCursor(query.cursor);
    const where: Prisma.RiskFlagWhereInput = {
      AND: [
        scopeOf(this.context.user()),
        query.kind?.length ? { kind: { in: query.kind } } : {},
        query.status?.length ? { status: { in: query.status } } : {},
        query.userId ? { userId: query.userId } : {},
        query.minScore === undefined ? {} : { score: { gte: query.minScore } },
        cursor ? afterCursor(byScore, direction, cursor) : {},
      ],
    };
    const rows = await this.prisma.riskFlag.findMany({
      where,
      orderBy: byScore
        ? [{ score: { sort: direction, nulls: 'last' } }, { id: direction }]
        : [{ createdAt: direction }, { id: direction }],
      take: query.limit + 1,
    });
    const visible = rows.slice(0, query.limit);
    const person = await this.people.of(visible.map((row) => row.userId));
    const last = visible.at(-1);
    return {
      items: visible.map((row) => summaryOf(row, person)),
      nextCursor:
        rows.length > query.limit && last
          ? encodeCursor([byScore ? last.score : iso(last.createdAt), last.id])
          : null,
    };
  }

  async get(flagId: string): Promise<RiskFlagDetail> {
    return this.detail(this.prisma, await this.find(this.prisma, flagId));
  }

  /**
   * Confirms or clears an open flag. Rewarded unlocks are never held for review (they are granted or refused at once),
   * so there is nothing to credit or reject here. Taking back credited rewards is a money movement that waits for a
   * decision of the owner: it is refused, and nothing moves.
   */
  async decide(flagId: string, body: DecideRiskFlagRequest): Promise<RiskFlagDecision> {
    const actor = this.context.user();
    if (body.reverseRewards) {
      throw new AppError('INVALID_STATE', { currentState: 'REWARD_REVERSAL_NOT_AVAILABLE' });
    }
    await this.prisma.inTransaction(async (tx) => {
      const flag = await this.lock(tx, flagId);
      await this.refuseSelf(tx, flag, actor);
      // A repeat (also of a lost answer) finds the flag closed: 409 with its state, which the screen reloads.
      if (flag.status !== 'OPEN') throw new AppError('INVALID_STATE', { currentState: flag.status });
      const now = this.clock.now();
      await tx.riskFlag.update({
        where: { id: flag.id },
        data: { status: body.status, resolution: body.resolution, resolvedAt: now, resolvedById: actor.userId },
      });
      this.audit.record(tx, {
        action: 'security.risk_flag.decide',
        entityType: 'risk_flag',
        entityId: flag.id,
        before: { status: flag.status },
        after: { status: body.status, kind: flag.kind },
        reasonText: body.resolution,
      });
    });
    // After the commit: the audit record, written last in the transaction, is part of the timeline.
    return { flag: await this.get(flagId), reversalApprovalId: null };
  }

  /** BR-541: at most 30 days ahead; `until: null` ends the hold. The stored risk score stays that of `auth`. */
  async setRewardHold(flagId: string, body: SetRiskRewardHoldRequest): Promise<RiskFlagDetail> {
    const actor = this.context.user();
    const now = this.clock.now();
    const latest = addMs(now, HOLD_MAX_DAYS * DAY);
    const asked = body.until === null ? null : new Date(body.until);
    if (asked !== null && (asked <= now || asked > addMs(latest, HOLD_CLOCK_SKEW_MS))) {
      throw new AppError('VALIDATION_FAILED', [
        { path: 'body.until', code: 'custom', message: 'A hold ends in the future and at most 30 days ahead' },
      ]);
    }
    const until = asked !== null && asked > latest ? latest : asked;
    await this.prisma.inTransaction(async (tx) => {
      const flag = await this.lock(tx, flagId);
      await this.refuseSelf(tx, flag, actor);
      if (flag.deviceId === null || flag.status !== 'OPEN') {
        throw new AppError('INVALID_STATE', { currentState: flag.deviceId === null ? 'NO_DEVICE' : flag.status });
      }
      const device = await tx.device.findUnique({
        where: { id: flag.deviceId },
        select: { id: true, riskScore: true, rewardsBlockedUntil: true },
      });
      if (!device) throw new AppError('INVALID_STATE', { currentState: 'NO_DEVICE' });
      await this.devices.setRisk(tx, device.id, device.riskScore, until);
      this.audit.record(tx, {
        action: 'security.risk_flag.reward_hold',
        entityType: 'risk_flag',
        entityId: flag.id,
        before: { deviceId: device.id, rewardsBlockedUntil: isoOrNull(device.rewardsBlockedUntil) },
        after: { deviceId: device.id, rewardsBlockedUntil: isoOrNull(until) },
        reasonText: body.reason,
      });
    });
    return this.get(flagId);
  }

  /**
   * Nobody decides a flag about themselves: neither one raised on their account nor one raised on a device their account
   * has used (device-only flags of `RiskService` and the ad caps carry no user).
   */
  private async refuseSelf(tx: Tx, flag: RiskFlag, actor: UserActor): Promise<void> {
    if (flag.userId === actor.userId) throw new AppError('SELF_TARGET_FORBIDDEN');
    if (flag.deviceId === null) return;
    const link = await tx.deviceAccountLink.findUnique({
      where: { deviceId_userId: { deviceId: flag.deviceId, userId: actor.userId } },
      select: { id: true },
    });
    if (link) throw new AppError('SELF_TARGET_FORBIDDEN');
  }

  private async find(db: Tx | PrismaService, flagId: string): Promise<RiskFlag> {
    const flag = await db.riskFlag.findFirst({ where: { AND: [{ id: flagId }, scopeOf(this.context.user())] } });
    if (!flag) throw notFound('risk_flag');
    return flag;
  }

  private async lock(tx: Tx, flagId: string): Promise<RiskFlag> {
    await tx.$queryRaw`SELECT 1 FROM risk_flags WHERE id = ${flagId}::uuid FOR UPDATE`;
    return this.find(tx, flagId);
  }

  private async detail(db: Tx | PrismaService, flag: RiskFlag): Promise<RiskFlagDetail> {
    const now = this.clock.now();
    const [device, accountCount, rewardLots, holds] = await Promise.all([
      flag.deviceId
        ? db.device.findUnique({
            where: { id: flag.deviceId },
            select: { id: true, platform: true, riskScore: true, rewardsBlockedUntil: true },
          })
        : null,
      flag.deviceId
        ? db.deviceAccountLink.count({
            where: { deviceId: flag.deviceId, lastSeenAt: { gte: addMs(now, -ACCOUNTS_WINDOW_DAYS * DAY) } },
          })
        : 0,
      // Bonus coins that rewarded ads credited and that are still in the wallet (BR-544).
      flag.userId
        ? db.coinLot.aggregate({
            _sum: { remaining: true },
            where: {
              userId: flag.userId,
              source: 'AD_REWARD',
              remaining: { gt: 0 },
              OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
            },
          })
        : null,
      db.auditLog.findMany({
        where: { entityType: 'risk_flag', entityId: flag.id, result: 'SUCCESS' },
        orderBy: { seq: 'asc' },
        select: { occurredAt: true, action: true, after: true, actorUserId: true },
      }),
    ]);
    const person = await this.people.of([flag.userId, flag.resolvedById]);
    return {
      ...summaryOf(flag, person),
      signals: signalsOf(flag.signals),
      device: device
        ? {
            id: device.id,
            platform: device.platform,
            riskScore: device.riskScore,
            accountCount,
            rewardsBlockedUntil: isoOrNull(device.rewardsBlockedUntil),
          }
        : null,
      timeline: timelineOf(flag, holds),
      reversibleRewardCoins: rewardLots?._sum.remaining ?? 0,
      resolvedBy: person(flag.resolvedById),
      resolution: flag.resolution,
    };
  }
}

/** Finance sees the payment kinds only; a flag of another kind answers like one that does not exist. */
function scopeOf(actor: UserActor): Prisma.RiskFlagWhereInput {
  if (hasPermission(actor.permissions, 'security.risk.read')) return {};
  if (hasPermission(actor.permissions, 'security.risk.payment.read')) return { kind: { in: [...PAYMENT_KINDS] } };
  throw new AppError('FORBIDDEN', { permission: 'security.risk.read' });
}

function afterCursor(
  byScore: boolean,
  direction: 'asc' | 'desc',
  [value, id]: readonly [string | number | null, string],
): Prisma.RiskFlagWhereInput {
  const op = direction === 'asc' ? 'gt' : 'lt';
  if (!byScore) {
    const at = new Date(String(value));
    return { OR: [{ createdAt: { [op]: at } }, { createdAt: at, id: { [op]: id } }] };
  }
  // Scores without a value come last in both directions.
  if (value === null) return { score: null, id: { [op]: id } };
  return {
    OR: [{ score: { [op]: Number(value) } }, { score: Number(value), id: { [op]: id } }, { score: null }],
  };
}

function summaryOf(row: RiskFlag, person: (id: string | null) => PersonRef | null): RiskFlagSummary {
  return {
    id: row.id,
    kind: row.kind,
    status: row.status,
    user: person(row.userId),
    deviceId: row.deviceId,
    score: row.score,
    createdAt: iso(row.createdAt),
    resolvedAt: isoOrNull(row.resolvedAt),
  };
}

/** The rule first, then the points of BR-541, then the other counters as they were stored. */
export function signalsOf(value: Prisma.JsonValue): RiskFlagDetail['signals'] {
  const clean = cleanSignals(value) ?? {};
  const out: RiskFlagDetail['signals'] = [];
  if (typeof clean.rule === 'string') out.push({ code: 'rule', points: null, detail: clean.rule });
  for (const key of POINT_KEYS) {
    if (typeof clean[key] === 'number') out.push({ code: key, points: Math.trunc(clean[key]), detail: null });
  }
  for (const [key, item] of Object.entries(clean)) {
    if (key === 'rule' || (POINT_KEYS as readonly string[]).includes(key)) continue;
    out.push({
      code: key,
      points: null,
      detail: item === null ? null : typeof item === 'object' ? JSON.stringify(item).slice(0, 300) : String(item),
    });
  }
  return out;
}

/** Stable codes the screen translates: RAISED, UPDATED, HOLD_SET, HOLD_ENDED, CONFIRMED, CLEARED. */
function timelineOf(
  flag: RiskFlag,
  records: readonly { occurredAt: Date; action: string; after: Prisma.JsonValue }[],
): RiskFlagDetail['timeline'] {
  const out: RiskFlagDetail['timeline'] = [{ at: iso(flag.createdAt), text: 'RAISED' }];
  if (flag.updatedAt.getTime() - flag.createdAt.getTime() > 1000 && flag.status === 'OPEN') {
    out.push({ at: iso(flag.updatedAt), text: 'UPDATED' });
  }
  for (const record of records) {
    const after = (record.after ?? {}) as { rewardsBlockedUntil?: string | null; status?: string };
    if (record.action === 'security.risk_flag.reward_hold') {
      out.push({
        at: iso(record.occurredAt),
        text: after.rewardsBlockedUntil ? `HOLD_SET:${after.rewardsBlockedUntil}` : 'HOLD_ENDED',
      });
    } else if (record.action === 'security.risk_flag.decide' && after.status) {
      out.push({ at: iso(record.occurredAt), text: after.status });
    }
  }
  if (flag.resolvedAt && !records.some((record) => record.action === 'security.risk_flag.decide')) {
    out.push({ at: iso(flag.resolvedAt), text: flag.status });
  }
  return out.sort((a, b) => a.at.localeCompare(b.at));
}
