import { Injectable } from '@nestjs/common';
import { AppError } from '../../common/errors/app-error';
import { Clock } from '../../kernel/clock/clock';
import { CryptoService } from '../../kernel/crypto/crypto.service';
import { MINUTE, addMs } from '../../kernel/util/time';
import type { OAuthProviderKey, ProviderIdentity } from './oidc.verifier';

export type SignInMethod = 'EMAIL' | 'GOOGLE' | 'APPLE';

/** A sign-in that still needs one answer. The session id is fixed now, so one ticket opens one session at most. */
export interface PendingSignIn {
  step: 'MFA' | 'DEVICE_LIMIT';
  userId: string;
  sessionId: string;
  mfaVerified: boolean;
  method: SignInMethod;
}
export interface PendingProfile {
  step: 'PROFILE';
  identity: Omit<ProviderIdentity, 'name'>;
}
type Pending = PendingSignIn | PendingProfile;

const TTL_MS: Record<Pending['step'], number> = {
  MFA: 5 * MINUTE,
  DEVICE_LIMIT: 10 * MINUTE,
  PROFILE: 20 * MINUTE,
};
const AAD = 'sign-in-ticket';

/** Opaque, encrypted continuation of a sign-in, so no half-finished sign-in has to be stored. */
@Injectable()
export class SignInTickets {
  constructor(
    private readonly crypto: CryptoService,
    private readonly clock: Clock,
  ) {}

  seal(pending: Pending): { ticket: string; expiresAt: Date } {
    const issuedAt = this.clock.now();
    const payload =
      pending.step === 'PROFILE'
        ? [
            'P',
            issuedAt.getTime(),
            pending.identity.provider,
            pending.identity.subject,
            pending.identity.email,
            pending.identity.isPrivateRelay ? 1 : 0,
          ]
        : [
            pending.step[0],
            issuedAt.getTime(),
            pending.userId,
            pending.sessionId,
            pending.mfaVerified ? 1 : 0,
            pending.method,
          ];
    const { ciphertext, iv, authTag, keyVersion } = this.crypto.seal(JSON.stringify(payload), AAD);
    const ticket = `${keyVersion}.${Buffer.concat([iv, authTag, ciphertext]).toString('base64url')}`;
    // Only an e-mail address of almost 254 characters can reach this.
    if (ticket.length > 512) throw new AppError('OAUTH_TOKEN_INVALID');
    return { ticket, expiresAt: addMs(issuedAt, TTL_MS[pending.step]) };
  }

  /** Throws SIGN_IN_TICKET_INVALID. */
  open(ticket: string, step: 'PROFILE'): PendingProfile & { issuedAt: Date };
  open(ticket: string, step: PendingSignIn['step']): PendingSignIn & { issuedAt: Date };
  open(ticket: string, step: Pending['step']): Pending & { issuedAt: Date } {
    const parts = this.decrypt(ticket);
    if (!parts || parts[0] !== step[0]) throw new AppError('SIGN_IN_TICKET_INVALID');
    const issuedAt = new Date(parts[1] as number);
    if (addMs(issuedAt, TTL_MS[step]) <= this.clock.now()) throw new AppError('SIGN_IN_TICKET_INVALID');
    if (step === 'PROFILE') {
      const [, , provider, subject, email, relay] = parts as [
        unknown,
        unknown,
        OAuthProviderKey,
        string,
        string | null,
        0 | 1,
      ];
      return { step, issuedAt, identity: { provider, subject, email, isPrivateRelay: relay === 1 } };
    }
    const [, , userId, sessionId, mfa, method] = parts as [
      unknown,
      unknown,
      string,
      string,
      0 | 1,
      SignInMethod,
    ];
    return { step, issuedAt, userId, sessionId, mfaVerified: mfa === 1, method };
  }

  private decrypt(ticket: string): unknown[] | null {
    const match = /^(\d{1,4})\.([A-Za-z0-9_-]+)$/.exec(ticket);
    if (!match) return null;
    const bytes = Buffer.from(match[2]!, 'base64url');
    if (bytes.length < 29) return null;
    try {
      const plain = this.crypto.open(
        {
          iv: bytes.subarray(0, 12),
          authTag: bytes.subarray(12, 28),
          ciphertext: bytes.subarray(28),
          keyVersion: Number(match[1]),
        },
        AAD,
      );
      return JSON.parse(plain) as unknown[];
    } catch {
      return null;
    }
  }
}
