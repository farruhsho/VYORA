import { Injectable } from '@nestjs/common';
import { notFound } from '../../common/errors/app-error';
import type { Tx } from '../../prisma/prisma.service';
import { AuditService } from '../../kernel/audit/audit.service';
import { Clock } from '../../kernel/clock/clock';
import { ContextService } from '../../kernel/context/request-context';
import { CryptoService } from '../../kernel/crypto/crypto.service';
import { OutboxService } from '../../kernel/events/outbox.service';
import type { NewUnlock, UnlockRevocation } from './access.types';

/** Permanent unlocks: one row per person and episode, never deleted (BR-250 to BR-253). */
@Injectable()
export class UnlocksService {
  constructor(
    private readonly context: ContextService,
    private readonly clock: Clock,
    private readonly crypto: CryptoService,
    private readonly outbox: OutboxService,
    private readonly audit: AuditService,
  ) {}

  /** Null when the person has a row already, also a revoked one. The caller then takes no coins. */
  async create(tx: Tx, unlock: NewUnlock): Promise<{ unlockId: string } | null> {
    const id = this.crypto.newId();
    const { count } = await tx.episodeUnlock.createMany({
      data: [{ ...unlock, id, createdAt: this.clock.now() }],
      skipDuplicates: true,
    });
    if (count === 0) return null;
    const { userId, episodeId, source } = unlock;
    await this.outbox.publish(tx, 'episode.unlocked', { userId, episodeId, source, scope: 'EPISODE' });
    return { unlockId: id };
  }

  /**
   * Live coin unlocks of one episode in the order of their id, a page after `afterId`: the refund of a removed episode
   * walks them (BR-260). Without a lock; the caller locks what it changes.
   */
  async coinUnlocksOf(
    db: Tx,
    episodeId: string,
    afterId: string | null,
    limit: number,
  ): Promise<{ id: string; userId: string; operationId: string }[]> {
    const rows = await db.episodeUnlock.findMany({
      where: {
        episodeId,
        source: 'COINS',
        revokedAt: null,
        // A coin unlock always names the wallet operation that paid it (BR-250).
        operationId: { not: null },
        ...(afterId === null ? {} : { id: { gt: afterId } }),
      },
      select: { id: true, userId: true, operationId: true },
      orderBy: { id: 'asc' },
      take: limit,
    });
    return rows.map(({ id, userId, operationId }) => ({ id, userId, operationId: operationId! }));
  }

  /** Final (BR-253). A second run of the same approval changes nothing. */
  async revoke(tx: Tx, unlockId: string, { approvalId, reason, caseRef }: UnlockRevocation): Promise<void> {
    const actor = this.context.user();
    await tx.$queryRaw`SELECT 1 FROM episode_unlocks WHERE id = ${unlockId}::uuid FOR UPDATE`;
    const row = await tx.episodeUnlock.findUnique({ where: { id: unlockId } });
    if (!row) throw notFound('unlock');
    if (row.revokedAt) return;
    await tx.episodeUnlock.update({
      where: { id: unlockId },
      data: {
        revokedAt: this.clock.now(),
        revokedById: actor.userId,
        revokeReason: reason,
        revokeCaseRef: caseRef,
      },
    });
    this.audit.record(tx, {
      action: 'access.unlock.revoke',
      entityType: 'episode_unlock',
      entityId: unlockId,
      before: { userId: row.userId, episodeId: row.episodeId, source: row.source },
      after: { caseRef },
      reasonCode: reason,
      approvalId,
    });
  }
}
