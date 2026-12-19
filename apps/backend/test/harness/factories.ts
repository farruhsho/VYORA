import type { RoleKey } from '@platform/contracts';
import type { Prisma, User } from '@prisma/client';
import { randomInt, randomUUID } from 'node:crypto';
import { ageBandOf, ageInYears } from '../../src/modules/auth/age';
import {
  AccountCreationSteps,
  REGISTRATION_POLICY,
  type RegistrationPolicyPort,
} from '../../src/modules/auth/auth.types';
import { DevicesService } from '../../src/modules/auth/devices.service';
import { RolesService } from '../../src/modules/auth/roles.service';
import { SessionsService } from '../../src/modules/auth/sessions.service';
import { CryptoService } from '../../src/kernel/crypto/crypto.service';
import { contentHash } from '../../src/kernel/util/canonical-json';
import { HOUR, addMs } from '../../src/kernel/util/time';
import type { Tx } from '../../src/prisma/prisma.service';
import type { ClientOptions, TestClient } from './client';
import type { TestApp } from './test-app';

export interface UserOptions {
  email?: string;
  displayName?: string;
  ageYears?: number;
  countryCode?: string | null;
  emailVerified?: boolean;
  data?: Partial<Prisma.UserUncheckedCreateInput>;
}
export interface SignedIn {
  user: User;
  client: TestClient;
  sessionId: string;
  /**
   * The registered device of an app client (ANDROID, IOS), made from its install id like the sign-in of the apps does,
   * and linked to the account. Null for WEB, whose browsers send no install id.
   */
  deviceId: string | null;
}

/** Clients that always send their install id (BR-540): their sessions are bound to a device. */
const APP_PLATFORMS: readonly string[] = ['ANDROID', 'IOS'];

/** Accounts as the registration leaves them, without the cost of hashing a password. */
export class Factories {
  constructor(private readonly app: TestApp) {}

  user(options: UserOptions = {}): Promise<User> {
    return this.app.asSystem(() => this.create(options));
  }

  /** A person with a fresh session. Uses bearer tokens like an app. */
  async signedIn(options: UserOptions & ClientOptions = {}): Promise<SignedIn> {
    return this.signIn(await this.user(options), options);
  }

  async signIn(user: User, options: ClientOptions = {}, mfaVerified = false): Promise<SignedIn> {
    const client = this.app.client(options);
    const sessionId = randomUUID();
    const deviceId = APP_PLATFORMS.includes(client.platform) ? await this.device(client) : null;
    const tokens = await this.app.asSystem(() =>
      this.app.prisma.inTransaction(async (tx) => {
        if (deviceId !== null) await this.app.get(DevicesService).link(tx, deviceId, user.id);
        return this.app.get(SessionsService).open(tx, { sessionId, userId: user.id, deviceId, mfaVerified });
      }),
    );
    client.bearer = tokens.accessToken;
    return { user, client, sessionId, deviceId };
  }

  /** The device row of the install id that the client sends, as the API registers it from the request. */
  private async device(client: TestClient): Promise<string> {
    const installIdHash = this.app.get(CryptoService).sha256Hex(client.installId);
    const { id } = await this.app.asSystem(() =>
      this.app.get(DevicesService).touch(installIdHash, { platform: client.platform, appVersion: null }),
    );
    return id;
  }

  /** A member of staff with a verified second factor. */
  async staff(...roles: RoleKey[]): Promise<SignedIn> {
    const user = await this.user({ displayName: `Staff ${randomInt(10_000)}` });
    await this.app.asSystem(() =>
      this.app.prisma.inTransaction(async (tx) => {
        for (const role of roles) {
          const approvalId = role === 'owner' ? await this.ownerApproval(tx, user.id) : null;
          await this.app.get(RolesService).assign(tx, user.id, role, approvalId ? { approvalId } : {});
        }
      }),
    );
    return this.signIn(user, {}, true);
  }

  /** The database wants an approval for every owner after the first one (BR-853). Null for the first. */
  private async ownerApproval(tx: Tx, targetUserId: string): Promise<string | null> {
    const first = await tx.userRoleAssignment.findFirst({
      where: { revokedAt: null, role: { key: 'owner' } },
      orderBy: { grantedAt: 'asc' },
    });
    if (!first) return null;
    const createdAt = this.app.clock.now();
    const payload = { userId: targetUserId };
    const { id } = await tx.approval.create({
      data: {
        action: 'ROLE_GRANT_OWNER',
        payload,
        payloadHash: contentHash(payload),
        requiredPermission: 'roles.manage',
        targetUserId,
        requestedById: first.userId,
        requestReason: 'A second owner for this test',
        createdAt,
        expiresAt: addMs(createdAt, 72 * HOUR),
      },
    });
    await tx.approval.update({
      where: { id },
      data: {
        status: 'APPROVED',
        decidedById: first.userId,
        decidedAt: createdAt,
        isOwnerDecision: true,
      },
    });
    return id;
  }

  private async create(options: UserOptions): Promise<User> {
    const id = randomUUID();
    const now = this.app.clock.now();
    const { ageYears = 30, countryCode = null, emailVerified = true, displayName = 'Test Person' } = options;
    const birthDate = new Date(Date.UTC(now.getUTCFullYear() - ageYears, 0, 1));
    const email = options.email ?? `person-${id}@example.test`;
    const acceptedDocuments = await this.app
      .get<RegistrationPolicyPort>(REGISTRATION_POLICY)
      .requiredDocuments();
    return this.app.prisma.inTransaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          id,
          email,
          emailVerifiedAt: emailVerified ? now : null,
          birthDate,
          ageBand: ageBandOf(ageInYears(birthDate, now)),
          ageSignalSource: 'SELF_DECLARED',
          countryCode,
          uiLocale: 'en-US',
          referralCode: randomUUID().slice(0, 13).replaceAll('-', '').toUpperCase(),
          createdAt: now,
          ...options.data,
        },
      });
      for (const step of this.app.get(AccountCreationSteps).values()) {
        await step(tx, {
          userId: id,
          email,
          displayName,
          uiLocale: user.uiLocale,
          countryCode,
          isAdult: ageYears >= 18,
          acceptedDocuments,
          marketingEmailOptIn: false,
        });
      }
      return user;
    });
  }
}
