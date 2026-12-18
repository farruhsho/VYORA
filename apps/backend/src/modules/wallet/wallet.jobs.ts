import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { Clock } from '../../kernel/clock/clock';
import { OnDomainEvent } from '../../kernel/events/outbox.service';
import type { DomainEvents } from '../../kernel/events/domain-events';
import { JobHandler, type JobHandlerOf } from '../../kernel/jobs/job-handler';
import type { QueuePayloads } from '../../kernel/jobs/jobs.registry';
import { JobsService } from '../../kernel/jobs/jobs.service';
import { MetricsService } from '../../kernel/metrics/metrics.service';
import { HOUR, addMs } from '../../kernel/util/time';
import { WalletService } from './wallet.service';

const EXPIRY_BATCH = 200;
const REFUND_BATCH = 100;
/** Refunds of one removal-refund job, so that it ends well within its timeout; the next job goes on. */
const REFUNDS_PER_JOB = 1000;
const RECONCILE_BATCH = 500;
/** The hourly check looks at wallets changed since a little more than one run ago. */
const RECENT_MS = 2 * HOUR;

/** Every 5 minutes (BR-322). Spending already ignores expired lots; this writes their EXPIRY rows. */
@Injectable()
@JobHandler('wallet.expire-lots')
export class ExpireLotsHandler implements JobHandlerOf<'wallet.expire-lots'> {
  constructor(private readonly wallet: WalletService) {}

  async handle(): Promise<void> {
    while ((await this.wallet.expireLots(EXPIRY_BATCH)) === EXPIRY_BATCH);
  }
}

/** BR-260: a removed episode gives the coins of its unlocks back. */
@Injectable()
export class RemovalRefundTrigger {
  constructor(private readonly jobs: JobsService) {}

  @OnDomainEvent('episode.removed', { id: 'wallet.removal-refund' })
  async onRemoved({ episodeId }: DomainEvents['episode.removed']): Promise<void> {
    await this.jobs.enqueue(
      'wallet.removal-refund',
      { episodeId, page: 0 },
      { dedupeKey: `removal:${episodeId}:0` },
    );
  }
}

@Injectable()
@JobHandler('wallet.removal-refund')
export class RemovalRefundHandler implements JobHandlerOf<'wallet.removal-refund'> {
  constructor(
    private readonly wallet: WalletService,
    private readonly jobs: JobsService,
  ) {}

  /**
   * Refunded unlocks are skipped by their key, so every job starts at the beginning and a retry repeats nothing. Only
   * refunds count against the share of a job: passing over those who saw the episode is cheap. Refunds that failed
   * fail the job at its end, after all the others: its retries look for them again, and the last one dead-letters.
   */
  async handle({ episodeId, page }: QueuePayloads['wallet.removal-refund']): Promise<void> {
    let last: string | null = null;
    let refunded = 0;
    let failed = 0;
    for (;;) {
      const result = await this.wallet.refundRemovedEpisode(episodeId, last, REFUND_BATCH);
      failed += result.failed;
      if (result.done) break;
      last = result.last;
      refunded += result.refunded;
      if (refunded >= REFUNDS_PER_JOB) {
        await this.jobs.enqueue(
          'wallet.removal-refund',
          { episodeId, page: page + 1 },
          { dedupeKey: `removal:${episodeId}:${page + 1}` },
        );
        break;
      }
    }
    if (failed > 0) throw new Error(`${failed} removal refunds of episode ${episodeId} failed`);
  }
}

/**
 * BR-358: per bucket, cached balance = Σ remaining of the lots; per lot, remaining = Σ of its ledger rows; the debt =
 * Σ of the debt journal. The database checks the first at every commit; this also finds what moved between lots of one
 * bucket. A wallet that does not add up raises an alert and is frozen until a person looks.
 */
@Injectable()
export class WalletReconciler {
  private readonly logger = new Logger(WalletReconciler.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly metrics: MetricsService,
    private readonly wallet: WalletService,
  ) {}

  /** Returns the users whose wallet does not add up. */
  async run(since: Date | null): Promise<string[]> {
    const broken: string[] = [];
    let after = '00000000-0000-0000-0000-000000000000';
    for (;;) {
      const wallets = await this.prisma.$queryRaw<{ id: string; userId: string; ok: boolean }[]>`
        SELECT w.id, w.user_id AS "userId",
               w.purchased_balance = l.p AND w.bonus_balance = l.b AND w.test_balance = l.t AND l.p = t.p
                 AND l.b = t.b AND l.t = t.t AND w.last_seq = t.n AND w.last_seq = t.m AND w.coin_debt = d.debt
                 AND NOT l.drift AS ok
          FROM coin_wallets w
          CROSS JOIN LATERAL (
            SELECT coalesce(sum(x.remaining) FILTER (WHERE x.bucket = 'PURCHASED'), 0) AS p,
                   coalesce(sum(x.remaining) FILTER (WHERE x.bucket = 'BONUS'), 0) AS b,
                   coalesce(sum(x.remaining) FILTER (WHERE x.bucket = 'TEST'), 0) AS t,
                   coalesce(bool_or(x.remaining <> x.booked), false) AS drift
              FROM (SELECT lot.bucket, lot.remaining,
                           (SELECT coalesce(sum(r.amount), 0) FROM coin_transactions r WHERE r.lot_id = lot.id) AS booked
                      FROM coin_lots lot WHERE lot.wallet_id = w.id) AS x) AS l
          CROSS JOIN LATERAL (
            SELECT coalesce(sum(r.amount) FILTER (WHERE r.bucket = 'PURCHASED'), 0) AS p,
                   coalesce(sum(r.amount) FILTER (WHERE r.bucket = 'BONUS'), 0) AS b,
                   coalesce(sum(r.amount) FILTER (WHERE r.bucket = 'TEST'), 0) AS t,
                   count(*) AS n, coalesce(max(r.seq), 0) AS m
              FROM coin_transactions r WHERE r.wallet_id = w.id) AS t
          CROSS JOIN LATERAL (
            SELECT coalesce(sum(e.debt_after - e.debt_before), 0) AS debt
              FROM wallet_debt_ledger e WHERE e.wallet_id = w.id) AS d
         WHERE w.id > ${after}::uuid AND (${since}::timestamptz IS NULL OR w.updated_at >= ${since}::timestamptz)
         ORDER BY w.id LIMIT ${RECONCILE_BATCH}`;
      for (const { id, userId } of wallets.filter(({ ok }) => !ok)) {
        broken.push(userId);
        // Before the freeze, which the database refuses when the cached balance itself is wrong.
        this.metrics.alert('wallet.reconcile-mismatch', { walletId: id });
        await this.freeze(userId);
      }
      if (wallets.length < RECONCILE_BATCH) return broken;
      after = wallets.at(-1)!.id;
    }
  }

  recent(): Promise<string[]> {
    return this.run(addMs(this.clock.now(), -RECENT_MS));
  }

  private async freeze(userId: string): Promise<void> {
    try {
      await this.prisma.inTransaction((tx) => this.wallet.freeze(tx, userId, 'RECONCILIATION_MISMATCH'));
    } catch (error) {
      // The cached balance itself is wrong: the database refuses every write to this wallet, the freeze too.
      this.logger.error({ err: error, userId }, 'A wallet that does not add up could not be frozen');
    }
  }
}

/** Hourly: wallets that changed recently. */
@Injectable()
@JobHandler('wallet.reconcile')
export class ReconcileHandler implements JobHandlerOf<'wallet.reconcile'> {
  constructor(private readonly reconciler: WalletReconciler) {}

  async handle(): Promise<void> {
    await this.reconciler.recent();
  }
}

/** Nightly: every wallet. */
@Injectable()
@JobHandler('wallet.reconcile-full')
export class ReconcileFullHandler implements JobHandlerOf<'wallet.reconcile-full'> {
  constructor(private readonly reconciler: WalletReconciler) {}

  async handle(): Promise<void> {
    await this.reconciler.run(null);
  }
}
