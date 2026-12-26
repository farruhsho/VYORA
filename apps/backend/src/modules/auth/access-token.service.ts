import { Injectable } from '@nestjs/common';
import { JwtService, TokenExpiredError } from '@nestjs/jwt';
import { AppConfig } from '../../config/app-config.service';
import { Clock } from '../../kernel/clock/clock';
import { CryptoService } from '../../kernel/crypto/crypto.service';

const AUDIENCE = 'platform-api';

export interface AccessClaims {
  sub: string;
  sid: string;
}
export type AccessTokenState = { state: 'VALID' | 'EXPIRED'; claims: AccessClaims } | { state: 'INVALID' };

/** Short-lived proof of a session. The session row decides: a revoked session ends all its tokens. */
@Injectable()
export class AccessTokenService {
  constructor(
    private readonly jwt: JwtService,
    private readonly config: AppConfig,
    private readonly clock: Clock,
    private readonly crypto: CryptoService,
  ) {}

  issue(userId: string, sessionId: string, notAfter: Date): { token: string; expiresAt: Date } {
    const now = Math.floor(this.clock.now().getTime() / 1000);
    const exp = Math.min(
      now + this.config.get('JWT_ACCESS_TTL_SECONDS'),
      Math.floor(notAfter.getTime() / 1000),
    );
    const token = this.jwt.sign(
      { sub: userId, sid: sessionId, jti: this.crypto.newId(), iat: now, exp },
      {
        secret: this.config.get('JWT_ACCESS_SECRET'),
        algorithm: 'HS256',
        audience: AUDIENCE,
        issuer: this.issuer,
      },
    );
    return { token, expiresAt: new Date(exp * 1000) };
  }

  inspect(token: string): AccessTokenState {
    const verify = (ignoreExpiration: boolean): AccessClaims =>
      this.jwt.verify<AccessClaims>(token, {
        secret: this.config.get('JWT_ACCESS_SECRET'),
        algorithms: ['HS256'],
        audience: AUDIENCE,
        issuer: this.issuer,
        clockTimestamp: Math.floor(this.clock.now().getTime() / 1000),
        ignoreExpiration,
      });
    try {
      return { state: 'VALID', claims: verify(false) };
    } catch (error) {
      if (!(error instanceof TokenExpiredError)) return { state: 'INVALID' };
    }
    // An expired token is checked again without the expiry. It can still fail on
    // the issuer or audience (say, a token minted before PUBLIC_API_URL changed):
    // that is an invalid token, a 401, never a 500.
    try {
      return { state: 'EXPIRED', claims: verify(true) };
    } catch {
      return { state: 'INVALID' };
    }
  }

  private get issuer(): string {
    return this.config.get('PUBLIC_API_URL');
  }
}
