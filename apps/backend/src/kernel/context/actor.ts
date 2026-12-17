import {
  permissionScope,
  type PermissionKey,
  type PermissionName,
  type UserStatus,
} from '@platform/contracts';
import { AppError } from '../../common/errors/app-error';

export type Actor = AnonymousActor | GuestActor | UserActor | SystemActor;

export interface AnonymousActor {
  readonly kind: 'anonymous';
}

export interface GuestActor {
  readonly kind: 'guest';
  readonly guestSessionId: string;
  readonly deviceId: string | null;
}

export interface UserActor {
  readonly kind: 'user';
  readonly userId: string;
  readonly sessionId: string;
  readonly deviceId: string | null;
  readonly status: UserStatus;
  readonly isTestAccount: boolean;
  readonly emailVerified: boolean;
  /** Last password, OAuth or MFA confirmation. Used by `reauth` routes. */
  readonly authenticatedAt: Date;
  readonly isStaffSession: boolean;
  readonly mfaVerifiedAt: Date | null;
  readonly roles: readonly string[];
  /** Empty unless `isStaffSession`. Check with `permissionScope` / `hasPermission` from contracts. */
  readonly permissions: readonly PermissionKey[];
}

/** A job, cron run or webhook. `name` is the queue or source, for example `webhook:STRIPE`. */
export interface SystemActor {
  readonly kind: 'system';
  readonly name: string;
}

export const ANONYMOUS: AnonymousActor = { kind: 'anonymous' };

/**
 * Ownership of `ownable` permissions: holders of `:any` pass, others only for their own resource. The service calls it,
 * because only the service knows the resource.
 */
export function requireScope(actor: UserActor, name: PermissionName, isOwner: boolean): void {
  const scope = permissionScope(actor.permissions, name);
  if (scope === 'any' || (scope === 'own' && isOwner)) return;
  throw new AppError('FORBIDDEN', { permission: name });
}

/** Key of the person or device behind a request, for rate limits and logs. Null for anonymous callers. */
export function actorKey(actor: Actor): string | null {
  switch (actor.kind) {
    case 'user':
      return `user:${actor.userId}`;
    case 'guest':
      return `guest:${actor.guestSessionId}`;
    case 'system':
      return `system:${actor.name}`;
    case 'anonymous':
      return null;
  }
}
