import type {
  ResetSecurityMfaRequest,
  RevokeSecuritySessionsRequest,
  SecurityMfaReset,
  SecurityRevokedSessions,
} from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import { AppError, notFound } from '../../common/errors/app-error';
import { AuditService } from '../../kernel/audit/audit.service';
import { ContextService } from '../../kernel/context/request-context';
import { MailService } from '../../kernel/mail/mail.service';
import { OWNER_ALERTS, PortsService, type OwnerAlertsPort } from '../../kernel/ports/ports';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { MfaService } from '../auth/mfa.service';
import { RolesService } from '../auth/roles.service';
import { SessionsService } from '../auth/sessions.service';

const OWNER = 'owner';

/**
 * A45: the second factor and the sessions of staff, from the security center and the staff list. Only an owner resets
 * the second factor of a staff member or acts on an owner (BR-860); every reset tells the person and the owners
 * (BR-858).
 */
@Injectable()
export class SecurityAdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly context: ContextService,
    private readonly audit: AuditService,
    private readonly mail: MailService,
    private readonly ports: PortsService,
    private readonly roles: RolesService,
    private readonly mfa: MfaService,
    private readonly sessions: SessionsService,
  ) {}

  /**
   * A viewer then signs in with the password alone. A staff member keeps two steps: the one-time code is the only
   * recovery code, and the owner hands it over in person. All sessions end.
   */
  async resetMfa(userId: string, request: ResetSecurityMfaRequest): Promise<SecurityMfaReset> {
    const actor = this.context.user();
    if (userId === actor.userId) throw new AppError('SELF_TARGET_FORBIDDEN');
    return this.prisma.inTransaction(async (tx) => {
      const user = await this.lockUser(tx, userId);
      if (!user.mfaEnabled) throw new AppError('MFA_NOT_ENABLED');
      await this.roles.requireMayActOn(tx, userId);
      const { roles } = await this.roles.permissionsOf(userId, tx);
      const isStaff = roles.length > 0;
      if (isStaff && !(actor.isStaffSession && actor.roles.includes(OWNER)))
        throw new AppError('FORBIDDEN', { permission: 'owner' });
      let oneTimeCode: string | null = null;
      if (isStaff) {
        // Tells every owner itself.
        oneTimeCode = await this.mfa.resetForStaff(tx, userId);
      } else {
        await this.mfa.reset(tx, userId);
        await this.ports.find<OwnerAlertsPort>(OWNER_ALERTS)?.security(tx, 'SECOND_FACTOR_RESET', userId);
      }
      const revokedCount = await this.sessions.revokeAll(tx, userId, 'MFA_RESET');
      this.audit.record(tx, {
        action: 'security.mfa.reset',
        entityType: 'user',
        entityId: userId,
        after: { staff: isStaff, revokedSessions: revokedCount },
        reasonCode: request.reasonCode,
        reasonText: request.reasonText.trim(),
      });
      if (user.email) {
        await this.mail.queue(tx, {
          toUserId: userId,
          toEmail: user.email,
          template: 'auth.mfa-changed',
          locale: user.uiLocale,
          params: { enabled: false },
          isTest: user.isTestAccount,
        });
      }
      return { revokedCount, oneTimeCode };
    });
  }

  /** Every session of a staff member, or chosen ones. The caller's own account refuses the whole request. */
  async revokeStaffSessions(request: RevokeSecuritySessionsRequest): Promise<SecurityRevokedSessions> {
    const actor = this.context.user();
    return this.prisma.inTransaction(async (tx) => {
      let revokedCount = 0;
      let userIds: string[];
      if (request.scope === 'USER') {
        if (request.userId === actor.userId) throw new AppError('SELF_TARGET_FORBIDDEN');
        await this.lockUser(tx, request.userId);
        await this.requireStaffTarget(tx, request.userId);
        revokedCount = await this.sessions.revokeAll(tx, request.userId, 'ADMIN');
        userIds = [request.userId];
      } else {
        const ids = [...new Set(request.sessionIds)];
        const rows = await tx.session.findMany({
          where: { id: { in: ids } },
          select: { id: true, userId: true, revokedAt: true },
          orderBy: { id: 'asc' },
        });
        if (rows.length !== ids.length) throw notFound('session');
        if (rows.some((row) => row.userId === actor.userId)) throw new AppError('SELF_TARGET_FORBIDDEN');
        userIds = [...new Set(rows.map((row) => row.userId))].sort();
        for (const userId of userIds) await this.requireStaffTarget(tx, userId);
        for (const row of rows) {
          if (row.revokedAt) continue;
          await this.sessions.revoke(tx, row.id, 'ADMIN');
          revokedCount += 1;
        }
      }
      this.audit.record(tx, {
        action: 'security.staff_sessions.revoke',
        entityType: 'user',
        entityId: userIds.length === 1 ? userIds[0]! : null,
        after: {
          scope: request.scope,
          userIds,
          ...(request.scope === 'SESSIONS' ? { sessionIds: [...new Set(request.sessionIds)].sort() } : {}),
          revokedCount,
        },
        reasonText: request.reason.trim(),
      });
      return { revokedCount };
    });
  }

  /** Staff sessions only: a viewer's sessions are ended through `revokeSessions`. An owner's only by an owner. */
  private async requireStaffTarget(tx: Tx, userId: string): Promise<void> {
    const { roles } = await this.roles.permissionsOf(userId, tx);
    if (roles.length === 0) throw new AppError('FORBIDDEN', { permission: 'security.session.revoke' });
    await this.roles.requireMayActOn(tx, userId);
  }

  private async lockUser(tx: Tx, userId: string) {
    const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM users WHERE id = ${userId}::uuid FOR UPDATE`;
    if (!rows[0]) throw notFound('user');
    return tx.user.findUniqueOrThrow({
      where: { id: userId },
      select: { id: true, email: true, uiLocale: true, isTestAccount: true, mfaEnabled: true },
    });
  }
}
