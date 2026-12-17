import {
  hasPermission,
  permissionScope,
  permissionSpec,
  type LegalVersionRef,
  type PermissionName,
  type RouteDef,
} from '@platform/contracts';
import { Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AppError } from '../../../common/errors/app-error';
import { AuditService } from '../../audit/audit.service';
import { Clock } from '../../clock/clock';
import type { UserActor } from '../../context/actor';
import { ContextService } from '../../context/request-context';
import {
  ACCOUNT_STATE,
  LEGAL_STATE,
  PortsService,
  type AccountStatePort,
  type LegalStatePort,
} from '../../ports/ports';
import { SecurityEventsService } from '../../security-events/security-events.service';
import { SettingsService } from '../../settings/settings.service';
import { MINUTE } from '../../util/time';
import { requiredPermissions } from '../route.decorator';
import { routeOf } from './actor.guard';

/** Age of the MFA confirmation that sensitive permissions need (ARCHITECTURE section 4.2). */
const SENSITIVE_MFA_MAX_AGE_MS = 15 * MINUTE;

/** Guard 4: may this caller use this route. Ownership is checked later by the service (`requireScope`). */
@Injectable()
export class AccessPolicyGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly context: ContextService,
    private readonly settings: SettingsService,
    private readonly ports: PortsService,
    private readonly security: SecurityEventsService,
    private readonly audit: AuditService,
    private readonly clock: Clock,
  ) {}

  async canActivate(execution: ExecutionContext): Promise<boolean> {
    const route = routeOf(this.reflector, execution);
    if (!route || route.auth === 'public') return true;

    const { actor } = this.context.get();
    if (actor.kind !== 'user') {
      if (route.auth === 'guest' && actor.kind === 'guest') return true;
      throw new AppError('UNAUTHORIZED');
    }
    if (!route.allowRestricted) await this.requireActiveAccount(actor);
    if (typeof route.auth === 'object')
      await this.requirePermission(route, actor, requiredPermissions(route));
    if (route.reauth) await this.requireFreshSignIn(route.reauth, actor);
    if (route.legalGate) await this.requireAcceptedTerms(actor);
    return true;
  }

  private async requireActiveAccount(actor: UserActor): Promise<void> {
    if (actor.status === 'ACTIVE') return;
    const state = await this.ports.require<AccountStatePort>(ACCOUNT_STATE).stateOf(actor.userId);
    if (actor.status === 'PENDING_DELETION' && state?.deletionScheduledFor) {
      throw new AppError('ACCOUNT_PENDING_DELETION', {
        deletionScheduledFor: state.deletionScheduledFor.toISOString(),
      });
    }
    if (actor.status === 'SUSPENDED') {
      throw new AppError('ACCOUNT_SUSPENDED', { until: state?.suspendedUntil?.toISOString() ?? null });
    }
    throw new AppError('UNAUTHORIZED');
  }

  private async requirePermission(
    route: RouteDef,
    actor: UserActor,
    required: readonly PermissionName[],
  ): Promise<void> {
    if (actor.roles.length > 0 && !actor.isStaffSession) {
      const state = await this.ports.require<AccountStatePort>(ACCOUNT_STATE).stateOf(actor.userId);
      throw new AppError(state?.mfaEnabled ? 'STAFF_SESSION_EXPIRED' : 'MFA_ENROLLMENT_REQUIRED');
    }
    if (!actor.isStaffSession || !hasPermission(actor.permissions, required)) {
      this.security.record({
        type: 'PERMISSION_DENIED',
        severity: 'WARNING',
        signals: { routeId: route.id, permissions: [...required].slice(0, 10) },
      });
      // Only staff can reach this line with a staff session, so a viewer cannot fill the audit log.
      if (route.audited && actor.isStaffSession) {
        await this.audit.recordDenied({ action: route.id, entityType: 'route', entityId: route.id });
      }
      throw new AppError('FORBIDDEN', required.length === 1 ? { permission: required[0] } : undefined);
    }
    const held = required.filter((name) => permissionScope(actor.permissions, name) !== null);
    if (held.every((name) => permissionSpec(name).sensitive)) {
      const confirmedAt = actor.mfaVerifiedAt?.getTime() ?? 0;
      if (this.clock.now().getTime() - confirmedAt > SENSITIVE_MFA_MAX_AGE_MS) {
        throw new AppError('REAUTH_REQUIRED', { maxAgeSeconds: SENSITIVE_MFA_MAX_AGE_MS / 1000 });
      }
    }
  }

  private async requireFreshSignIn(kind: true | 'report', actor: UserActor): Promise<void> {
    const minutes = await this.settings.get(
      kind === 'report' ? 'auth.reauth_report_max_age_min' : 'auth.reauth_max_age_min',
    );
    if (this.clock.now().getTime() - actor.authenticatedAt.getTime() <= minutes * MINUTE) return;
    throw new AppError('REAUTH_REQUIRED', { maxAgeSeconds: minutes * 60 });
  }

  private async requireAcceptedTerms(actor: UserActor): Promise<void> {
    const legal = this.ports.require<LegalStatePort>(LEGAL_STATE);
    if (!(await legal.hasPending(actor.userId))) return;
    const documents: LegalVersionRef[] = await legal.pendingBlocking(actor.userId);
    throw new AppError('LEGAL_ACCEPTANCE_REQUIRED', { documents });
  }
}
