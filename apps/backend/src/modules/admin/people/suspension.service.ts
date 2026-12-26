import {
  hasPermission,
  type AdminMarkTestAccountRequest,
  type AdminReasonRequest,
  type AdminSuspendUserRequest,
  type AdminUserState,
} from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import type { User } from '@prisma/client';
import { AppError } from '../../../common/errors/app-error';
import { AuditService } from '../../../kernel/audit/audit.service';
import { Clock } from '../../../kernel/clock/clock';
import type { UserActor } from '../../../kernel/context/actor';
import { DAY, HOUR, addMs } from '../../../kernel/util/time';
import { PrismaService, type Tx } from '../../../prisma/prisma.service';
import { AccountSecurityService } from '../../auth/account-security.service';
import { AccountsService } from '../../auth/accounts.service';

const DURATION_MS: Record<AdminSuspendUserRequest['duration'], number | null> = {
  DAYS_7: 7 * DAY,
  DAYS_30: 30 * DAY,
  INDEFINITE: null,
};
/** The same limit `AccountSecurityService` keeps; above it the link would silently not be sent. */
const MAX_LINKS_PER_HOUR = 5;

const stateOf = (user: Pick<User, 'id' | 'status' | 'suspendedUntil' | 'isTestAccount'>): AdminUserState => ({
  id: user.id,
  status: user.status,
  suspendedUntil: user.suspendedUntil?.toISOString() ?? null,
  isTestAccount: user.isTestAccount,
});

/**
 * The state changes staff make on an account: suspend and restore (BR-850, BR-860), the reset link and the test flag
 * (BR-804). Each one runs in one transaction with its audit record; the services of `auth` do the change itself.
 */
@Injectable()
export class SuspensionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly audit: AuditService,
    private readonly accounts: AccountsService,
    private readonly security: AccountSecurityService,
  ) {}

  /** Ends every session of the account in the same transaction (`AccountsService.setStatus`). */
  async suspend(actor: UserActor, userId: string, body: AdminSuspendUserRequest): Promise<AdminUserState> {
    if (actor.userId === userId) throw new AppError('SELF_TARGET_FORBIDDEN');
    return this.prisma.inTransaction(async (tx) => {
      const before = await this.accounts.lock(tx, userId);
      if (before.status !== 'ACTIVE') throw new AppError('INVALID_STATE', { currentState: before.status });
      await this.requireMayChangeStaff(tx, actor, userId);
      const ms = DURATION_MS[body.duration];
      const until = ms === null ? undefined : addMs(this.clock.now(), ms);
      const endedSessions = await tx.session.count({ where: { userId, revokedAt: null } });
      // `setStatus` checks OWNER_PROTECTED and LAST_OWNER and ends the sessions.
      await this.accounts.setStatus(tx, userId, 'SUSPENDED', body.userMessage, until ? { suspendedUntil: until } : {});
      const after = await tx.user.findUniqueOrThrow({ where: { id: userId } });
      this.audit.record(tx, {
        action: 'users.suspend',
        entityType: 'user',
        entityId: userId,
        before: { status: before.status },
        after: {
          status: after.status,
          duration: body.duration,
          suspendedUntil: after.suspendedUntil?.toISOString() ?? null,
          userMessage: body.userMessage,
          endedSessions,
        },
        reasonCode: body.reasonCode,
        reasonText: body.reasonText,
      });
      return stateOf(after);
    });
  }

  async restore(actor: UserActor, userId: string, body: AdminReasonRequest): Promise<AdminUserState> {
    if (actor.userId === userId) throw new AppError('SELF_TARGET_FORBIDDEN');
    return this.prisma.inTransaction(async (tx) => {
      const before = await this.accounts.lock(tx, userId);
      if (before.status !== 'SUSPENDED') throw new AppError('INVALID_STATE', { currentState: before.status });
      await this.requireMayChangeStaff(tx, actor, userId);
      await this.accounts.setStatus(tx, userId, 'ACTIVE', body.reasonText);
      const after = await tx.user.findUniqueOrThrow({ where: { id: userId } });
      this.audit.record(tx, {
        action: 'users.restore',
        entityType: 'user',
        entityId: userId,
        before: {
          status: before.status,
          suspendedUntil: before.suspendedUntil?.toISOString() ?? null,
          userMessage: before.suspensionReason,
        },
        after: { status: after.status },
        reasonCode: body.reasonCode,
        reasonText: body.reasonText,
      });
      return stateOf(after);
    });
  }

  /** Staff never see the link: the mail goes to the address of the account (`AccountSecurityService`). */
  async sendPasswordReset(userId: string): Promise<void> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, status: true },
    });
    if (!user) throw new AppError('NOT_FOUND', { resource: 'user' });
    if (user.email === null || user.status === 'DELETED') {
      throw new AppError('INVALID_STATE', { currentState: user.email === null ? 'NO_EMAIL' : user.status });
    }
    const recent = await this.prisma.emailToken.count({
      where: { userId, createdAt: { gt: addMs(this.clock.now(), -HOUR) } },
    });
    if (recent >= MAX_LINKS_PER_HOUR) throw new AppError('INVALID_STATE', { currentState: 'TOO_MANY_LINKS' });
    await this.security.requestPasswordReset(user.email);
    await this.prisma.inTransaction(async (tx) => {
      this.audit.record(tx, {
        action: 'users.password-reset.send',
        entityType: 'user',
        entityId: userId,
        after: { sent: true },
      });
    });
  }

  /** BR-804: for good. The database refuses to set the flag back. */
  async markTest(actor: UserActor, userId: string, body: AdminMarkTestAccountRequest): Promise<AdminUserState> {
    return this.prisma.inTransaction(async (tx) => {
      const before = await this.accounts.lock(tx, userId);
      if (before.isTestAccount || before.status === 'DELETED') {
        throw new AppError('INVALID_STATE', {
          currentState: before.isTestAccount ? 'TEST_ACCOUNT' : before.status,
        });
      }
      await this.requireMayChangeStaff(tx, actor, userId);
      await this.accounts.markAsTest(tx, userId, { reasonCode: body.reasonCode, reasonText: body.reasonText });
      return stateOf({ ...before, isTestAccount: true });
    });
  }

  /**
   * The account of a member of staff changes only with `roles.manage` (contract of suspendUser); an owner's only by an
   * owner (BR-860, checked again by `setStatus`).
   */
  private async requireMayChangeStaff(tx: Tx, actor: UserActor, userId: string): Promise<void> {
    const owner = await tx.userRoleAssignment.count({
      where: { userId, revokedAt: null, role: { key: 'owner' } },
    });
    if (owner > 0 && !actor.roles.includes('owner')) throw new AppError('OWNER_PROTECTED');
    const staff = await tx.userRoleAssignment.count({
      where: {
        userId,
        revokedAt: null,
        OR: [{ expiresAt: null }, { expiresAt: { gt: this.clock.now() } }],
      },
    });
    if (staff > 0 && !hasPermission(actor.permissions, 'roles.manage')) {
      throw new AppError('FORBIDDEN', { permission: 'roles.manage' });
    }
  }
}
