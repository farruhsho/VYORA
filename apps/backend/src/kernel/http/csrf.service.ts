import { Injectable } from '@nestjs/common';
import { CryptoService } from '../crypto/crypto.service';

/**
 * `nonce.HMAC-SHA256(key, sessionId + '.' + nonce)`. The binding to the session stops a cookie that a sibling domain
 * injected: such a token belongs to another session.
 */
@Injectable()
export class CsrfService {
  constructor(private readonly crypto: CryptoService) {}

  issue(sessionId: string): string {
    const nonce = this.crypto.randomToken(16);
    return `${nonce}.${this.sign(sessionId, nonce)}`;
  }

  verify(token: string, sessionId: string): boolean {
    const [nonce, signature, rest] = token.split('.');
    if (!nonce || !signature || rest !== undefined) return false;
    return this.crypto.safeEqual(signature, this.sign(sessionId, nonce));
  }

  private sign(sessionId: string, nonce: string): string {
    return this.crypto.mac('csrf', `${sessionId}.${nonce}`).toString('base64url');
  }
}
