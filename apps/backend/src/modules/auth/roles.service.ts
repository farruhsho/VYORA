import { ROLE_KEYS, PermissionKeySchema, type PermissionKey } from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import { AppError, notFound } from '../../common/errors/app-error';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { AuditService } from '../../kernel/audit/audit.service';
import { CacheService } from '../../kernel/cache/cache.service';
import { Clock } from '../../kernel/clock/clock';
import {
  OWNER_ALERTS,
  PortsService,
  type OwnerAlertsPort,
} from '../../kernel/ports/ports';
import { ContextService } from '../../kernel/context/request-context';

const KNOWN: ReadonlySet<string> = new Set(PermissionKeySchema.options);
const OWNER = 'owner';

/** Who holds which staff role. The tables are the truth; the contract only seeds them. */
@Injectable()
export class RolesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly context: ContextService,
    private readonly audit: AuditService,
    private readonly cache: CacheService,
    private readonly clock: Clock,
    private readonly ports: PortsService,
  ) {}

  /** Uncached: a permission that was taken away must stop working at once. */
  async permissionsOf(
    userId: string,
    db: Tx = this.prisma,
  ): Promise<{ roles: string[]; permissions: PermissionKey[] }> {
    const now = this.clock.now();
    const assignments = await db.userRoleAssignment.findMany({
      where: { userId, revokedAt: null, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
      select: {
        role: {
          select: {
            key: true,
            isStaff: true,
            permissions: { select: { permission: { select: { key: true } } } },
          },
        },
      },
    });
    const staff = assignments.filter(({ role }) => role.isStaff);
    const permissions = new Set(
      staff.flatMap(({ role }) => role.permissions.map(({ permission }) => permission.key)),
    );
    return {
      roles: [...new Set(staff.map(({ role }) => role.key))].sort(),
      // A key that this version does not know cannot open anything.
      permissions: [...permissions].filter((key): key is PermissionKey => KNOWN.has(key)).sort(),
    };
  }

  /** The caller routes `owner` through approvals (BR-853). Here: only an owner may act on an owner (BR-860). */
  async assign(
    tx: Tx,
    userId: string,
    roleKey: string,
    opts: { approvalId?: string; expiresAt?: Date | null; reason?: string } = {},
  ): Promise<void> {
    const role = await this.lockRole(tx, roleKey);
    await this.requireMayActOn(tx, userId, roleKey);
    const actor = this.context.get().actor;
    const now = this.clock.now();
    const active = await tx.userRoleAssignment.findFirst({
      where: { userId, roleId: role.id, revokedAt: null },
    });
    if (active) {
      if (active.expiresAt === null || active.expiresAt > now) return;
      await tx.userRoleAssignment.update({ where: { id: active.id }, data: { revokedAt: now } });
    }
    await tx.userRoleAssignment.create({
      data: {
        userId,
        roleId: role.id,
        grantedAt: now,
        grantedById: actor.kind === 'user' ? actor.userId : null,
        approvalId: opts.approvalId ?? null,
        expiresAt: opts.expiresAt ?? null,
        reason: opts.reason ?? null,
      },
    });
    await this.changed(tx, userId, 'roles.assign', roleKey, opts.approvalId);
  }

  async revoke(tx: Tx, userId: string, roleKey: string): Promise<void> {
    const role = await this.lockRole(tx, roleKey);
    await this.requireMayActOn(tx, userId, roleKey);
    if (roleKey === OWNER) await this.requireAnotherOwner(tx, userId);
    const actor = this.context.get().actor;
    const { count } = await tx.userRoleAssignment.updateMany({
      where: { userId, roleId: role.id, revokedAt: null },
      data: { revokedAt: this.clock.now(), revokedById: actor.kind === 'user' ? actor.userId : null },
    });
    if (count > 0) await this.changed(tx, userId, 'roles.revoke', roleKey);
  }

  /**
   * Throws LAST_OWNER when the platform would have no active owner without this account. The role has no end date, and a
   * trigger checks the same at commit.
   */
  async requireAnotherOwner(tx: Tx, userId: string): Promise<void> {
    await this.lockRole(tx, OWNER);
    if (!(await this.isOwner(tx, userId))) return;
    const others = await tx.userRoleAssignment.count({
      where: {
        userId: { not: userId },
        revokedAt: null,
        expiresAt: null,
        role: { key: OWNER },
        user: { status: 'ACTIVE' },
      },
    });
    if (others === 0) throw new AppError('LAST_OWNER');
  }

  isOwner(db: Tx, userId: string): Promise<boolean> {
    return db.userRoleAssignment
      .count({
        where: {
          userId,
          revokedAt: null,
          OR: [{ expiresAt: null }, { expiresAt: { gt: this.clock.now() } }],
          role: { key: OWNER },
        },
      })
      .then((count) => count > 0);
  }

  /** BR-860: staff without the owner role can neither change an owner's account nor make an owner. */
  async requireMayActOn(tx: Tx, userId: string, roleKey?: string): Promise<void> {
    const { actor } = this.context.get();
    if (
      actor.kind === 'system' ||
      (actor.kind === 'user' && actor.isStaffSession && actor.roles.includes(OWNER))
    )
      return;
    if (roleKey === OWNER || (await this.isOwner(tx, userId))) throw new AppError('OWNER_PROTECTED');
  }

  private async lockRole(tx: Tx, key: string): Promise<{ id: string }> {
    const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM roles WHERE key = ${key} FOR UPDATE`;
    if (!rows[0]) throw notFound(ROLE_KEYS.includes(key as never) ? 'role (run the seed)' : 'role');
    return rows[0];
  }

  private async changed(tx: Tx, userId: string, action: string, role: string, approvalId?: string): Promise<void> {
    this.audit.record(tx, { action, entityType: 'user', entityId: userId, after: { role }, approvalId });
    this.prisma.afterCommit(tx, () => this.cache.invalidateTag(`user:${userId}`));
    // Every owner hears of a role given or taken (BR-858), through `admin` when it is part of the application.
    await this.ports.find<OwnerAlertsPort>(OWNER_ALERTS)?.security(tx, 'ROLES_CHANGED', role);
  }
}
