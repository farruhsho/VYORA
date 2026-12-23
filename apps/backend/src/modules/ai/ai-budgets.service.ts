import { SETTINGS } from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import type { AiBudget, BudgetScope } from '@prisma/client';
import { AppError } from '../../common/errors/app-error';
import { Clock } from '../../kernel/clock/clock';
import type { Tx } from '../../prisma/prisma.service';

/** A budget scope a job reserves against. */
export interface ScopeRef {
  scope: BudgetScope;
  scopeKey: string;
  userId?: string;
  projectId?: string;
  periodStart?: Date;
  /** Job-count quota of a new row. */
  maxJobs: number | null;
}

/** The two limits of the owner. They hold money back for every paid job, also when they are 0. */
export const PLATFORM_SCOPES = ['PLATFORM_DAILY', 'PLATFORM_MONTHLY'] as const;
export type PlatformScope = (typeof PLATFORM_SCOPES)[number];
export const isPlatformScope = (scope: BudgetScope): scope is PlatformScope =>
  (PLATFORM_SCOPES as readonly BudgetScope[]).includes(scope);

/** A scope without room for a job, and the code that says why. */
export interface ShortScope {
  scope: BudgetScope;
  code: 'BUDGET_NOT_SET' | 'BUDGET_EXCEEDED';
}

/** The day of a quota, in UTC. */
export const dayOf = (at: Date): string => at.toISOString().slice(0, 10);

/**
 * `ai_budgets` rows of the AI module (`ai.quota.*` live there, so the settings service refuses them).
 *
 * Money: a paid job must fit the platform limit of the day and of the month. Both start at 0, so nothing paid can start
 * until the owner sets them (BR-1201, D-045); a new day or month takes over the last limit. The budgets of a person and
 * of a project count the money too, and stop a job only when somebody gave them a limit above 0.
 *
 * A reservation is one conditional UPDATE per scope, in scope_key order, so two transactions cannot deadlock or overspend.
 */
@Injectable()
export class AiBudgetsService {
  constructor(private readonly clock: Clock) {}

  /** Daily job quota of a person: the contract default until an owner route can change it (P2). */
  static readonly userDailyJobs = SETTINGS['ai.quota.user_daily_jobs'].default as number;

  /** With `paid` the two platform limits are part of the reservation. */
  scopesFor(userId: string, projectId: string | null, paid = false): ScopeRef[] {
    const day = dayOf(this.clock.now());
    const scopes: ScopeRef[] = [
      ...(paid ? this.platformScopes() : []),
      {
        scope: 'USER_DAILY',
        scopeKey: `user:${userId}:${day}`,
        userId,
        periodStart: new Date(`${day}T00:00:00.000Z`),
        maxJobs: AiBudgetsService.userDailyJobs,
      },
    ];
    if (projectId)
      scopes.push({ scope: 'PROJECT', scopeKey: `project:${projectId}`, projectId, maxJobs: null });
    return scopes.sort((a, b) => a.scopeKey.localeCompare(b.scopeKey));
  }

  /** The platform limits of today and of this month, in UTC. */
  platformScopes(): ScopeRef[] {
    const day = dayOf(this.clock.now());
    const month = day.slice(0, 7);
    return [
      {
        scope: 'PLATFORM_MONTHLY',
        scopeKey: `platform:${month}`,
        periodStart: new Date(`${month}-01T00:00:00.000Z`),
        maxJobs: null,
      },
      {
        scope: 'PLATFORM_DAILY',
        scopeKey: `platform:${day}`,
        periodStart: new Date(`${day}T00:00:00.000Z`),
        maxJobs: null,
      },
    ];
  }

  /**
   * Which scopes have no room for `amount`, with the code the start would answer. A platform limit of 0 is «not set»; a
   * limit of 0 on a person or a project means that nobody limited it.
   */
  shortOf(
    rows: ReadonlyMap<
      string,
      Pick<AiBudget, 'scope' | 'limitMicrosUsd' | 'reservedMicrosUsd' | 'spentMicrosUsd'>
    >,
    amount: bigint,
  ): ShortScope[] {
    if (amount === 0n) return [];
    return [...rows.values()].flatMap<ShortScope>(
      ({ scope, limitMicrosUsd, reservedMicrosUsd, spentMicrosUsd }) => {
        if (limitMicrosUsd === 0n)
          return isPlatformScope(scope) ? [{ scope, code: 'BUDGET_NOT_SET' as const }] : [];
        return reservedMicrosUsd + spentMicrosUsd + amount > limitMicrosUsd
          ? [{ scope, code: 'BUDGET_EXCEEDED' as const }]
          : [];
      },
    );
  }

  /** Rows as they are now, without creating them. A missing row reads as a new one. */
  async peek(
    tx: Tx,
    scopes: readonly ScopeRef[],
  ): Promise<
    Map<
      string,
      Pick<
        AiBudget,
        'limitMicrosUsd' | 'reservedMicrosUsd' | 'spentMicrosUsd' | 'maxJobs' | 'jobCount' | 'scope'
      >
    >
  > {
    const rows = await tx.aiBudget.findMany({
      where: { scopeKey: { in: scopes.map(({ scopeKey }) => scopeKey) } },
    });
    const found = new Map(rows.map((row) => [row.scopeKey, row]));
    const result = new Map<string, (typeof rows)[number] | ReturnType<typeof emptyRow>>();
    for (const ref of scopes) {
      result.set(ref.scopeKey, found.get(ref.scopeKey) ?? emptyRow(ref, await this.carriedOver(tx, ref)));
    }
    return result;
  }

  /** The limits a new period starts with: those of the last period before it. Only for the platform limits. */
  private async carriedOver(
    tx: Tx,
    ref: ScopeRef,
  ): Promise<{ limitMicrosUsd: bigint; maxJobs: number | null }> {
    const last =
      isPlatformScope(ref.scope) && ref.periodStart
        ? await tx.aiBudget.findFirst({
            where: { scope: ref.scope, periodStart: { lt: ref.periodStart } },
            orderBy: { periodStart: 'desc' },
            select: { limitMicrosUsd: true, maxJobs: true },
          })
        : null;
    return last ?? { limitMicrosUsd: 0n, maxJobs: ref.maxJobs };
  }

  /** One writer at a time decides the limit of a period: `setBudget`, or the first job of a new day. */
  async lockScope(tx: Tx, scope: BudgetScope): Promise<void> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`ai-budget:${scope}`}, 0))`;
  }

  async ensure(tx: Tx, scopes: readonly ScopeRef[]): Promise<AiBudget[]> {
    const existing = new Set(
      (
        await tx.aiBudget.findMany({
          where: { scopeKey: { in: scopes.map(({ scopeKey }) => scopeKey) } },
          select: { scopeKey: true },
        })
      ).map(({ scopeKey }) => scopeKey),
    );
    for (const ref of scopes) {
      if (existing.has(ref.scopeKey)) continue;
      if (isPlatformScope(ref.scope)) await this.lockScope(tx, ref.scope);
      const { limitMicrosUsd, maxJobs } = await this.carriedOver(tx, ref);
      await tx.aiBudget.createMany({
        data: {
          scope: ref.scope,
          scopeKey: ref.scopeKey,
          userId: ref.userId ?? null,
          projectId: ref.projectId ?? null,
          periodStart: ref.periodStart ?? null,
          limitMicrosUsd,
          maxJobs,
        },
        skipDuplicates: true,
      });
    }
    const rows = await tx.aiBudget.findMany({
      where: { scopeKey: { in: scopes.map(({ scopeKey }) => scopeKey) } },
    });
    return rows.sort((a, b) => a.scopeKey.localeCompare(b.scopeKey));
  }

  /**
   * Reserves `amount` and `jobs` on every scope, or throws GENERATION_LIMIT_REACHED, BUDGET_NOT_SET or BUDGET_EXCEEDED
   * and changes nothing (the caller's transaction rolls back).
   */
  async reserve(tx: Tx, scopes: readonly ScopeRef[], amount: bigint, jobs: number): Promise<AiBudget[]> {
    const budgets = await this.ensure(tx, scopes);
    for (const budget of budgets) {
      // Without a limit of its own a person or a project does not stop money; the platform limits always do.
      const optional = !isPlatformScope(budget.scope);
      const updated = await tx.$executeRaw`
        UPDATE ai_budgets
           SET reserved_micros_usd = reserved_micros_usd + ${amount},
               job_count = job_count + ${jobs},
               version = version + 1,
               updated_at = ${this.clock.now()}
         WHERE id = ${budget.id}::uuid
           AND (max_jobs IS NULL OR job_count + ${jobs} <= max_jobs)
           AND (${amount} = 0
                OR (${optional} AND limit_micros_usd = 0)
                OR reserved_micros_usd + spent_micros_usd + ${amount} <= limit_micros_usd)`;
      if (updated === 1) continue;
      const row = await tx.aiBudget.findUniqueOrThrow({ where: { id: budget.id } });
      if (row.maxJobs !== null && row.jobCount + jobs > row.maxJobs) {
        throw new AppError('GENERATION_LIMIT_REACHED', { limit: row.maxJobs });
      }
      throw new AppError(row.limitMicrosUsd === 0n ? 'BUDGET_NOT_SET' : 'BUDGET_EXCEEDED', {
        scope: row.scope,
      });
    }
    return budgets;
  }

  /**
   * Whether the owner has taken away the room of a job that waits: a platform limit that holds it is now below what is
   * spent and reserved. After midnight the job still counts against the limit of the day it was confirmed on, but the
   * owner can change only the limit of today, so the job must fit into that one too.
   */
  async isOverLimit(tx: Tx, jobId: string): Promise<boolean> {
    const held = await tx.aiBudgetReservation.findMany({
      where: { jobId, status: 'RESERVED', budget: { scope: { in: [...PLATFORM_SCOPES] } } },
      include: { budget: true },
    });
    const now = this.platformScopes();
    const rows = await this.peek(tx, now);
    const isOver = (
      row: Pick<AiBudget, 'limitMicrosUsd' | 'reservedMicrosUsd' | 'spentMicrosUsd'>,
      more: bigint,
    ) => row.reservedMicrosUsd + row.spentMicrosUsd + more > row.limitMicrosUsd;
    return held.some(({ amountMicrosUsd, budget }) => {
      const { scopeKey } = now.find(({ scope }) => scope === budget.scope)!;
      if (isOver(budget, 0n)) return true;
      return scopeKey !== budget.scopeKey && isOver(rows.get(scopeKey)!, amountMicrosUsd);
    });
  }

  /** Gives back what a job had reserved and did not spend. The job count stays: the quota counts started jobs. */
  async release(tx: Tx, jobId: string): Promise<void> {
    const open = await tx.aiBudgetReservation.findMany({ where: { jobId, status: 'RESERVED' } });
    const now = this.clock.now();
    for (const reservation of open) {
      await tx.$executeRaw`
        UPDATE ai_budgets SET reserved_micros_usd = greatest(reserved_micros_usd - ${reservation.amountMicrosUsd}, 0),
               version = version + 1, updated_at = ${now}
         WHERE id = ${reservation.budgetId}::uuid`;
      await tx.aiBudgetReservation.update({
        where: { id: reservation.id },
        data: { status: 'RELEASED', updatedAt: now },
      });
    }
  }

  /** Turns the reservations of a finished job into spend. */
  async settle(tx: Tx, jobId: string, actualMicros: bigint): Promise<void> {
    const open = await tx.aiBudgetReservation.findMany({ where: { jobId, status: 'RESERVED' } });
    const now = this.clock.now();
    for (const reservation of open) {
      await tx.$executeRaw`
        UPDATE ai_budgets
           SET reserved_micros_usd = greatest(reserved_micros_usd - ${reservation.amountMicrosUsd}, 0),
               spent_micros_usd = spent_micros_usd + ${actualMicros},
               version = version + 1, updated_at = ${now}
         WHERE id = ${reservation.budgetId}::uuid`;
      await tx.aiBudgetReservation.update({
        where: { id: reservation.id },
        data: { status: 'SETTLED', settledMicrosUsd: actualMicros, settledAt: now, updatedAt: now },
      });
    }
  }
}

const emptyRow = (ref: ScopeRef, limits: { limitMicrosUsd: bigint; maxJobs: number | null }) => ({
  scope: ref.scope,
  ...limits,
  reservedMicrosUsd: 0n,
  spentMicrosUsd: 0n,
  jobCount: 0,
});
