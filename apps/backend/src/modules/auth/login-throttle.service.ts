import { Injectable } from '@nestjs/common';
import { AppError } from '../../common/errors/app-error';
import type { Tx } from '../../prisma/prisma.service';
import { Clock } from '../../kernel/clock/clock';
import { ContextService } from '../../kernel/context/request-context';
import { CryptoService } from '../../kernel/crypto/crypto.service';
import { SecurityEventsService } from '../../kernel/security-events/security-events.service';
import { SettingsService } from '../../kernel/settings/settings.service';
import { MINUTE, SECOND, addMs } from '../../kernel/util/time';

const WINDOW_MS = 15 * MINUTE;
/** AUTH-002 */
const FREE_ATTEMPTS = 5;
const FIRST_DELAY_MS = 30 * SECOND;
/** Many addresses guess one account: everybody waits, except devices that already used it. */
const ACCOUNT_ATTEMPTS = 50;

/**
 * Delay after wrong passwords and codes. The failures are rows of `security_events`, so every process sees them and an
 * unknown address behaves like a known one. One attempt per key runs at a time: parallel guesses cannot pass together.
 */
@Injectable()
export class LoginThrottleService {
  constructor(
    private readonly context: ContextService,
    private readonly clock: Clock,
    private readonly crypto: CryptoService,
    private readonly security: SecurityEventsService,
    private readonly settings: SettingsService,
  ) {}

  accountKey(email: string): string {
    return this.crypto.mac('account-key', email.trim().toLowerCase()).toString('hex');
  }

  /** Call before checking a password. Throws LOGIN_THROTTLED. */
  async enterPassword(tx: Tx, accountKeyHash: string, isKnownDevice: boolean): Promise<void> {
    const { ipHash } = this.context.get();
    await this.oneAtATime(tx, `login:${accountKeyHash}:${ipHash}`);
    const since = addMs(this.clock.now(), -WINDOW_MS);
    const failures = await tx.$queryRaw<{ occurred_at: Date }[]>`
      SELECT occurred_at FROM security_events f
      WHERE f.account_key_hash = ${accountKeyHash} AND f.type = 'LOGIN_FAILED' AND f.occurred_at > ${since}
        AND f.ip_hash IS NOT DISTINCT FROM ${ipHash}
        AND NOT EXISTS (
          SELECT 1 FROM security_events s
          WHERE s.account_key_hash = f.account_key_hash AND s.type = 'LOGIN_SUCCEEDED'
            AND s.ip_hash IS NOT DISTINCT FROM f.ip_hash AND s.occurred_at >= f.occurred_at)
      ORDER BY occurred_at DESC`;
    this.requireNoDelay(failures[0]?.occurred_at ?? null, failures.length, FREE_ATTEMPTS, accountKeyHash);
    if (isKnownDevice) return;
    const everywhere = await tx.securityEvent.count({
      where: { accountKeyHash, type: 'LOGIN_FAILED', occurredAt: { gt: since } },
    });
    if (everywhere >= ACCOUNT_ATTEMPTS) this.refuse(WINDOW_MS / 3, accountKeyHash);
  }

  /** Part of the transaction that must commit although the sign-in fails. */
  async passwordFailed(tx: Tx, accountKeyHash: string, userId: string | null): Promise<void> {
    const now = this.clock.now();
    await this.security.recordInTx(tx, {
      type: 'LOGIN_FAILED',
      severity: 'INFO',
      accountKeyHash,
      ...(userId ? { userId } : {}),
    });
    if (userId === null) return;
    // Shown to support. The decision above uses the events.
    await tx.user.update({
      where: { id: userId },
      data: { failedLoginCount: { increment: 1 }, lastFailedLoginAt: now },
    });
    const count = await tx.securityEvent.count({
      where: { accountKeyHash, type: 'LOGIN_FAILED', occurredAt: { gt: addMs(now, -WINDOW_MS) } },
    });
    if (count === ACCOUNT_ATTEMPTS) {
      await this.security.recordInTx(tx, {
        type: 'ACCOUNT_LOCKED',
        severity: 'HIGH',
        accountKeyHash,
        userId,
      });
      await tx.user.update({ where: { id: userId }, data: { loginLockedUntil: addMs(now, WINDOW_MS / 3) } });
    }
  }

  /** UR-11: wrong codes count per account, because the password was already right. */
  async enterSecondFactor(tx: Tx, userId: string): Promise<void> {
    await this.oneAtATime(tx, `mfa:${userId}`);
    const since = addMs(this.clock.now(), -WINDOW_MS);
    const lastSuccess = await tx.securityEvent.findFirst({
      where: { userId, occurredAt: { gt: since }, type: { in: ['LOGIN_SUCCEEDED', 'MFA_ENROLLED'] } },
      orderBy: { occurredAt: 'desc' },
      select: { occurredAt: true },
    });
    const failures = await tx.securityEvent.findMany({
      where: { userId, type: 'MFA_FAILED', occurredAt: { gt: lastSuccess?.occurredAt ?? since } },
      orderBy: { occurredAt: 'desc' },
      select: { occurredAt: true },
    });
    const free = await this.settings.get('auth.mfa.max_attempts');
    this.requireNoDelay(failures[0]?.occurredAt ?? null, failures.length, free, undefined, userId);
  }

  async secondFactorFailed(tx: Tx, userId: string): Promise<void> {
    await this.security.recordInTx(tx, { type: 'MFA_FAILED', severity: 'WARNING', userId });
  }

  private requireNoDelay(
    last: Date | null,
    failures: number,
    free: number,
    key?: string,
    userId?: string,
  ): void {
    if (last === null || failures < free) return;
    const delayMs = Math.min(FIRST_DELAY_MS * 2 ** (failures - free), WINDOW_MS);
    const waitMs = last.getTime() + delayMs - this.clock.now().getTime();
    if (waitMs > 0) this.refuse(waitMs, key, userId);
  }

  private refuse(waitMs: number, accountKeyHash?: string, userId?: string): never {
    this.security.record({
      type: 'LOGIN_THROTTLED',
      severity: 'WARNING',
      ...(accountKeyHash ? { accountKeyHash } : {}),
      ...(userId ? { userId } : {}),
    });
    throw new AppError('LOGIN_THROTTLED', { retryAfterSeconds: Math.ceil(waitMs / 1000) });
  }

  /** Fails instead of waiting, so a flood of guesses cannot hold all database connections. */
  private async oneAtATime(tx: Tx, key: string): Promise<void> {
    const [row] = await tx.$queryRaw<{ locked: boolean }[]>`
      SELECT pg_try_advisory_xact_lock(hashtextextended(${key}, 0)) AS locked`;
    if (!row?.locked) throw new AppError('LOGIN_THROTTLED', { retryAfterSeconds: 1 });
  }
}
