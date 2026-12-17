import type { SecurityEventType, SecuritySeverity } from '@platform/contracts';
import { Injectable, Logger } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { Clock } from '../clock/clock';
import { ContextService } from '../context/request-context';
import { CryptoService } from '../crypto/crypto.service';

export interface SecurityEventInput {
  type: SecurityEventType;
  severity: SecuritySeverity;
  userId?: string;
  sessionId?: string;
  accountKeyHash?: string;
  /** Rule keys and counters behind the decision. Never secrets. */
  signals?: Prisma.InputJsonObject;
}

/** Refusals that one client can repeat thousands of times: one row per minute and source is enough evidence. */
const THINNED: ReadonlySet<SecurityEventType> = new Set([
  'RATE_LIMITED',
  'CSRF_REJECTED',
  'PERMISSION_DENIED',
  'WEBHOOK_REJECTED',
]);
const THIN_WINDOW_MS = 60_000;

@Injectable()
export class SecurityEventsService {
  private readonly logger = new Logger('SecurityEvents');
  private readonly pending = new Set<Promise<unknown>>();
  private readonly lastSeen = new Map<string, number>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly context: ContextService,
    private readonly clock: Clock,
    private readonly crypto: CryptoService,
  ) {}

  /** Writes the event on its own, so it stays when the request fails. Never slows the request down. */
  record(event: SecurityEventInput): void {
    if (this.isRepeated(event)) return;
    const write = this.prisma.securityEvent
      .create({ data: this.toRow(event) })
      .catch((error: unknown) =>
        this.logger.error({ err: error, type: event.type }, 'A security event was lost'),
      )
      .finally(() => this.pending.delete(write));
    this.pending.add(write);
  }

  /** Part of a decision, for example the failed sign-ins that the next one counts. */
  async recordInTx(tx: Tx, event: SecurityEventInput): Promise<void> {
    await tx.securityEvent.create({ data: this.toRow(event) });
  }

  /** Waits for the writes of `record`. */
  async flush(): Promise<void> {
    while (this.pending.size > 0) await Promise.allSettled([...this.pending]);
  }

  private isRepeated(event: SecurityEventInput): boolean {
    if (!THINNED.has(event.type)) return false;
    const context = this.context.peek();
    const key = `${event.type}|${context?.ipHash ?? ''}|${context?.routeId ?? ''}`;
    const now = this.clock.now().getTime();
    const last = this.lastSeen.get(key);
    if (last !== undefined && now - last < THIN_WINDOW_MS) return true;
    if (this.lastSeen.size > 10_000) this.lastSeen.clear();
    this.lastSeen.set(key, now);
    return false;
  }

  private toRow(event: SecurityEventInput): Prisma.SecurityEventCreateInput {
    const context = this.context.peek();
    const actor = context?.actor;
    const user = actor?.kind === 'user' ? actor : null;
    return {
      id: this.crypto.newId(),
      occurredAt: this.clock.now(),
      type: event.type,
      severity: event.severity,
      userId: event.userId ?? user?.userId ?? null,
      guestSessionId: actor?.kind === 'guest' ? actor.guestSessionId : null,
      deviceId: user?.deviceId ?? null,
      sessionId: event.sessionId ?? user?.sessionId ?? null,
      accountKeyHash: event.accountKeyHash ?? null,
      ipHash: context?.ipHash ?? null,
      countryCode: context?.countryCode ?? null,
      userAgent: context?.userAgent ?? null,
      route: context?.routeId ?? null,
      requestId: context?.requestId ?? null,
      ...(event.signals ? { signals: event.signals } : {}),
    };
  }
}
