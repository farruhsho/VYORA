import type {
  DeadLetterStatus,
  HealthComponent,
  HealthDeadLetter,
  HealthQueues,
  HealthReport,
  Page,
} from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import type { DeadLetterJob, Prisma } from '@prisma/client';
import { AppError, notFound } from '../../common/errors/app-error';
import { AuditService } from '../../kernel/audit/audit.service';
import { Clock } from '../../kernel/clock/clock';
import { ContextService } from '../../kernel/context/request-context';
import { CryptoService } from '../../kernel/crypto/crypto.service';
import { QUEUE_NAMES, type QueueName, type QueuePayloads } from '../../kernel/jobs/jobs.registry';
import { JobsService } from '../../kernel/jobs/jobs.service';
import { StorageService } from '../../kernel/storage/storage.service';
import { decodeDateCursor, keysetWhere, toPage } from '../../kernel/util/pagination';
import { MINUTE, iso, isoOrNull } from '../../kernel/util/time';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { SecurityPeople, type PersonRef } from './security-refs';

export interface DeadLetterQuery {
  queue?: string | undefined;
  status: DeadLetterStatus;
  sort: 'createdAt' | '-createdAt';
  cursor?: string | undefined;
  limit: number;
}

const CHECK_TIMEOUT_MS = 2_000;
/** A cron task of each worker role is its heartbeat: a finished run proves that the worker takes jobs. */
const HEARTBEATS: readonly { component: HealthComponent['component']; queue: QueueName; staleAfterMs: number }[] = [
  { component: 'SCHEDULER', queue: 'catalog.publish-due', staleAfterMs: 3 * MINUTE },
  { component: 'MEDIA_WORKERS', queue: 'media.sweep', staleAfterMs: 12 * MINUTE },
  { component: 'AI_WORKERS', queue: 'ai.sweep', staleAfterMs: 12 * MINUTE },
];
/** Nothing in the platform measures these yet: they say so, and never OK. */
const NOT_MEASURED: readonly HealthComponent['component'][] = ['PLAYBACK_CDN', 'EMAIL', 'PAYMENTS'];
/**
 * Queues a person may not run again from this screen: a paid AI call (the founder authorizes spending), a renewal that
 * charges, a post that would appear twice. Each has its own way back.
 */
const NO_REPLAY = (queue: string): string | null =>
  queue.startsWith('ai.') || queue === 'studio.stage' || queue === 'localization.step'
    ? 'PAID_AI_JOB'
    : queue === 'billing.renew'
      ? 'CHARGES_AGAIN'
      : queue === 'marketing.publish'
        ? 'POSTS_AGAIN'
        : null;

const VIEWER_PREFIXES = ['webhooks.', 'billing.', 'ads.', 'mail.', 'notifications.', 'events.', 'catalog.', 'access.', 'wallet.'];
const groupOf = (name: string): HealthQueues['queues'][number]['group'] =>
  name.startsWith('media.')
    ? 'MEDIA'
    : name.startsWith('ai.') || name === 'studio.stage' || name === 'localization.step'
      ? 'AI'
      : VIEWER_PREFIXES.some((prefix) => name.startsWith(prefix))
        ? 'VIEWER'
        : 'OTHER';

/**
 * A46: what the platform measures about itself, read from the database and the job queue. A number that nothing measures
 * is null ("No samples yet"), never a zero. Dead letters wait for a person (BR-1231).
 */
@Injectable()
export class SystemHealthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly jobs: JobsService,
    private readonly people: SecurityPeople,
    private readonly audit: AuditService,
    private readonly context: ContextService,
    private readonly crypto: CryptoService,
    private readonly clock: Clock,
  ) {}

  async report(): Promise<HealthReport> {
    const now = this.clock.now();
    const [database, storage, heartbeats, connections, limit] = await Promise.all([
      timed(() => this.prisma.$queryRaw`SELECT 1`),
      timed(() => this.storage.check()),
      this.prisma.$queryRaw<{ name: string; at: Date | null }[]>`
        SELECT name, max(completed_on) AS at FROM pgboss.job
        WHERE state = 'completed' AND name = ANY(${HEARTBEATS.map((beat) => beat.queue)}::text[])
        GROUP BY name`.catch(() => []),
      this.prisma.$queryRaw<{ n: number }[]>`
        SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database()`.catch(() => null),
      this.prisma.$queryRaw<{ max_connections: string }[]>`SHOW max_connections`.catch(() => null),
    ]);
    const beatAt = new Map(heartbeats.map((row) => [row.name, row.at]));
    const components: HealthComponent[] = [
      // This answer itself is the sample of the API.
      { component: 'API', status: 'OK', lastHeartbeatAt: iso(now), detail: null },
      {
        component: 'DATABASE',
        status: database.ok ? 'OK' : 'DOWN',
        lastHeartbeatAt: database.ok ? iso(now) : null,
        detail: database.ok ? `${database.ms} ms` : database.error,
      },
      {
        component: 'STORAGE',
        status: storage.ok ? 'OK' : 'DOWN',
        lastHeartbeatAt: storage.ok ? iso(now) : null,
        detail: storage.ok ? `${storage.ms} ms` : storage.error,
      },
      ...HEARTBEATS.map(({ component, queue, staleAfterMs }): HealthComponent => {
        const at = beatAt.get(queue) ?? null;
        if (at === null) return { component, status: 'UNKNOWN', lastHeartbeatAt: null, detail: `NEVER_RAN:${queue}` };
        const fresh = now.getTime() - at.getTime() <= staleAfterMs;
        return {
          component,
          status: fresh ? 'OK' : 'DOWN',
          lastHeartbeatAt: iso(at),
          detail: fresh ? null : `STALE:${queue}`,
        };
      }),
      ...NOT_MEASURED.map((component): HealthComponent => ({
        component,
        status: 'UNKNOWN',
        lastHeartbeatAt: null,
        detail: 'NOT_MEASURED',
      })),
    ];
    const maxConnections = Number(limit?.[0]?.max_connections);
    return {
      asOf: iso(now),
      components,
      // Nothing pauses AI work for viewers yet (NFR-PERF); the flag is false because no such switch exists.
      isOverloadProtectionActive: false,
      api: { requestsPerSecond: null, p50Ms: null, p95Ms: null, p99Ms: null, errorRate: null, series: [] },
      database: {
        connectionsUsed: connections?.[0]?.n ?? null,
        connectionsLimit: Number.isInteger(maxConnections) ? maxConnections : null,
        // pg_stat_statements is not installed: no statements to show rather than invented ones.
        slowestQueries: [],
        replicationLagSeconds: null,
        lastBackupAt: null,
      },
      cacheHitRatio: null,
      gpus: [],
    };
  }

  async queues(): Promise<HealthQueues> {
    const [states, dead] = await Promise.all([
      this.prisma.$queryRaw<
        { name: string; waiting: number; running: number; failed: number; oldest: Date | null }[]
      >`
        SELECT name,
               count(*) FILTER (WHERE state IN ('created', 'retry'))::int AS waiting,
               count(*) FILTER (WHERE state = 'active')::int AS running,
               count(*) FILTER (WHERE state = 'failed')::int AS failed,
               min(created_on) FILTER (WHERE state IN ('created', 'retry')) AS oldest
        FROM pgboss.job
        WHERE name NOT LIKE '\\_\\_pgboss%'
        GROUP BY name`,
      this.prisma.deadLetterJob.groupBy({ by: ['queue'], where: { status: 'OPEN' }, _count: { _all: true } }),
    ]);
    const byName = new Map(states.map((row) => [row.name, row]));
    const deadBy = new Map(dead.map((row) => [row.queue, row._count._all]));
    return {
      asOf: iso(this.clock.now()),
      queues: QUEUE_NAMES.map((name) => {
        const row = byName.get(name);
        return {
          name,
          group: groupOf(name),
          // pg-boss has no pause of its own, and the platform has no switch that pauses a queue yet.
          isPaused: false,
          waiting: row?.waiting ?? 0,
          running: row?.running ?? 0,
          failed: row?.failed ?? 0,
          deadLetter: deadBy.get(name) ?? 0,
          oldestWaitingSince: isoOrNull(row?.oldest),
        };
      }),
    };
  }

  async deadLetters(query: DeadLetterQuery): Promise<Page<HealthDeadLetter>> {
    const direction = query.sort === 'createdAt' ? 'asc' : 'desc';
    const where: Prisma.DeadLetterJobWhereInput = {
      AND: [
        { status: query.status },
        query.queue ? { queue: query.queue } : {},
        keysetWhere('createdAt', decodeDateCursor(query.cursor), direction),
      ],
    };
    const rows = await this.prisma.deadLetterJob.findMany({
      where,
      orderBy: [{ createdAt: direction }, { id: direction }],
      take: query.limit + 1,
    });
    const person = await this.people.of(rows.map((row) => row.resolvedById));
    return toPage(rows, query.limit, (row) => [iso(row.createdAt), row.id], (row) => deadLetterOf(row, person));
  }

  /**
   * Queues the job again with its stored payload. The job id comes from the dead letter, so a repeat of the request
   * inserts nothing new; a repeat finds the row closed (409). Handlers are idempotent; the queues of NO_REPLAY are refused.
   */
  async replay(deadLetterId: string, note: string): Promise<HealthDeadLetter> {
    const actor = this.context.user();
    return this.prisma.inTransaction(async (tx) => {
      const row = await this.lock(tx, deadLetterId);
      if (row.status !== 'OPEN') throw new AppError('INVALID_STATE', { currentState: row.status });
      const refused = NO_REPLAY(row.queue);
      if (refused !== null) throw new AppError('INVALID_STATE', { currentState: refused });
      if (!(QUEUE_NAMES as readonly string[]).includes(row.queue)) {
        throw new AppError('INVALID_STATE', { currentState: 'UNKNOWN_QUEUE' });
      }
      const queue = row.queue as QueueName;
      const dedupeKey = `dead-letter:${row.id}`;
      await this.jobs.enqueue(queue, row.payload as unknown as QueuePayloads[typeof queue], { tx, dedupeKey });
      const saved = await tx.deadLetterJob.update({
        where: { id: row.id },
        data: {
          status: 'REPLAYED',
          resolvedAt: this.clock.now(),
          resolvedById: actor.userId,
          resolutionNote: note,
          replayedJobId: this.crypto.derivedId(`job:${queue}:${dedupeKey}`),
        },
      });
      this.audit.record(tx, {
        action: 'system.dead_letter.replay',
        entityType: 'dead_letter_job',
        entityId: row.id,
        before: { status: row.status, queue: row.queue },
        after: { status: 'REPLAYED', replayedJobId: saved.replayedJobId },
        reasonText: note,
      });
      return this.toItem(saved);
    });
  }

  async discard(deadLetterId: string, note: string): Promise<HealthDeadLetter> {
    const actor = this.context.user();
    return this.prisma.inTransaction(async (tx) => {
      const row = await this.lock(tx, deadLetterId);
      if (row.status !== 'OPEN') throw new AppError('INVALID_STATE', { currentState: row.status });
      const saved = await tx.deadLetterJob.update({
        where: { id: row.id },
        data: { status: 'DISCARDED', resolvedAt: this.clock.now(), resolvedById: actor.userId, resolutionNote: note },
      });
      this.audit.record(tx, {
        action: 'system.dead_letter.discard',
        entityType: 'dead_letter_job',
        entityId: row.id,
        before: { status: row.status, queue: row.queue },
        after: { status: 'DISCARDED' },
        reasonText: note,
      });
      return this.toItem(saved);
    });
  }

  private async lock(tx: Tx, id: string): Promise<DeadLetterJob> {
    await tx.$queryRaw`SELECT 1 FROM dead_letter_jobs WHERE id = ${id}::uuid FOR UPDATE`;
    const row = await tx.deadLetterJob.findUnique({ where: { id } });
    if (!row) throw notFound('dead_letter_job');
    return row;
  }

  private async toItem(row: DeadLetterJob): Promise<HealthDeadLetter> {
    return deadLetterOf(row, await this.people.of([row.resolvedById]));
  }
}

function deadLetterOf(row: DeadLetterJob, person: (id: string | null) => PersonRef | null): HealthDeadLetter {
  return {
    id: row.id,
    queue: row.queue,
    entityType: row.entityType,
    entityId: row.entityId,
    attempts: row.attempts,
    errorCode: row.errorCode,
    errorMessage: row.errorMessage,
    status: row.status,
    createdAt: iso(row.createdAt),
    resolvedAt: isoOrNull(row.resolvedAt),
    resolvedBy: person(row.resolvedById),
    resolutionNote: row.resolutionNote,
    replayedJobId: row.replayedJobId,
  };
}

async function timed(
  check: () => Promise<unknown>,
): Promise<{ ok: true; ms: number } | { ok: false; error: string }> {
  const started = performance.now();
  let timer: NodeJS.Timeout | undefined;
  try {
    await Promise.race([
      check(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('No answer in 2 s')), CHECK_TIMEOUT_MS);
      }),
    ]);
    return { ok: true, ms: Math.round(performance.now() - started) };
  } catch (error) {
    // The message of a driver can name hosts or buckets: the screen only learns that the check failed.
    return { ok: false, error: error instanceof Error && error.message === 'No answer in 2 s' ? 'TIMEOUT' : 'UNREACHABLE' };
  } finally {
    clearTimeout(timer);
  }
}
