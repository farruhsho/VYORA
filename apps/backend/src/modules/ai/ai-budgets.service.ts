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

/** The day of a quota, in UTC. */
export const dayOf = (at: Date): string => at.toISOString().slice(0, 10);

/**
 * `ai_budgets` rows of the AI module (`ai.quota.*` live there, so the settings service refuses them). Rows are created
 * on first use with limit 0: a free job passes, a paid one meets BUDGET_NOT_SET (BR-1201). A reservation is one
 * conditional UPDATE per scope, in scope_key order, so two transactions cannot deadlock or overspend.
 */
@Injectable()
export class AiBudgetsService {
  constructor(private readonly clock: Clock) {}

  /** Daily job quota of a person: the contract default until an owner route can change it (P2). */
  static readonly userDailyJobs = SETTINGS['ai.quota.user_daily_jobs'].default as number;

  scopesFor(userId: string, projectId: string | null): ScopeRef[] {
    const day = dayOf(this.clock.now());
    const scopes: ScopeRef[] = [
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
    return new Map(
      scopes.map((ref) => [
        ref.scopeKey,
        found.get(ref.scopeKey) ?? {
          scope: ref.scope,
          limitMicrosUsd: 0n,
          reservedMicrosUsd: 0n,
          spentMicrosUsd: 0n,
          maxJobs: ref.maxJobs,
          jobCount: 0,
        },
      ]),
    );
  }

  async ensure(tx: Tx, scopes: readonly ScopeRef[]): Promise<AiBudget[]> {
    await tx.aiBudget.createMany({
      data: scopes.map((ref) => ({
        scope: ref.scope,
        scopeKey: ref.scopeKey,
        userId: ref.userId ?? null,
        projectId: ref.projectId ?? null,
        periodStart: ref.periodStart ?? null,
        limitMicrosUsd: 0n,
        maxJobs: ref.maxJobs,
      })),
      skipDuplicates: true,
    });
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
      const updated = await tx.$executeRaw`
        UPDATE ai_budgets
           SET reserved_micros_usd = reserved_micros_usd + ${amount},
               job_count = job_count + ${jobs},
               version = version + 1,
               updated_at = ${this.clock.now()}
         WHERE id = ${budget.id}::uuid
           AND (max_jobs IS NULL OR job_count + ${jobs} <= max_jobs)
           AND (${amount} = 0 OR reserved_micros_usd + spent_micros_usd + ${amount} <= limit_micros_usd)`;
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
