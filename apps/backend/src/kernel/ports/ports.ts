import type { EventProperties, LegalVersionRef, PermissionName, ServerEventName } from '@platform/contracts';
import { Injectable, Logger } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import type { Request } from 'express';
import type { Tx } from '../../prisma/prisma.service';
import type { Actor, UserActor } from '../context/actor';

/**
 * Ports: the kernel declares what it needs, a higher module provides it under the symbol (ARCHITECTURE 4.10). They are
 * looked up when first used, so the kernel never imports a module.
 */

/** Provided by AuthModule. */
export const ACTOR_RESOLVER = Symbol('ACTOR_RESOLVER');
export interface ActorResolver {
  /** `fresh` bypasses the 30 s session cache. Used for permission and re-authentication routes and the `money` class. */
  resolve(req: Request, opts: { fresh: boolean }): Promise<Actor>;
  /**
   * Ids of the sessions and guest sessions that authentic cookies of a request name, also when they have ended. The CSRF
   * token must belong to one of them. Empty: the cookies prove nothing.
   */
  cookieBindings(req: Request): Promise<string[]>;
}

/** Provided by UsersModule: legal versions that block money, rewards and unlocks (BR-1411). */
export const LEGAL_STATE = Symbol('LEGAL_STATE');
export interface LegalStatePort {
  hasPending(userId: string): Promise<boolean>;
  pendingBlocking(userId: string): Promise<LegalVersionRef[]>;
}

/** Provided by AuthModule: facts for the refusal of a restricted or not enrolled account. */
export const ACCOUNT_STATE = Symbol('ACCOUNT_STATE');
export interface AccountStatePort {
  stateOf(
    userId: string,
  ): Promise<{ mfaEnabled: boolean; suspendedUntil: Date | null; deletionScheduledFor: Date | null } | null>;
}

/** Provided by UsersModule: may events of this person be stored (NFR-PRIV-01). */
export const ANALYTICS_CONSENT = Symbol('ANALYTICS_CONSENT');
export interface AnalyticsConsentPort {
  allows(actor: Actor, countryCode: string | null): Promise<boolean>;
}

/** Provided by StudioCoreModule: membership of production projects. */
export const PROJECT_SCOPE = Symbol('PROJECT_SCOPE');
export interface ProjectScopePort {
  requireMember(actor: UserActor, projectId: string, permission: PermissionName): Promise<void>;
  memberProjectIds(userId: string): Promise<string[]>;
}

/** Provided by `users`. Names of accounts for lists of lower modules. Unknown ids are missing in the answer. */
export const USER_DIRECTORY = Symbol('USER_DIRECTORY');
export interface UserRef {
  id: string;
  displayName: string;
  isTestAccount: boolean;
}
export interface UserDirectoryPort {
  refs(userIds: readonly string[]): Promise<Map<string, UserRef>>;
}

/** What an owner alert names (BR-858). */
export type OwnerAlertKind =
  | 'CREDENTIALS_SET'
  | 'CREDENTIALS_REMOVED'
  | 'SWITCH_ON'
  | 'SWITCH_OFF'
  | 'PROVIDER_CHANGED'
  | 'ROLES_CHANGED'
  | 'SECOND_FACTOR_RESET'
  | 'SPEND_LIMIT_CHANGED'
  | 'AUDIT_CHAIN_BROKEN';

/**
 * Provided by `admin`. Immediate mails to every owner (BR-858), queued in the caller's transaction, so a change that is
 * rolled back sends nothing. `subject` is a key or a name, never a value, a secret or a link.
 */
export const OWNER_ALERTS = Symbol('OWNER_ALERTS');
export interface OwnerAlertsPort {
  security(tx: Tx, kind: OwnerAlertKind, subject: string): Promise<void>;
}

/** Provided by `admin`. The nightly check of the audit chain records its result and alerts the owners (BR-857, BR-858). */
export const AUDIT_CHAIN_CHECK = Symbol('AUDIT_CHAIN_CHECK');
export interface AuditChainCheckPort {
  check(): Promise<unknown>;
}

/** Provided by `analytics`. For modules of layer 1, which cannot import it. Everybody else injects AnalyticsService. */
export const ANALYTICS_TRACKER = Symbol('ANALYTICS_TRACKER');
export interface AnalyticsTrackerPort {
  track<E extends ServerEventName>(
    tx: Tx | null,
    name: E,
    props: EventProperties<E>,
    subject: { userId?: string; guestSessionId?: string; isTest: boolean },
  ): Promise<void>;
}

@Injectable()
export class PortsService {
  private readonly logger = new Logger(PortsService.name);
  private readonly found = new Map<symbol, unknown>();

  constructor(private readonly moduleRef: ModuleRef) {}

  /** The provider of a port, or null when its module is not part of this application. */
  find<T>(port: symbol): T | null {
    if (!this.found.has(port)) {
      let provider: unknown = null;
      try {
        provider = this.moduleRef.get<T>(port, { strict: false });
      } catch {
        this.logger.warn(`No module provides ${String(port)}`);
      }
      this.found.set(port, provider);
    }
    return this.found.get(port) as T | null;
  }

  /** A port the application cannot work without. */
  require<T>(port: symbol): T {
    const provider = this.find<T>(port);
    if (provider === null) throw new Error(`${String(port)} has no provider`);
    return provider;
  }
}
