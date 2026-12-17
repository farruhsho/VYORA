import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { AppError } from '../../common/errors/app-error';
import type { Tx } from '../../prisma/prisma.service';
import { Clock } from '../clock/clock';
import { ContextService } from '../context/request-context';

/**
 * Idempotency keys of staff actions whose own table has no column for one, for example a refund or a booked cost
 * (ARCHITECTURE section 4.3). The answer is kept for 30 days.
 */
@Injectable()
export class StaffOperationsService {
  constructor(
    private readonly context: ContextService,
    private readonly clock: Clock,
  ) {}

  /**
   * Runs `effect` once per person, route and key, in the transaction of the caller, and gives a repeat the same answer.
   * The same key with another request is refused. `effect` returns the response body, so nothing secret may be in it.
   */
  async once<T extends object>(tx: Tx, effect: () => Promise<T>): Promise<T> {
    const actorId = this.context.user().userId;
    const { key: idempotencyKey, requestHash } = this.context.idempotency();
    const routeId = this.context.get().routeId!;
    const unique = { actorId, routeId, idempotencyKey };
    // Of two clicks at the same time, the second waits here until the first has committed.
    await tx.$executeRaw`
      SELECT pg_advisory_xact_lock(hashtextextended(${`staff:${actorId}:${routeId}:${idempotencyKey}`}, 0))`;
    const done = await tx.staffOperation.findUnique({ where: { actorId_routeId_idempotencyKey: unique } });
    if (done) {
      if (done.requestHash !== requestHash) throw new AppError('IDEMPOTENCY_CONFLICT');
      // The first call wrote the audit record.
      this.context.countAuditEntry();
      return done.response as T;
    }
    const response = await effect();
    await tx.staffOperation.create({
      data: {
        ...unique,
        requestHash,
        response: response as Prisma.InputJsonObject,
        createdAt: this.clock.now(),
      },
    });
    return response;
  }
}
