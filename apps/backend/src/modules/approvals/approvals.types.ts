import type { AdminApprovalSummary, AdminFieldChange, ApprovalAction } from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { Tx } from '../../prisma/prisma.service';
import type { OverrideReason } from '../../kernel/audit/audit.service';
import type { UserActor } from '../../kernel/context/actor';
import { Registry } from '../../kernel/registry/registry';

export interface ApprovalRequest {
  /** Also decides who may approve: APPROVAL_PERMISSIONS of the contract. */
  action: ApprovalAction;
  /** The exact command. It runs unchanged after the approval, so put every decision into it, also prices and hashes. */
  payload: Prisma.InputJsonObject;
  targetUserId?: string;
  reason: OverrideReason;
}
export interface ApprovedCommand {
  id: string;
  action: ApprovalAction;
  payload: Prisma.JsonObject;
  requestedById: string;
  decidedById: string;
  isOwnerDecision: boolean;
}

/** Runs one kind of approved command. Registered in `onModuleInit` by the module that owns the data. */
export interface ApprovalExecutor {
  /** In the transaction of the decision, so a failure leaves nothing behind. `resultRef`: id of what was created. */
  execute(tx: Tx, command: ApprovedCommand): Promise<{ resultRef: string }>;
  /** One English sentence for the list, for example `Grant 8,000 bonus coins`. */
  summarize?(payload: Prisma.JsonObject): string;
  /** Before and after for the detail page. */
  changes?(payload: Prisma.JsonObject): Promise<AdminFieldChange[]>;
}
@Injectable()
export class ApprovalExecutors extends Registry<ApprovalExecutor> {
  constructor() {
    super('ApprovalExecutors');
  }
}

/** Decisions that live on other screens, for the badge (`elsewhere`). The key is the kind. */
export interface ApprovalInbox {
  /** Open decisions that this person may take. 0 without the permission. */
  count(actor: UserActor): Promise<number>;
}
@Injectable()
export class ApprovalInboxes extends Registry<ApprovalInbox> {
  constructor() {
    super('ApprovalInboxes');
  }
}
export type InboxKind = AdminApprovalSummary['elsewhere'][number]['kind'];
