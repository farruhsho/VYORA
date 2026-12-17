import PgBoss from 'pg-boss';
import {
  CRON,
  DEAD_LETTER_QUEUE,
  QUEUES,
  QUEUE_NAMES,
  type JobEnvelope,
  type QueueName,
} from './jobs.registry';

export const BOSS_SCHEMA = 'pgboss';
/** Jobs that nobody consumed are dropped after this time. Long enough for a long weekend outage. */
const RETENTION_MINUTES = 14 * 24 * 60;

/** DATABASE_URL without the parameters that only Prisma understands. */
export function bossConnectionString(databaseUrl: string): string {
  const url = new URL(databaseUrl);
  for (const name of ['connection_limit', 'pool_timeout', 'schema', 'pgbouncer', 'statement_cache_size']) {
    url.searchParams.delete(name);
  }
  return url.toString();
}

const queueOptions = (name: QueueName): PgBoss.Queue => {
  const spec = QUEUES[name];
  return {
    name,
    policy: spec.policy,
    retryLimit: spec.retries,
    retryDelay: spec.backoffSeconds,
    retryBackoff: true,
    expireInSeconds: spec.timeoutSeconds,
    retentionMinutes: RETENTION_MINUTES,
    ...(name === DEAD_LETTER_QUEUE ? {} : { deadLetter: DEAD_LETTER_QUEUE }),
  };
};

/** Installs or upgrades pg-boss and creates every queue. Safe to repeat; runs at deploy as `npm run jobs:ensure`. */
export async function ensureQueues(databaseUrl: string): Promise<number> {
  const boss = new PgBoss({
    connectionString: bossConnectionString(databaseUrl),
    schema: BOSS_SCHEMA,
    max: 1,
    supervise: false,
    schedule: false,
    migrate: true,
  });
  boss.on('error', () => undefined);
  await boss.start();
  try {
    const existing = new Set((await boss.getQueues()).map((queue) => queue.name));
    // The dead letter queue first: the others refer to it.
    const names: QueueName[] = [
      DEAD_LETTER_QUEUE,
      ...QUEUE_NAMES.filter((name) => name !== DEAD_LETTER_QUEUE),
    ];
    for (const name of names) {
      const options = queueOptions(name);
      if (existing.has(name)) await boss.updateQueue(name, options);
      else await boss.createQueue(name, options);
    }
    return names.length;
  } finally {
    await boss.stop({ graceful: false });
  }
}

/** Makes the stored schedules equal to the registry. */
export async function syncSchedules(boss: PgBoss): Promise<void> {
  const wanted = Object.entries(CRON) as [QueueName, string][];
  const stored = await boss.getSchedules();
  for (const { name } of stored) {
    if (!(name in CRON)) await boss.unschedule(name);
  }
  for (const [name, cron] of wanted) {
    const envelope: JobEnvelope = { v: 1, queue: name, jobId: null, requestId: null, data: {} };
    await boss.schedule(name, cron, envelope, { tz: 'UTC', priority: 9 - QUEUES[name].priority });
  }
}
