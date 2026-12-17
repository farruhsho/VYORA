import {
  APPROVAL_PERMISSIONS,
  PERMISSION_NAMES,
  hasPermission,
  type AdminApproval,
  type AdminApprovalDetail,
  type AdminApprovalSummary,
  type ApprovalAction,
  type ApprovalStatus,
  type PermissionName,
} from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import type { Approval, Prisma } from '@prisma/client';
import { AppError, isAppError, notFound } from '../../common/errors/app-error';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { AuditService } from '../../kernel/audit/audit.service';
import { Clock } from '../../kernel/clock/clock';
import type { UserActor } from '../../kernel/context/actor';
import { ContextService } from '../../kernel/context/request-context';
import { PortsService, USER_DIRECTORY, type UserDirectoryPort } from '../../kernel/ports/ports';
import { contentHash } from '../../kernel/util/canonical-json';
import { decodeDateCursor, keysetWhere, toPage } from '../../kernel/util/pagination';
import { HOUR, addMs, iso, isoOrNull } from '../../kernel/util/time';
import { ApprovalExecutors, ApprovalInboxes, type ApprovalRequest, type InboxKind } from './approvals.types';

/** BR-853 */
const OPEN_MS = 72 * HOUR;
const OWNER = 'owner';

export interface ApprovalListQuery {
  view: 'TO_DECIDE' | 'MINE' | 'ALL';
  status?: ApprovalStatus[] | undefined;
  action?: ApprovalAction[] | undefined;
  sort: 'expiresAt' | '-expiresAt' | 'createdAt' | '-createdAt';
  cursor?: string | undefined;
  limit: number;
}

/**
 * Four-eyes requests (BR-853 to BR-859). The command is stored with its hash, a second person decides, and the executor
 * of the owning module runs it once, in the transaction of the decision.
 */
@Injectable()
export class ApprovalsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly context: ContextService,
    private readonly clock: Clock,
    private readonly audit: AuditService,
    private readonly executors: ApprovalExecutors,
    private readonly inboxes: ApprovalInboxes,
    private readonly ports: PortsService,
  ) {}

  /** Asks for a second person. Throws SELF_TARGET_FORBIDDEN when the command is about the requester's own account. */
  async request(tx: Tx, req: ApprovalRequest): Promise<{ approvalId: string; expiresAt: Date }> {
    const actor = this.context.user();
    if (!this.executors.get(req.action))
      throw new Error(`Nothing can execute the approval action ${req.action}`);
    if (req.targetUserId === actor.userId) throw new AppError('SELF_TARGET_FORBIDDEN');
    const now = this.clock.now();
    const row = await tx.approval.create({
      data: {
        action: req.action,
        payload: req.payload,
        payloadHash: contentHash(req.payload),
        requiredPermission: APPROVAL_PERMISSIONS[req.action],
        targetUserId: req.targetUserId ?? null,
        requestedById: actor.userId,
        requestReason: req.reason.reasonText,
        createdAt: now,
        expiresAt: addMs(now, OPEN_MS),
      },
    });
    this.audit.record(tx, {
      action: 'approvals.request',
      entityType: 'approval',
      entityId: row.id,
      after: { action: row.action, payloadHash: row.payloadHash },
      approvalId: row.id,
      ...req.reason,
    });
    return { approvalId: row.id, expiresAt: row.expiresAt };
  }

  /** The owner has nobody to ask: the command runs at once and is flagged (BR-859). Everybody else waits. */
  async requestOrDecide(
    tx: Tx,
    req: ApprovalRequest,
  ): Promise<{ status: 'PENDING' | 'EXECUTED'; approvalId: string; resultRef: string | null }> {
    const { approvalId } = await this.request(tx, req);
    const actor = this.context.user();
    if (!isOwner(actor)) return { status: 'PENDING', approvalId, resultRef: null };
    const row = await tx.approval.findUniqueOrThrow({ where: { id: approvalId } });
    const { resultRef } = await this.execute(tx, row, actor, null);
    return { status: 'EXECUTED', approvalId, resultRef };
  }

  /**
   * Approves and runs the command, or refuses it. A command that the business rules refuse now (for example because the
   * account was closed meanwhile) becomes FAILED with the error code. After an unexpected error the request stays open.
   */
  async decide(
    approvalId: string,
    decision: 'APPROVE' | 'REJECT',
    note: string | null,
  ): Promise<{ status: ApprovalStatus; resultRef: string | null }> {
    const actor = this.context.user();
    let isRunning = false;
    try {
      const outcome = await this.prisma.inTransaction(async (tx) => {
        const row = await this.lock(tx, approvalId);
        this.requireVisible(actor, row);
        if (this.statusOf(row) !== 'PENDING') throw new AppError('APPROVAL_CLOSED');
        this.requireMayDecide(actor, row);
        if (decision === 'APPROVE') {
          isRunning = true;
          return { status: 'EXECUTED' as const, ...(await this.execute(tx, row, actor, note)) };
        }
        await tx.approval.update({
          where: { id: row.id },
          data: { status: 'REJECTED', ...this.decisionOf(row, actor, note) },
        });
        this.recordDecision(tx, row, actor, 'approvals.reject', note);
        return { status: 'REJECTED' as const, resultRef: null };
      });
      return outcome;
    } catch (error) {
      if (!isRunning || !isAppError(error)) throw error;
      return this.fail(approvalId, actor, note, error.code);
    }
  }

  async cancel(approvalId: string): Promise<void> {
    const actor = this.context.user();
    await this.prisma.inTransaction(async (tx) => {
      const row = await this.lock(tx, approvalId);
      this.requireVisible(actor, row);
      if (row.requestedById !== actor.userId) throw new AppError('FORBIDDEN');
      if (this.statusOf(row) !== 'PENDING') throw new AppError('APPROVAL_CLOSED');
      await tx.approval.update({ where: { id: row.id }, data: { status: 'CANCELLED' } });
      this.audit.record(tx, {
        action: 'approvals.cancel',
        entityType: 'approval',
        entityId: row.id,
        approvalId: row.id,
      });
    });
  }

  // ---- reading ----

  async list(query: ApprovalListQuery) {
    const actor = this.context.user();
    const direction = query.sort.startsWith('-') ? 'desc' : 'asc';
    const column = query.sort.replace('-', '') as 'expiresAt' | 'createdAt';
    const views = {
      TO_DECIDE: this.decidableBy(actor),
      MINE: { requestedById: actor.userId },
      ALL: this.visibleTo(actor),
    } satisfies Record<string, Prisma.ApprovalWhereInput>;
    const rows = await this.prisma.approval.findMany({
      where: {
        AND: [
          views[query.view],
          query.status ? this.hasStatus(query.status) : {},
          query.action ? { action: { in: query.action } } : {},
          keysetWhere(column, decodeDateCursor(query.cursor), direction),
        ],
      },
      orderBy: [{ [column]: direction }, { id: direction }],
      take: query.limit + 1,
    });
    const items = new Map((await this.views(actor, rows)).map((view) => [view.id, view]));
    return toPage(
      rows,
      query.limit,
      (row) => [iso(row[column]), row.id],
      (row) => items.get(row.id)!,
    );
  }

  async details(approvalId: string): Promise<AdminApprovalDetail> {
    const actor = this.context.user();
    const row = await this.prisma.approval.findUnique({ where: { id: approvalId } });
    if (!row) throw notFound('approval');
    this.requireVisible(actor, row);
    const [view] = await this.views(actor, [row]);
    const payload = row.payload as Prisma.JsonObject;
    return {
      ...view!,
      payload,
      changes: (await this.executors.get(row.action)?.changes?.(payload)) ?? [],
      executedAt: isoOrNull(row.executedAt),
      resultRef: row.resultRef,
    };
  }

  async summary(): Promise<AdminApprovalSummary> {
    const actor = this.context.user();
    const elsewhere = this.inboxes.keys().map(async (key) => ({
      kind: key as InboxKind,
      count: await this.inboxes.get(key)!.count(actor),
    }));
    return {
      toDecide: await this.prisma.approval.count({ where: this.decidableBy(actor) }),
      mine: await this.prisma.approval.count({
        where: { AND: [{ requestedById: actor.userId }, this.hasStatus(['PENDING'])] },
      }),
      elsewhere: (await Promise.all(elsewhere)).filter(({ count }) => count > 0),
    };
  }

  // ---- decision ----

  private async execute(
    tx: Tx,
    row: Approval,
    actor: UserActor,
    note: string | null,
  ): Promise<{ resultRef: string }> {
    const executor = this.executors.get(row.action);
    if (!executor) throw new Error(`Nothing can execute the approval action ${row.action}`);
    // The trigger keeps the command unchanged. The hash also finds a change made around the trigger.
    if (contentHash(row.payload) !== row.payloadHash) throw new AppError('APPROVAL_VOID');
    const decision = this.decisionOf(row, actor, note);
    // Decided first: the executor and the database triggers below it can check the approval.
    await tx.approval.update({ where: { id: row.id }, data: { status: 'APPROVED', ...decision } });
    const { resultRef } = await executor.execute(tx, {
      id: row.id,
      action: row.action,
      payload: row.payload as Prisma.JsonObject,
      requestedById: row.requestedById,
      decidedById: actor.userId,
      isOwnerDecision: decision.isOwnerDecision,
    });
    await tx.approval.update({
      where: { id: row.id },
      data: { status: 'EXECUTED', executedAt: this.clock.now(), resultRef },
    });
    this.recordDecision(tx, row, actor, 'approvals.approve', note);
    return { resultRef };
  }

  private async fail(approvalId: string, actor: UserActor, note: string | null, code: string) {
    return this.prisma.inTransaction(async (tx) => {
      const row = await this.lock(tx, approvalId);
      if (this.statusOf(row) !== 'PENDING') throw new AppError('APPROVAL_CLOSED');
      await tx.approval.update({
        where: { id: row.id },
        data: { status: 'FAILED', resultRef: code, ...this.decisionOf(row, actor, note) },
      });
      this.recordDecision(tx, row, actor, 'approvals.fail', note, code);
      return { status: 'FAILED' as const, resultRef: code };
    });
  }

  private decisionOf(row: Approval, actor: UserActor, note: string | null) {
    return {
      decidedById: actor.userId,
      decidedAt: this.clock.now(),
      decisionNote: note,
      isOwnerDecision: row.requestedById === actor.userId,
    };
  }

  private requireMayDecide(actor: UserActor, row: Approval): void {
    switch (this.blockedBy(actor, row)) {
      case 'SELF_TARGET':
        throw new AppError('SELF_TARGET_FORBIDDEN');
      case 'OWN_REQUEST':
        throw new AppError('SELF_APPROVAL_FORBIDDEN');
      case 'MISSING_PERMISSION':
        throw new AppError('FORBIDDEN', { permission: row.requiredPermission });
      default:
    }
  }

  private blockedBy(actor: UserActor, row: Approval): AdminApproval['blockedBy'] {
    if (this.statusOf(row) !== 'PENDING') return 'CLOSED';
    if (row.targetUserId === actor.userId) return 'SELF_TARGET';
    if (row.requestedById === actor.userId && !isOwner(actor)) return 'OWN_REQUEST';
    return heldBy(actor).includes(row.requiredPermission as PermissionName) ? null : 'MISSING_PERMISSION';
  }

  /** Requests of other domains stay invisible, not only locked. */
  private requireVisible(actor: UserActor, row: Approval): void {
    const isMine = row.requestedById === actor.userId;
    if (!isMine && !heldBy(actor).includes(row.requiredPermission as PermissionName)) {
      // TV-24: a colleague of the same team sees the request, but may not decide it.
      throw new AppError('FORBIDDEN', { permission: row.requiredPermission });
    }
  }

  private visibleTo(actor: UserActor): Prisma.ApprovalWhereInput {
    return { OR: [{ requestedById: actor.userId }, { requiredPermission: { in: heldBy(actor) } }] };
  }

  private decidableBy(actor: UserActor): Prisma.ApprovalWhereInput {
    return {
      AND: [
        this.hasStatus(['PENDING']),
        { requiredPermission: { in: heldBy(actor) } },
        { OR: [{ targetUserId: null }, { targetUserId: { not: actor.userId } }] },
        isOwner(actor) ? {} : { requestedById: { not: actor.userId } },
      ],
    };
  }

  /** An open request whose time is over counts as expired, also before anybody has written it down. */
  private statusOf(row: Approval): ApprovalStatus {
    return row.status === 'PENDING' && row.expiresAt <= this.clock.now() ? 'EXPIRED' : row.status;
  }

  private hasStatus(wanted: readonly ApprovalStatus[]): Prisma.ApprovalWhereInput {
    const now = this.clock.now();
    const others = wanted.filter((status) => status !== 'PENDING');
    return {
      OR: [
        { status: { in: others } },
        ...(wanted.includes('PENDING') ? [{ status: 'PENDING' as const, expiresAt: { gt: now } }] : []),
        ...(wanted.includes('EXPIRED') ? [{ status: 'PENDING' as const, expiresAt: { lte: now } }] : []),
      ],
    };
  }

  private async views(actor: UserActor, rows: readonly Approval[]): Promise<AdminApproval[]> {
    const ids = rows
      .flatMap((row) => [row.requestedById, row.decidedById, row.targetUserId])
      .filter((id) => id !== null);
    const people = await this.ports.require<UserDirectoryPort>(USER_DIRECTORY).refs(ids);
    const staff = (id: string) => ({ id, displayName: people.get(id)?.displayName ?? '' });
    return rows.map((row) => ({
      id: row.id,
      action: row.action,
      status: this.statusOf(row),
      requiredPermission: row.requiredPermission as AdminApproval['requiredPermission'],
      summary:
        this.executors.get(row.action)?.summarize?.(row.payload as Prisma.JsonObject) ?? titleOf(row.action),
      targetUser: row.targetUserId
        ? (people.get(row.targetUserId) ?? { ...staff(row.targetUserId), isTestAccount: false })
        : null,
      requestedBy: staff(row.requestedById),
      requestReason: row.requestReason,
      createdAt: iso(row.createdAt),
      expiresAt: iso(row.expiresAt),
      decidedBy: row.decidedById ? staff(row.decidedById) : null,
      decidedAt: isoOrNull(row.decidedAt),
      decisionNote: row.decisionNote,
      isOwnerDecision: row.isOwnerDecision,
      blockedBy: this.blockedBy(actor, row),
    }));
  }

  private async lock(tx: Tx, id: string): Promise<Approval> {
    await tx.$queryRaw`SELECT id FROM approvals WHERE id = ${id}::uuid FOR UPDATE`;
    const row = await tx.approval.findUnique({ where: { id } });
    if (!row) throw notFound('approval');
    return row;
  }

  private recordDecision(
    tx: Tx,
    row: Approval,
    actor: UserActor,
    action: string,
    note: string | null,
    errorCode?: string,
  ): void {
    this.audit.record(tx, {
      action,
      entityType: 'approval',
      entityId: row.id,
      after: { action: row.action, payloadHash: row.payloadHash, ...(errorCode ? { errorCode } : {}) },
      approvalId: row.id,
      // BR-859: shown in the daily summary of the owner.
      flagged: row.requestedById === actor.userId,
      ...(note ? { reasonText: note } : {}),
    });
  }
}

const isOwner = (actor: UserActor): boolean => actor.isStaffSession && actor.roles.includes(OWNER);
const heldBy = (actor: UserActor): PermissionName[] =>
  PERMISSION_NAMES.filter((name) => hasPermission(actor.permissions, [name]));
const titleOf = (action: string): string => {
  const words = action.toLowerCase().replaceAll('_', ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
};
