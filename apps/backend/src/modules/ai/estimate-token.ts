import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { AppError } from '../../common/errors/app-error';
import { AppConfig } from '../../config/app-config.service';
import { Clock } from '../../kernel/clock/clock';
import { contentHash } from '../../kernel/util/canonical-json';

/** A token is good for 10 minutes: the price of a free local job does not move, a paid one might. */
export const ESTIMATE_TOKEN_TTL_MS = 10 * 60_000;
const VERSION = 1;

interface Payload {
  v: number;
  /** Actor id. */
  a: string;
  /** Hash of the canonical body that was priced. */
  h: string;
  /** Expiry, epoch ms. */
  e: number;
  /** Fingerprint of the paid prices that were shown. Only on an action that costs money. */
  p?: string;
  /** Makes every confirmation of a paid price its own one: it can be used once (`tokenHash`). */
  n?: string;
}

/** What an estimate promised about money: the prices it used, and until when they hold. */
export interface PricedUntil {
  fingerprint: string;
  validUntil: Date | null;
}

/**
 * The second step of the spending rule (contracts ai.ts): the body plus this token starts exactly what was priced. It is
 * an HMAC, so nothing is stored when it is given out; the key is derived from CREDENTIALS_MASTER_KEY and never leaves the
 * server. The token of a paid action is good for one start: the gateway writes its hash down with the jobs it started.
 */
@Injectable()
export class EstimateTokens {
  private readonly key: Buffer;

  constructor(
    config: AppConfig,
    private readonly clock: Clock,
  ) {
    const master = Buffer.from(config.get('CREDENTIALS_MASTER_KEY'), 'base64');
    this.key = createHmac('sha256', master).update('ai-estimate-token:v1').digest();
  }

  /** The hash a token binds: the same for the estimate and the start of the same action. */
  static bodyHash(body: unknown): string {
    return contentHash(body);
  }

  /** What is written down about a used token: enough to know it again, and no use to anybody who reads the table. */
  static tokenHash(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }

  /** A token of a paid action ends at the latest when its price ends. */
  issue(actorId: string, body: unknown, priced?: PricedUntil | null): { token: string; expiresAt: Date } {
    const latest = this.clock.now().getTime() + ESTIMATE_TOKEN_TTL_MS;
    const expiresAt = new Date(Math.min(latest, priced?.validUntil?.getTime() ?? latest));
    const payload: Payload = {
      v: VERSION,
      a: actorId,
      h: EstimateTokens.bodyHash(body),
      e: expiresAt.getTime(),
      ...(priced ? { p: priced.fingerprint, n: randomBytes(9).toString('base64url') } : {}),
    };
    const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
    return { token: `${encoded}.${this.sign(encoded)}`, expiresAt };
  }

  /**
   * VALIDATION_FAILED when the token is not ours or belongs to another body or person; GONE when it expired, so the
   * screen asks for a new price. The answer holds the fingerprint of the paid prices: the caller counts the price again
   * and compares it with `samePrice`.
   */
  verify(token: string, actorId: string, body: unknown): { fingerprint: string | null } {
    const [encoded, signature, ...rest] = token.split('.');
    if (!encoded || !signature || rest.length > 0 || !safeEqual(signature, this.sign(encoded)))
      throw refused();
    let payload: Payload;
    try {
      payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as Payload;
    } catch {
      throw refused();
    }
    if (payload.v !== VERSION || payload.a !== actorId || payload.h !== EstimateTokens.bodyHash(body)) {
      throw refused();
    }
    if (!(payload.e > this.clock.now().getTime())) throw new AppError('GONE');
    return { fingerprint: payload.p ?? null };
  }

  /** GONE when the price is not the one that was confirmed. */
  static samePrice(confirmed: { fingerprint: string | null }, now: PricedUntil | null): void {
    if (confirmed.fingerprint !== (now?.fingerprint ?? null)) throw new AppError('GONE');
  }

  private sign(encoded: string): string {
    return createHmac('sha256', this.key).update(encoded).digest('base64url');
  }
}

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

const refused = () =>
  new AppError('VALIDATION_FAILED', [
    {
      path: 'body.estimateToken',
      code: 'custom',
      message: 'The estimate token does not belong to this request. Ask for a new estimate',
    },
  ]);
