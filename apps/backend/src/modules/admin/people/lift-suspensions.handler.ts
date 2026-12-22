import { Injectable } from '@nestjs/common';
import { AuditService } from '../../../kernel/audit/audit.service';
import { Clock } from '../../../kernel/clock/clock';
import { JobHandler, type JobContext, type JobHandlerOf } from '../../../kernel/jobs/job-handler';
import { PrismaService } from '../../../prisma/prisma.service';
import { AccountsService } from '../../auth/accounts.service';

const BATCH = 100;

/**
 * Cron `users.lift-suspensions`, every 5 minutes: a suspension for 7 or 30 days ends by itself. The account becomes
 * ACTIVE again through `AccountsService.setStatus`, in one transaction with an audit record by the system, so the
 * date shown to the person and to staff is the date the lock really ends (at most 5 minutes later). A suspension
 * without an end date stays until a person restores it.
 */
@Injectable()
@JobHandler('users.lift-suspensions')
export class LiftSuspensionsHandler implements JobHandlerOf<'users.lift-suspensions'> {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly audit: AuditService,
    private readonly accounts: AccountsService,
  ) {}

  async handle(_data: object, { signal, logger }: JobContext): Promise<void> {
    const failures: unknown[] = [];
    for (;;) {
      // Served by the index ix_users_status_suspended_until (schema.prisma).
      const due = await this.prisma.user.findMany({
        where: { status: 'SUSPENDED', suspendedUntil: { lte: this.clock.now() } },
        select: { id: true },
        orderBy: [{ suspendedUntil: 'asc' }, { id: 'asc' }],
        take: BATCH,
      });
      let lifted = 0;
      for (const { id } of due) {
        if (signal.aborted) return;
        try {
          if (await this.lift(id)) lifted += 1;
        } catch (error) {
          // One account must not hold back the others. The retry of the job tries it again.
          logger.error({ err: error, userId: id }, 'A suspension that ended could not be lifted');
          failures.push(error);
        }
      }
      if (due.length < BATCH || lifted === 0) break;
    }
    if (failures.length > 0) throw failures[0];
  }

  /** False when a person restored, changed or prolonged the suspension first. */
  async lift(userId: string): Promise<boolean> {
    return this.prisma.inTransaction(async (tx) => {
      const before = await this.accounts.lock(tx, userId);
      const now = this.clock.now();
      if (before.status !== 'SUSPENDED' || !before.suspendedUntil || before.suspendedUntil > now) return false;
      await this.accounts.setStatus(tx, userId, 'ACTIVE', 'suspension period ended');
      this.audit.record(tx, {
        action: 'users.suspension.expire',
        entityType: 'user',
        entityId: userId,
        before: {
          status: before.status,
          suspendedUntil: before.suspendedUntil.toISOString(),
          userMessage: before.suspensionReason,
        },
        after: { status: 'ACTIVE' },
        reasonCode: 'OTHER',
        reasonText: 'The suspension period ended; lifted by the system',
      });
      return true;
    });
  }
}
