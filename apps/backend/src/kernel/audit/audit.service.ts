import type { AdminReasonCode } from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import type { Actor } from '../context/actor';
import { ContextService } from '../context/request-context';
import { CryptoService } from '../crypto/crypto.service';

/** Reason that a member of staff gives for an override (BR-852): `OVERRIDE_REASON_SHAPE` of the contract. */
export interface OverrideReason {
  reasonCode: AdminReasonCode;
  reasonText: string;
}

export interface AuditEntry {
  /** `<domain>.<verb>`, for example `wallet.coins.grant`. */
  action: string;
  entityType: string;
  entityId: string | null;
  before?: Prisma.InputJsonObject;
  after?: Prisma.InputJsonObject;
  reasonCode?: AdminReasonCode;
  reasonText?: string;
  approvalId?: string;
  flagged?: boolean;
}

/**
 * Evidence of what staff and the system did. The database links the rows in a hash chain under one global lock, so the
 * rows are written as the last statements of the transaction.
 */
@Injectable()
export class AuditService {
  private readonly buffers = new WeakMap<object, Prisma.AuditLogCreateManyInput[]>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly context: ContextService,
    private readonly crypto: CryptoService,
  ) {}

  /** Buffers the entry; `inTransaction` writes it right before commit. Actor, IP and request come from the context. */
  record(tx: Tx, entry: AuditEntry): void {
    const row = this.toRow(entry, 'SUCCESS');
    const buffer = this.buffers.get(tx);
    if (buffer) {
      buffer.push(row);
    } else {
      const rows = [row];
      this.buffers.set(tx, rows);
      this.prisma.beforeCommit(tx, () => this.insert(tx, rows));
    }
    this.context.countAuditEntry();
  }

  /**
   * For the few `audited` routes that people call on their own account. Staff get an audit row. For a viewer the evidence
   * is the row that the action itself writes (security event, acceptance, data request): viewer traffic must not wait
   * for the global lock of the chain.
   */
  recordSelfService(tx: Tx, entry: AuditEntry): void {
    const actor = this.context.get().actor;
    if (actor.kind === 'user' && actor.roles.length > 0) this.record(tx, entry);
    else this.context.countAuditEntry();
  }

  /** A refused sensitive action, in its own transaction. */
  async recordDenied(entry: AuditEntry): Promise<void> {
    const row = this.toRow(entry, 'DENIED');
    await this.prisma.inTransaction((tx) => this.insert(tx, [row]));
    this.context.countAuditEntry();
  }

  private async insert(tx: Tx, rows: Prisma.AuditLogCreateManyInput[]): Promise<void> {
    // One by one: the order of a bulk insert is not guaranteed, and the chain depends on it.
    for (const data of rows) await tx.auditLog.create({ data });
  }

  private toRow(entry: AuditEntry, result: 'SUCCESS' | 'DENIED'): Prisma.AuditLogCreateManyInput {
    const context = this.context.peek();
    const actor: Actor = context?.actor ?? { kind: 'system', name: 'startup' };
    return {
      id: this.crypto.newId(),
      actorUserId: actor.kind === 'user' ? actor.userId : null,
      actorType: actorTypeOf(actor),
      actorRoles:
        actor.kind === 'user' ? [...actor.roles] : actor.kind === 'system' ? [actor.name.slice(0, 64)] : [],
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId,
      ...(entry.before ? { before: entry.before } : {}),
      ...(entry.after ? { after: entry.after } : {}),
      reasonCode: entry.reasonCode ?? null,
      reasonText: entry.reasonText ?? null,
      approvalId: entry.approvalId ?? null,
      requestId: context?.requestId ?? null,
      ipHash: context?.ipHash ?? null,
      userAgent: context?.userAgent ?? null,
      result,
      flagged: entry.flagged ?? false,
    };
  }
}

export function actorTypeOf(actor: Actor): 'USER' | 'GUEST' | 'STAFF' | 'SYSTEM' | 'WEBHOOK' {
  switch (actor.kind) {
    case 'user':
      return actor.isStaffSession ? 'STAFF' : 'USER';
    case 'guest':
    case 'anonymous':
      return 'GUEST';
    case 'system':
      return actor.name.startsWith('webhook') ? 'WEBHOOK' : 'SYSTEM';
  }
}
