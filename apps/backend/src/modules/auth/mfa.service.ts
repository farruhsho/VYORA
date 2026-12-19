import { BRAND, type SecondFactor } from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import { Secret, TOTP } from 'otpauth';
import { AppError } from '../../common/errors/app-error';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { AuditService } from '../../kernel/audit/audit.service';
import { CacheService } from '../../kernel/cache/cache.service';
import { Clock } from '../../kernel/clock/clock';
import type { UserActor } from '../../kernel/context/actor';
import { CryptoService } from '../../kernel/crypto/crypto.service';
import { MailService } from '../../kernel/mail/mail.service';
import {
  ANALYTICS_TRACKER,
  OWNER_ALERTS,
  PortsService,
  type AnalyticsTrackerPort,
  type OwnerAlertsPort,
} from '../../kernel/ports/ports';
import { SecurityEventsService } from '../../kernel/security-events/security-events.service';
import { SettingsService } from '../../kernel/settings/settings.service';
import { LoginThrottleService } from './login-throttle.service';
import { RolesService } from './roles.service';
import { SessionsService } from './sessions.service';

const PERIOD_SECONDS = 30;
const IV_BYTES = 12;
const TAG_BYTES = 16;

/** Two-step sign-in with an authenticator app and one-time recovery codes (AUTH-010, UR-11). */
@Injectable()
export class MfaService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly crypto: CryptoService,
    private readonly settings: SettingsService,
    private readonly security: SecurityEventsService,
    private readonly audit: AuditService,
    private readonly mail: MailService,
    private readonly cache: CacheService,
    private readonly throttle: LoginThrottleService,
    private readonly roles: RolesService,
    private readonly sessions: SessionsService,
    private readonly ports: PortsService,
  ) {}

  async enroll(actor: UserActor): Promise<{ secret: string; otpauthUri: string }> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: actor.userId } });
    // Enabled without an authenticator: the owner reset it, see `resetForStaff`.
    if (user.mfaEnrolledAt) throw new AppError('MFA_ALREADY_ENABLED');
    // Staff must use it; for viewers it is an option the founder can switch off.
    const { roles } = await this.roles.permissionsOf(actor.userId);
    if (roles.length === 0) await this.settings.requireFlag('viewer_mfa', { userId: actor.userId });
    const secret = new Secret({ size: 20 });
    await this.prisma.user.update({
      where: { id: user.id },
      data: { ...this.seal(user.id, secret.base32), mfaLastUsedStep: null },
    });
    return {
      secret: secret.base32,
      otpauthUri: this.totp(secret.base32, user.email ?? user.id).toString(),
    };
  }

  /** Turns it on. The session of a staff member becomes a staff session, because both factors are now proven. */
  async activate(actor: UserActor, code: string): Promise<string[]> {
    return this.orCommitFailure(async (tx) => {
      const user = await this.lock(tx, actor.userId);
      if (user.mfaEnrolledAt) throw new AppError('MFA_ALREADY_ENABLED');
      if (!user.mfaSecretCiphertext) return null;
      if (!(await this.check(tx, actor.userId, { type: 'TOTP', code }))) return null;
      await tx.user.update({
        where: { id: actor.userId },
        data: { mfaEnabled: true, mfaEnrolledAt: this.clock.now() },
      });
      const codes = await this.createCodes(tx, actor.userId, await this.codeCount());
      await this.security.recordInTx(tx, { type: 'MFA_ENROLLED', severity: 'INFO', userId: actor.userId });
      await this.sessions.elevate(tx, actor.sessionId, actor.userId);
      await this.announce(tx, actor, true);
      return codes;
    });
  }

  async replaceCodes(actor: UserActor): Promise<string[]> {
    return this.prisma.inTransaction(async (tx) => {
      const user = await this.lock(tx, actor.userId);
      if (!user.mfaEnabled) throw new AppError('MFA_NOT_ENABLED');
      const codes = await this.createCodes(tx, actor.userId, await this.codeCount());
      this.audit.recordSelfService(tx, {
        action: 'auth.recovery-codes.replace',
        entityType: 'user',
        entityId: actor.userId,
      });
      await this.track(tx, 'recovery_codes_created', actor);
      return codes;
    });
  }

  async disable(actor: UserActor): Promise<void> {
    await this.prisma.inTransaction(async (tx) => {
      const user = await this.lock(tx, actor.userId);
      if (!user.mfaEnabled) throw new AppError('MFA_NOT_ENABLED');
      const { roles } = await this.roles.permissionsOf(actor.userId, tx);
      if (roles.length > 0) throw new AppError('MFA_REQUIRED_FOR_STAFF');
      await this.reset(tx, actor.userId);
      await this.announce(tx, actor, false);
    });
  }

  /**
   * For a staff member who lost the phone and the recovery codes. Two steps stay on: the returned code is the only
   * recovery code. An owner hands it over in person, so somebody who controls the mailbox and sets a new password still
   * cannot sign in. After the sign-in the person sets up a new authenticator. The caller ends the sessions. Every owner
   * is told at once, in the same transaction (BR-858); without AdminModule nothing is queued.
   */
  async resetForStaff(tx: Tx, userId: string): Promise<string> {
    await this.reset(tx, userId);
    await tx.user.update({ where: { id: userId }, data: { mfaEnabled: true } });
    const [code] = await this.createCodes(tx, userId, 1);
    await this.ports.find<OwnerAlertsPort>(OWNER_ALERTS)?.security(tx, 'SECOND_FACTOR_RESET', userId);
    return code!;
  }

  /** Removes the second factor of a viewer. */
  async reset(tx: Tx, userId: string): Promise<void> {
    await tx.user.update({
      where: { id: userId },
      data: { mfaEnabled: false, mfaEnrolledAt: null, mfaSecretCiphertext: null, mfaLastUsedStep: null },
    });
    await tx.mfaRecoveryCode.deleteMany({ where: { userId } });
    await this.security.recordInTx(tx, { type: 'MFA_DISABLED', severity: 'WARNING', userId });
    this.prisma.afterCommit(tx, () => this.cache.invalidateTag(`user:${userId}`));
  }

  /**
   * Checks a code and uses it up: a TOTP step and a recovery code work once. False: the failure is counted, and the
   * caller must commit it. Throws LOGIN_THROTTLED after too many wrong codes.
   */
  async check(tx: Tx, userId: string, factor: SecondFactor): Promise<boolean> {
    await this.throttle.enterSecondFactor(tx, userId);
    const passed =
      factor.type === 'TOTP'
        ? await this.useTotp(tx, userId, factor.code)
        : await this.useRecovery(tx, userId, factor.code);
    if (!passed) await this.throttle.secondFactorFailed(tx, userId);
    return passed;
  }

  recoveryCodesLeft(userId: string): Promise<number> {
    return this.prisma.mfaRecoveryCode.count({ where: { userId, usedAt: null } });
  }

  /** Throws MFA_CODE_INVALID when `fn` returns null, after its transaction has stored the failed attempt. */
  async orCommitFailure<T>(fn: (tx: Tx) => Promise<T | null>): Promise<T> {
    const result = await this.prisma.inTransaction(fn);
    if (result === null) throw new AppError('MFA_CODE_INVALID');
    return result;
  }

  private async useTotp(tx: Tx, userId: string, code: string): Promise<boolean> {
    const user = await tx.user.findUniqueOrThrow({ where: { id: userId } });
    if (!user.mfaSecretCiphertext) return false;
    const now = this.clock.now().getTime();
    const secret = this.open(userId, user.mfaSecretCiphertext, user.mfaKeyVersion);
    // One step before and after, for clocks that are slightly wrong.
    const delta = this.totp(secret, '').validate({ token: code, timestamp: now, window: 1 });
    if (delta === null) return false;
    const step = BigInt(Math.floor(now / 1000 / PERIOD_SECONDS) + delta);
    const { count } = await tx.user.updateMany({
      where: { id: userId, OR: [{ mfaLastUsedStep: null }, { mfaLastUsedStep: { lt: step } }] },
      data: { mfaLastUsedStep: step },
    });
    return count === 1;
  }

  private async useRecovery(tx: Tx, userId: string, code: string): Promise<boolean> {
    const { count } = await tx.mfaRecoveryCode.updateMany({
      where: { userId, codeHash: this.codeHash(userId, code), usedAt: null },
      data: { usedAt: this.clock.now() },
    });
    if (count === 0) return false;
    await this.security.recordInTx(tx, { type: 'RECOVERY_CODE_USED', severity: 'WARNING', userId });
    return true;
  }

  private codeCount(): Promise<number> {
    return this.settings.get('auth.mfa.recovery_code_count');
  }

  private async createCodes(tx: Tx, userId: string, count: number): Promise<string[]> {
    const codes = Array.from({ length: count }, () => {
      const raw = this.crypto.randomCode(10);
      return `${raw.slice(0, 5)}-${raw.slice(5)}`;
    });
    await tx.mfaRecoveryCode.deleteMany({ where: { userId } });
    await tx.mfaRecoveryCode.createMany({
      data: codes.map((code) => ({
        userId,
        codeHash: this.codeHash(userId, code),
        createdAt: this.clock.now(),
      })),
    });
    return codes;
  }

  private codeHash(userId: string, code: string): string {
    const normalized = code.toUpperCase().replace(/[^A-Z0-9]/g, '');
    return this.crypto.mac('recovery-code', `${userId}:${normalized}`).toString('hex');
  }

  private totp(secret: string, label: string): TOTP {
    return new TOTP({
      issuer: BRAND.name,
      label,
      secret: Secret.fromBase32(secret),
      period: PERIOD_SECONDS,
      digits: 6,
    });
  }

  /** Stored as iv, tag and ciphertext in one column; the key version has its own. */
  private seal(userId: string, secret: string) {
    const { ciphertext, iv, authTag, keyVersion } = this.crypto.seal(secret, `user:${userId}:totp`);
    return {
      mfaSecretCiphertext: new Uint8Array(Buffer.concat([iv, authTag, ciphertext])),
      mfaKeyVersion: keyVersion,
    };
  }

  private open(userId: string, stored: Uint8Array, keyVersion: number): string {
    const bytes = Buffer.from(stored);
    return this.crypto.open(
      {
        iv: bytes.subarray(0, IV_BYTES),
        authTag: bytes.subarray(IV_BYTES, IV_BYTES + TAG_BYTES),
        ciphertext: bytes.subarray(IV_BYTES + TAG_BYTES),
        keyVersion,
      },
      `user:${userId}:totp`,
    );
  }

  private async lock(tx: Tx, userId: string) {
    await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId}::uuid FOR UPDATE`;
    return tx.user.findUniqueOrThrow({ where: { id: userId } });
  }

  private async announce(tx: Tx, actor: UserActor, enabled: boolean): Promise<void> {
    const user = await tx.user.findUniqueOrThrow({ where: { id: actor.userId } });
    this.audit.recordSelfService(tx, {
      action: enabled ? 'auth.mfa.enable' : 'auth.mfa.disable',
      entityType: 'user',
      entityId: actor.userId,
    });
    await this.track(tx, enabled ? 'mfa_enabled' : 'mfa_disabled', actor);
    if (user.email) {
      await this.mail.queue(tx, {
        toUserId: user.id,
        toEmail: user.email,
        template: 'auth.mfa-changed',
        locale: user.uiLocale,
        params: { enabled },
        isTest: user.isTestAccount,
      });
    }
  }

  private async track(
    tx: Tx,
    name: 'mfa_enabled' | 'mfa_disabled' | 'recovery_codes_created',
    actor: UserActor,
  ) {
    await this.ports
      .find<AnalyticsTrackerPort>(ANALYTICS_TRACKER)
      ?.track(tx, name, {}, { userId: actor.userId, isTest: actor.isTestAccount });
  }
}
