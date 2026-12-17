import type {
  ClientPlatform,
  LegalVersionRef,
  Me,
  SessionRevokeReason,
  UserStatus,
} from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import type { Tx } from '../../prisma/prisma.service';
import { Registry } from '../../kernel/registry/registry';

export interface AccountView {
  id: string;
  email: string | null;
  emailVerified: boolean;
  status: UserStatus;
  countryCode: string | null;
  uiLocale: string;
  isTestAccount: boolean;
  createdAt: Date;
}

export interface SessionView {
  id: string;
  deviceId: string | null;
  platform: ClientPlatform;
  deviceName: string | null;
  countryCode: string | null;
  isStaffSession: boolean;
  createdAt: Date;
  lastSeenAt: Date;
}
export type RevokeReason = SessionRevokeReason;

export interface DeviceInfo {
  platform: ClientPlatform;
  appVersion: string | null;
}
export interface DeviceView {
  id: string;
  riskScore: number;
  rewardsBlockedUntil: Date | null;
  ageGateBlockedUntil: Date | null;
}

/** What other modules need to know about an account that is being created. */
export interface NewAccount {
  userId: string;
  email: string | null;
  displayName: string | null;
  uiLocale: string;
  countryCode: string | null;
  isAdult: boolean;
  acceptedDocuments: readonly LegalVersionRef[];
  marketingEmailOptIn: boolean;
}

/**
 * Rows that other modules create with an account, in the same transaction: profile and acceptances (users), wallet
 * (wallet). Auth cannot call them, because they are in higher layers.
 */
@Injectable()
export class AccountCreationSteps extends Registry<(tx: Tx, account: NewAccount) => Promise<void>> {
  constructor() {
    super('AccountCreationSteps');
  }
}

/** Data of a guest that can move into an account (BR-750 to BR-756). `users` runs the merge. */
export interface GuestMergeContributor {
  /** `episodesInProgress`, `historyItems`, `favorites` and `likes` appear in the question to the person. */
  readonly key: string;
  preview(guestSessionId: string): Promise<number>;
  merge(tx: Tx, guestSessionId: string, userId: string): Promise<void>;
}
@Injectable()
export class GuestMergeContributors extends Registry<GuestMergeContributor> {
  constructor() {
    super('GuestMergeContributors');
  }
}

/** Port, provided by `users`. */
export const REGISTRATION_POLICY = Symbol('REGISTRATION_POLICY');
export interface RegistrationPolicyPort {
  /** Current legal versions a new account must accept. Empty: none is published, so registration cannot open. */
  requiredDocuments(): Promise<LegalVersionRef[]>;
}

/** Port, provided by `access`: signed-in devices of the person's plan (BR-1420). */
export const DEVICE_LIMIT_POLICY = Symbol('DEVICE_LIMIT_POLICY');
export interface DeviceLimitPort {
  maxDevices(userId: string): Promise<number>;
}
/** The free plan of BR-601, used until `access` provides the port. */
export const DEFAULT_MAX_DEVICES = 5;

/** Port, provided by `access`: premium state on the account page. */
export const PREMIUM_STATE = Symbol('PREMIUM_STATE');
export interface PremiumStatePort {
  stateOf(userId: string): Promise<Me['premium']>;
}
