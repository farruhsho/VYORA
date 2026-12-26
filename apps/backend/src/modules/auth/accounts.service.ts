import type { SessionRevokeReason, UserStatus } from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import type { Prisma, User } from '@prisma/client';
import { notFound } from '../../common/errors/app-error';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { AuditService, type OverrideReason } from '../../kernel/audit/audit.service';
import { CacheService } from '../../kernel/cache/cache.service';
import { Clock } from '../../kernel/clock/clock';
import { ContextService } from '../../kernel/context/request-context';
import { OutboxService } from '../../kernel/events/outbox.service';
import type { AccountView } from './auth.types';
import { RolesService } from './roles.service';
import { SessionsService } from './sessions.service';

const REVOKE_REASONS: Record<Exclude<UserStatus, 'ACTIVE'>, SessionRevokeReason> = {
  SUSPENDED: 'ACCOUNT_SUSPENDED',
  PENDING_DELETION: 'ACCOUNT_DELETED',
  DELETED: 'ACCOUNT_DELETED',
};

export const toAccountView = (user: User): AccountView => ({
  id: user.id,
  email: user.email,
  emailVerified: user.emailVerifiedAt !== null,
  status: user.status,
  countryCode: user.countryCode,
  uiLocale: user.uiLocale,
  isTestAccount: user.isTestAccount,
  createdAt: user.createdAt,
});

@Injectable()
export class AccountsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly context: ContextService,
    private readonly clock: Clock,
    private readonly cache: CacheService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
    private readonly roles: RolesService,
    private readonly sessions: SessionsService,
  ) {}

  /** An ACTIVE account, with when it was made and its country. With `tx` read through the caller's transaction. */
  async findActive(userId: string, opts: { tx?: Tx } = {}): Promise<AccountView | null> {
    const user = await (opts.tx ?? this.prisma).user.findFirst({ where: { id: userId, status: 'ACTIVE' } });
    return user && toAccountView(user);
  }

  /**
   * Suspends, restores or schedules an account and ends its sessions unless it becomes ACTIVE. The last owner stays
   * (LAST_OWNER), and only an owner changes another owner's account (OWNER_PROTECTED).
   */
  async setStatus(
    tx: Tx,
    userId: string,
    status: UserStatus,
    reason: string,
    opts: { suspendedUntil?: Date; deletionScheduledFor?: Date; keepSessionId?: string } = {},
  ): Promise<void> {
    if (status === 'DELETED') throw new Error('An account becomes DELETED only through anonymize()');
    const user = await this.lock(tx, userId);
    const { actor } = this.context.get();
    if (actor.kind !== 'user' || actor.userId !== userId) await this.roles.requireMayActOn(tx, userId);
    if (status !== 'ACTIVE') await this.roles.requireAnotherOwner(tx, userId);
    const now = this.clock.now();
    await tx.user.update({
      where: { id: userId },
      data: {
        status,
        // A suspended person may ask for deletion. The suspension stays, so restoring the account does not lift it.
        ...(status === 'PENDING_DELETION'
          ? {}
          : {
              suspendedUntil: status === 'SUSPENDED' ? (opts.suspendedUntil ?? null) : null,
              suspensionReason: status === 'SUSPENDED' ? reason.slice(0, 500) : null,
            }),
        deletionRequestedAt: status === 'PENDING_DELETION' ? now : null,
        deletionScheduledFor: status === 'PENDING_DELETION' ? (opts.deletionScheduledFor ?? null) : null,
      },
    });
    if (status !== 'ACTIVE')
      await this.sessions.revokeAll(tx, userId, REVOKE_REASONS[status], opts.keepSessionId);
    await this.changed(tx, user, status);
  }

  /**
   * Day 30 of a deletion. The row stays, because payments and the ledger point to it, but nothing in it names the person
   * any more. Other modules erase their own data through `UserDataContributors`.
   */
  async anonymize(tx: Tx, userId: string): Promise<void> {
    const user = await this.lock(tx, userId);
    if (user.status === 'DELETED') return;
    await this.roles.requireAnotherOwner(tx, userId);
    const now = this.clock.now();
    await this.sessions.revokeAll(tx, userId, 'ACCOUNT_DELETED');
    await tx.session.updateMany({
      where: { userId },
      data: { deviceName: null, userAgent: null, ipHash: null },
    });
    await tx.userRoleAssignment.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: now } });
    await tx.oAuthAccount.deleteMany({ where: { userId } });
    await tx.emailToken.deleteMany({ where: { userId } });
    await tx.mfaRecoveryCode.deleteMany({ where: { userId } });
    await tx.deviceAccountLink.deleteMany({ where: { userId } });
    await tx.emailOutbox.deleteMany({ where: { userId } });
    await tx.user.update({
      where: { id: userId },
      data: {
        status: 'DELETED',
        email: null,
        emailVerifiedAt: null,
        passwordHash: null,
        birthDate: null,
        mfaEnabled: false,
        mfaSecretCiphertext: null,
        mfaEnrolledAt: null,
        mfaLastUsedStep: null,
        suspensionReason: null,
        rewardTimezone: null,
        rewardTimezoneNext: null,
        rewardTimezoneNextFrom: null,
        rewardCountryCode: null,
        rewardCountryChangedAt: null,
        piiScrubbedAt: now,
        deletedAt: now,
      },
    });
    this.audit.record(tx, {
      action: 'users.anonymize',
      entityType: 'user',
      entityId: userId,
      before: { status: user.status },
      after: { status: 'DELETED' },
    });
    await this.changed(tx, user, 'DELETED');
  }

  /** BR-804: only the owner, and for good. The database refuses to set it back. */
  async markAsTest(tx: Tx, userId: string, reason?: OverrideReason): Promise<void> {
    await tx.user.update({ where: { id: userId }, data: { isTestAccount: true } });
    this.audit.record(tx, {
      action: 'users.test-account',
      entityType: 'user',
      entityId: userId,
      before: { isTest: false },
      after: { isTest: true },
      ...(reason ? { reasonCode: reason.reasonCode, reasonText: reason.reasonText } : {}),
    });
    this.prisma.afterCommit(tx, () => this.cache.invalidateTag(`user:${userId}`));
  }

  async setUiLocale(tx: Tx, userId: string, uiLocale: string): Promise<void> {
    await tx.user.update({ where: { id: userId }, data: { uiLocale } });
  }

  /** The zone of the reward day. The rules about changes are in `users` (BR-452, BR-453). */
  async setRewardTimeZone(
    tx: Tx,
    userId: string,
    data: Pick<
      Prisma.UserUncheckedUpdateInput,
      'rewardTimezone' | 'rewardTimezoneNext' | 'rewardTimezoneNextFrom' | 'rewardTimezoneChangedAt'
    >,
  ): Promise<void> {
    await tx.user.update({ where: { id: userId }, data });
  }

  /** The reward country of the account and when it last moved; the rules about moves are in `ads` (BR-217). */
  async rewardCountry(db: Tx, userId: string): Promise<{ code: string | null; changedAt: Date | null }> {
    const row = await db.user.findUnique({
      where: { id: userId },
      select: { rewardCountryCode: true, rewardCountryChangedAt: true },
    });
    return { code: row?.rewardCountryCode ?? null, changedAt: row?.rewardCountryChangedAt ?? null };
  }

  async setRewardCountry(tx: Tx, userId: string, code: string, at: Date): Promise<void> {
    await tx.user.update({
      where: { id: userId },
      data: { rewardCountryCode: code, rewardCountryChangedAt: at },
    });
  }

  /** When an active account was made, read on `db`. Null for an account in any other state or none. */
  async activeSince(db: Tx, userId: string): Promise<Date | null> {
    const row = await db.user.findFirst({
      where: { id: userId, status: 'ACTIVE' },
      select: { createdAt: true },
    });
    return row?.createdAt ?? null;
  }

  async lock(tx: Tx, userId: string): Promise<User> {
    await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId}::uuid FOR UPDATE`;
    const user = await tx.user.findUnique({ where: { id: userId } });
    if (!user) throw notFound('user');
    return user;
  }

  private async changed(tx: Tx, user: User, to: UserStatus): Promise<void> {
    if (user.status === to) return;
    await this.outbox.publish(tx, 'user.status-changed', { userId: user.id, from: user.status, to });
    this.prisma.afterCommit(tx, () => this.cache.invalidateTag(`user:${user.id}`));
  }
}
