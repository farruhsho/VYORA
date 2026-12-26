import {
  PERMISSIONS,
  PermissionKeySchema,
  type AdminRoleMatrix,
  type AdminSetUserRolesRequest,
  type AdminStaffMember,
  type Page,
  type PermissionKey,
  type RouteQuery,
  type routes,
} from '@platform/contracts';
import { Injectable, type OnModuleInit } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { AppError, notFound } from '../../../common/errors/app-error';
import { AuditService } from '../../../kernel/audit/audit.service';
import { Clock } from '../../../kernel/clock/clock';
import { ContextService } from '../../../kernel/context/request-context';
import { PortsService, USER_DIRECTORY, type UserDirectoryPort } from '../../../kernel/ports/ports';
import { decodeCursor, toPage } from '../../../kernel/util/pagination';
import { iso, isoOrNull } from '../../../kernel/util/time';
import { PrismaService, type Tx } from '../../../prisma/prisma.service';
import { ApprovalsService } from '../../approvals/approvals.service';
import { ApprovalExecutors, type ApprovedCommand } from '../../approvals/approvals.types';
import { RolesService } from '../../auth/roles.service';

type ListQuery = RouteQuery<typeof routes.admin.listStaff>;
type Outcome =
  | { outcome: 'EXECUTED'; result: AdminStaffMember }
  | { outcome: 'PENDING_APPROVAL'; approvalId: string; expiresAt: string };

const OWNER = 'owner';
const KNOWN: ReadonlySet<string> = new Set(PermissionKeySchema.options);
const AUDIT_ACTION = 'admin.staff.roles.set';

/** The exact command of ROLE_GRANT_OWNER: the whole new set, so it runs unchanged after the approval. */
interface RolesPayload {
  userId: string;
  roles: { key: string; expiresAt: string | null }[];
  reasonText: string;
}

/** Active now: not taken back and not run out. */
const activeAssignment = (now: Date): Prisma.UserRoleAssignmentWhereInput => ({
  revokedAt: null,
  OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
});

/**
 * A04: who holds a staff role, the read-only matrix of roles and permissions, and the change of a person's roles. The
 * role `owner` is granted only through the four-eyes request ROLE_GRANT_OWNER (BR-853); only an owner may change an
 * owner (BR-860); the platform keeps an active owner (LAST_OWNER).
 */
@Injectable()
export class StaffService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly context: ContextService,
    private readonly clock: Clock,
    private readonly audit: AuditService,
    private readonly roles: RolesService,
    private readonly approvals: ApprovalsService,
    private readonly executors: ApprovalExecutors,
    private readonly ports: PortsService,
  ) {}

  onModuleInit(): void {
    this.executors.register('ROLE_GRANT_OWNER', {
      execute: async (tx, command) => this.executeOwnerGrant(tx, command),
      summarize: (payload) =>
        `Set the roles of ${String(payload.userId)} to ${((payload.roles ?? []) as { key: string }[])
          .map(({ key }) => key)
          .join(', ')}`,
      changes: async (payload) => {
        const userId = String(payload.userId);
        const before = await this.currentKeys(this.prisma, userId);
        return [
          {
            path: 'roles',
            before,
            after: ((payload.roles ?? []) as { key: string }[]).map(({ key }) => key).sort(),
          },
        ];
      },
    });
  }

  // ---- reads -----------------------------------------------------------------------------------

  async list(query: ListQuery): Promise<Page<AdminStaffMember>> {
    const now = this.clock.now();
    const cursor = decodeCursor(query.cursor);
    const where: Prisma.UserWhereInput = {
      roleAssignments: {
        some: {
          ...activeAssignment(now),
          role: { isStaff: true, ...(query.roleKey ? { key: query.roleKey } : {}) },
        },
      },
      ...(query.mfaEnabled !== undefined ? { mfaEnabled: query.mfaEnabled } : {}),
      ...(query.q
        ? {
            OR: [
              { email: { contains: query.q, mode: 'insensitive' } },
              { profile: { displayName: { contains: query.q, mode: 'insensitive' } } },
            ],
          }
        : {}),
      ...(cursor ? { id: { gt: cursor[1] } } : {}),
    };
    const rows = await this.prisma.user.findMany({
      where,
      select: { id: true },
      // uuid v7: the order in which the accounts were created.
      orderBy: { id: 'asc' },
      take: query.limit + 1,
    });
    const views = await this.members(rows.slice(0, query.limit).map(({ id }) => id));
    return toPage(
      rows,
      query.limit,
      (row) => [null, row.id],
      (row) => views.get(row.id)!,
    );
  }

  /** Every role with its permissions and members, and the catalogue of permissions. Read-only (U-07). */
  async matrix(): Promise<AdminRoleMatrix> {
    const now = this.clock.now();
    const [roles, permissions, members] = await Promise.all([
      this.prisma.role.findMany({
        where: { isStaff: true },
        select: {
          id: true,
          key: true,
          name: true,
          description: true,
          isSystem: true,
          updatedAt: true,
          permissions: { select: { permission: { select: { key: true } } } },
        },
        orderBy: [{ isSystem: 'desc' }, { key: 'asc' }],
      }),
      this.prisma.permission.findMany({ orderBy: [{ domain: 'asc' }, { key: 'asc' }] }),
      // People, not assignments: a person counts once per role, also with an old revoked row beside the active one.
      this.prisma.$queryRaw<{ role_id: string; members: number }[]>`
        SELECT a.role_id, COUNT(DISTINCT a.user_id)::int AS members
        FROM user_role_assignments a
        WHERE a.revoked_at IS NULL AND (a.expires_at IS NULL OR a.expires_at > ${now})
        GROUP BY a.role_id`,
    ]);
    const counts = new Map(members.map((row) => [row.role_id, row.members]));
    // A permission that this version does not know cannot open anything, so the matrix leaves it out.
    const known = (key: string): key is PermissionKey => KNOWN.has(key);
    return {
      roles: roles.map((role) => ({
        id: role.id,
        key: role.key,
        name: role.name,
        description: role.description,
        isSystem: role.isSystem,
        permissions: role.permissions
          .map(({ permission }) => permission.key)
          .filter(known)
          .sort(),
        memberCount: counts.get(role.id) ?? 0,
        updatedAt: iso(role.updatedAt),
      })),
      permissions: permissions
        .filter((row) => known(row.key))
        .map((row) => {
          // `content.edit:any` is the wider form of `content.edit`: same description and rules.
          const spec = PERMISSIONS[row.key.replace(/:any$/, '') as keyof typeof PERMISSIONS] as {
            description: string;
            fourEyes?: true;
            ownerOnly?: true;
          };
          return {
            key: row.key as PermissionKey,
            domain: row.domain,
            description: row.description ?? spec.description,
            isSensitive: row.isSensitive,
            needsSecondApprover: spec.fourEyes === true,
            ownerOnly: spec.ownerOnly === true,
          };
        }),
    };
  }

  // ---- the change of roles ---------------------------------------------------------------------

  /** Replaces the whole set. With `owner` among the new roles the command waits for a second person (BR-853). */
  async setRoles(userId: string, request: AdminSetUserRolesRequest): Promise<Outcome> {
    const actor = this.context.user();
    if (userId === actor.userId) throw new AppError('SELF_TARGET_FORBIDDEN');
    const now = this.clock.now();
    const desired = this.normalize(request, now);
    const reasonText = request.reasonText.trim();
    const payload: RolesPayload = { userId, roles: desired, reasonText };

    const pending = await this.prisma.inTransaction(async (tx) => {
      const user = await this.lockUser(tx, userId);
      // Only an owner touches an owner, or makes one (BR-860). Checked before anything is written.
      await this.roles.requireMayActOn(tx, userId, desired.some(({ key }) => key === OWNER) ? OWNER : undefined);
      await this.requireRolesExist(tx, desired.map(({ key }) => key));
      const current = await this.currentKeys(tx, userId);
      const addsOwner = desired.some(({ key }) => key === OWNER) && !current.includes(OWNER);
      if (desired.length > 0 && user.status !== 'ACTIVE' && desired.some(({ key }) => !current.includes(key)))
        throw new AppError('INVALID_STATE', { currentState: user.status });
      if (addsOwner) {
        const { status, approvalId } = await this.approvals.requestOrDecide(tx, {
          action: 'ROLE_GRANT_OWNER',
          payload: { ...payload },
          targetUserId: userId,
          reason: { reasonCode: 'OTHER', reasonText },
        });
        if (status === 'PENDING') {
          const row = await tx.approval.findUniqueOrThrow({ where: { id: approvalId }, select: { expiresAt: true } });
          return { approvalId, expiresAt: iso(row.expiresAt) };
        }
        return null;
      }
      await this.apply(tx, payload);
      return null;
    });
    if (pending) return { outcome: 'PENDING_APPROVAL', ...pending };
    const views = await this.members([userId]);
    return { outcome: 'EXECUTED', result: views.get(userId)! };
  }

  private async executeOwnerGrant(tx: Tx, command: ApprovedCommand): Promise<{ resultRef: string }> {
    const payload = command.payload as unknown as RolesPayload;
    await this.lockUser(tx, payload.userId);
    await this.apply(tx, payload, command.id);
    return { resultRef: payload.userId };
  }

  /** In one transaction: takes away, changes the end date of, and gives roles, then writes one audit record. */
  private async apply(tx: Tx, payload: RolesPayload, approvalId?: string): Promise<void> {
    const now = this.clock.now();
    const active = await tx.userRoleAssignment.findMany({
      where: { userId: payload.userId, ...activeAssignment(now), role: { isStaff: true } },
      select: { expiresAt: true, role: { select: { key: true } } },
    });
    const before = new Map(active.map((row) => [row.role.key, isoOrNull(row.expiresAt)]));
    const after = new Map(payload.roles.map((role) => [role.key, role.expiresAt]));
    const reason = payload.reasonText;
    // Taking away first: LAST_OWNER sees the state that the person will be left with.
    for (const key of [...before.keys()].sort()) {
      if (!after.has(key)) await this.roles.revoke(tx, payload.userId, key);
    }
    for (const [key, expiresAt] of [...after.entries()].sort(([a], [b]) => a.localeCompare(b))) {
      if (before.has(key) && before.get(key) === expiresAt) continue;
      // A new end date: the old grant ends and a new one starts, so the history keeps both.
      if (before.has(key)) await this.roles.revoke(tx, payload.userId, key);
      await this.roles.assign(tx, payload.userId, key, {
        expiresAt: expiresAt ? new Date(expiresAt) : null,
        reason,
        ...(key === OWNER && approvalId ? { approvalId } : {}),
      });
    }
    this.audit.record(tx, {
      action: AUDIT_ACTION,
      entityType: 'user',
      entityId: payload.userId,
      before: { roles: [...before.entries()].map(([key, expiresAt]) => ({ key, expiresAt })) },
      after: { roles: payload.roles.map(({ key, expiresAt }) => ({ key, expiresAt })) },
      reasonText: reason,
      ...(approvalId ? { approvalId } : {}),
    });
  }

  /** One entry per role, the owner without an end date, no end date in the past. */
  private normalize(request: AdminSetUserRolesRequest, now: Date): RolesPayload['roles'] {
    const seen = new Set<string>();
    const roles: RolesPayload['roles'] = [];
    for (const role of request.roles) {
      if (seen.has(role.key)) throw new AppError('INVALID_STATE', { currentState: `DUPLICATE_ROLE:${role.key}` });
      seen.add(role.key);
      const expiresAt = role.expiresAt ? new Date(role.expiresAt) : null;
      if (expiresAt && role.key === OWNER) throw new AppError('INVALID_STATE', { currentState: 'OWNER_HAS_NO_END' });
      if (expiresAt && expiresAt <= now) throw new AppError('INVALID_STATE', { currentState: 'END_IN_THE_PAST' });
      roles.push({ key: role.key, expiresAt: expiresAt ? iso(expiresAt) : null });
    }
    return roles.sort((a, b) => a.key.localeCompare(b.key));
  }

  private async requireRolesExist(tx: Tx, keys: readonly string[]): Promise<void> {
    if (keys.length === 0) return;
    const found = await tx.role.findMany({ where: { key: { in: [...keys] }, isStaff: true }, select: { key: true } });
    if (found.length !== new Set(keys).size) throw notFound('role');
  }

  private async lockUser(tx: Tx, userId: string): Promise<{ status: string }> {
    const rows = await tx.$queryRaw<{ status: string }[]>`
      SELECT status::text AS status FROM users WHERE id = ${userId}::uuid FOR UPDATE`;
    if (!rows[0]) throw notFound('user');
    return rows[0];
  }

  private async currentKeys(db: Tx, userId: string): Promise<string[]> {
    const rows = await db.userRoleAssignment.findMany({
      where: { userId, ...activeAssignment(this.clock.now()), role: { isStaff: true } },
      select: { role: { select: { key: true } } },
    });
    return [...new Set(rows.map(({ role }) => role.key))].sort();
  }

  /** The rows of the list, in one query per table. */
  private async members(userIds: readonly string[]): Promise<Map<string, AdminStaffMember>> {
    if (userIds.length === 0) return new Map();
    const now = this.clock.now();
    const ids = [...userIds];
    const [users, assignments, sessions] = await Promise.all([
      this.prisma.user.findMany({
        where: { id: { in: ids } },
        select: {
          id: true,
          email: true,
          status: true,
          mfaEnabled: true,
          lastLoginAt: true,
          profile: { select: { displayName: true } },
        },
      }),
      this.prisma.userRoleAssignment.findMany({
        where: { userId: { in: ids }, ...activeAssignment(now), role: { isStaff: true } },
        select: {
          userId: true,
          grantedAt: true,
          grantedById: true,
          expiresAt: true,
          role: { select: { key: true, name: true } },
        },
        orderBy: [{ grantedAt: 'asc' }, { id: 'asc' }],
      }),
      this.prisma.session.groupBy({
        by: ['userId'],
        where: {
          userId: { in: ids },
          revokedAt: null,
          absoluteExpiresAt: { gt: now },
          OR: [{ idleExpiresAt: null }, { idleExpiresAt: { gt: now } }],
        },
        _count: { _all: true },
      }),
    ]);
    const grantors = await this.ports
      .require<UserDirectoryPort>(USER_DIRECTORY)
      .refs([...new Set(assignments.flatMap(({ grantedById }) => (grantedById ? [grantedById] : [])))]);
    const open = new Map(sessions.map((row) => [row.userId, row._count._all]));
    return new Map(
      users.map((user) => {
        const own = assignments.filter((row) => row.userId === user.id);
        const view: AdminStaffMember = {
          id: user.id,
          displayName: user.profile?.displayName ?? `#${user.id.slice(-8)}`,
          email: user.email,
          status: user.status,
          roles: own.map((row) => {
            const grantor = row.grantedById ? grantors.get(row.grantedById) : undefined;
            return {
              key: row.role.key,
              name: row.role.name,
              grantedAt: iso(row.grantedAt),
              grantedBy: row.grantedById
                ? { id: row.grantedById, displayName: grantor?.displayName ?? `#${row.grantedById.slice(-8)}` }
                : null,
              expiresAt: isoOrNull(row.expiresAt),
            };
          }),
          mfaEnabled: user.mfaEnabled,
          lastLoginAt: isoOrNull(user.lastLoginAt),
          activeSessions: open.get(user.id) ?? 0,
        };
        return [user.id, view];
      }),
    );
  }
}
