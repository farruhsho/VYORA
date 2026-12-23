import type { AiBudget, routes } from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import { AppError } from '../../common/errors/app-error';
import { AuditService } from '../../kernel/audit/audit.service';
import { Clock } from '../../kernel/clock/clock';
import type { UserActor } from '../../kernel/context/actor';
import type { RouteInput } from '../../kernel/http/route.decorator';
import { OWNER_ALERTS, PortsService, type OwnerAlertsPort } from '../../kernel/ports/ports';
import { StaffOperationsService } from '../../kernel/staff-operations/staff-operations.service';
import { PrismaService } from '../../prisma/prisma.service';
import { AiBudgetsService, isPlatformScope } from './ai-budgets.service';
import { budgetOf } from './ai-queries.service';
import { micros } from './ai.views';

type SetBudget = RouteInput<typeof routes.ai.setBudget>['body'];

/**
 * The owner's spending limits for paid models, per day and per month (BR-1201, D-045). Both are 0 until he sets them, and
 * 0 means that nothing paid can start. A limit applies to the current period and to all later ones. Only the owner has
 * the permission; every change is in the audit log and every owner gets a mail.
 */
@Injectable()
export class AiSpendLimitsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly audit: AuditService,
    private readonly budgets: AiBudgetsService,
    private readonly operations: StaffOperationsService,
    private readonly ports: PortsService,
  ) {}

  async set(actor: UserActor, body: SetBudget): Promise<AiBudget> {
    const { scope } = body;
    if (!isPlatformScope(scope)) {
      // The other scopes exist in the contract, but nothing reads their limits yet: a limit that stops nothing is a lie.
      throw new AppError('VALIDATION_FAILED', [
        {
          path: 'scope',
          code: 'custom',
          message: 'Only the platform limits per day and per month can be set',
        },
      ]);
    }
    return this.prisma.inTransaction((tx) =>
      this.operations.once(tx, async () => {
        await this.budgets.lockScope(tx, scope);
        const ref = this.budgets.platformScopes().find((row) => row.scope === scope)!;
        // A period without a row starts with version 0 and the limit of the period before.
        await this.budgets.ensure(tx, [ref]);
        await tx.$queryRaw`SELECT id FROM ai_budgets WHERE scope_key = ${ref.scopeKey} FOR UPDATE`;
        const before = await tx.aiBudget.findUniqueOrThrow({ where: { scopeKey: ref.scopeKey } });
        if (before.version !== body.version) {
          throw new AppError('VERSION_CONFLICT', { currentVersion: before.version });
        }
        const after = await tx.aiBudget.update({
          where: { id: before.id },
          data: {
            limitMicrosUsd: BigInt(body.limitMicrosUsd),
            ...(body.maxJobs !== undefined ? { maxJobs: body.maxJobs } : {}),
            version: { increment: 1 },
            updatedById: actor.userId,
            updatedAt: this.clock.now(),
          },
        });
        this.audit.record(tx, {
          action: 'ai.budget.set',
          entityType: 'ai_budget',
          entityId: after.id,
          before: { scope, limitMicrosUsd: micros(before.limitMicrosUsd), maxJobs: before.maxJobs },
          after: { scope, limitMicrosUsd: micros(after.limitMicrosUsd), maxJobs: after.maxJobs },
          reasonCode: body.reasonCode,
          reasonText: body.reasonText,
        });
        await this.ports.find<OwnerAlertsPort>(OWNER_ALERTS)?.security(tx, 'SPEND_LIMIT_CHANGED', scope);
        return budgetOf(after);
      }),
    );
  }
}
