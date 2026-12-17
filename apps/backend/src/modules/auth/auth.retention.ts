import { Injectable, type OnModuleInit } from '@nestjs/common';
import type { Tx } from '../../prisma/prisma.service';
import { Clock } from '../../kernel/clock/clock';
import { RetentionTasks } from '../../kernel/maintenance/retention';
import { DAY, addMs } from '../../kernel/util/time';
import { GuestsService } from './guests.service';

/** Ended sessions carry an address hash and a browser name, so they live as long as security logs (NFR-RET). */
const SECURITY_AGE_MS = 90 * DAY;

@Injectable()
export class AuthRetention implements OnModuleInit {
  constructor(
    private readonly tasks: RetentionTasks,
    private readonly guests: GuestsService,
    private readonly clock: Clock,
  ) {}

  onModuleInit(): void {
    this.tasks.register('guest_sessions', (tx, batch) => this.guests.purge(tx, batch));
    this.tasks.register('sessions', (tx, batch) => this.purgeSessions(tx, batch));
    this.tasks.register('email_tokens', (tx, batch) => this.purgeEmailTokens(tx, batch));
  }

  private async purgeSessions(tx: Tx, batch: number): Promise<number> {
    const before = addMs(this.clock.now(), -SECURITY_AGE_MS);
    const rows = await tx.session.findMany({
      where: { OR: [{ revokedAt: { lte: before } }, { absoluteExpiresAt: { lte: before } }] },
      select: { id: true },
      take: batch,
    });
    const { count } = await tx.session.deleteMany({ where: { id: { in: rows.map(({ id }) => id) } } });
    return count;
  }

  private async purgeEmailTokens(tx: Tx, batch: number): Promise<number> {
    const rows = await tx.emailToken.findMany({
      where: { expiresAt: { lte: addMs(this.clock.now(), -SECURITY_AGE_MS) } },
      select: { id: true },
      take: batch,
    });
    const { count } = await tx.emailToken.deleteMany({ where: { id: { in: rows.map(({ id }) => id) } } });
    return count;
  }
}
