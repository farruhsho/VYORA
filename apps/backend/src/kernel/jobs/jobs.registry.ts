import type { ConsumerRole } from '../../config/process-role';

/**
 * The single definition of every queue (ARCHITECTURE section 19): payload, consumer role, limits, retries. A payload
 * carries ids only, never personal data or secrets, because failed jobs are kept for staff to read.
 */
export interface QueuePayloads {
  'events.handle': { eventId: string; name: string; subscriberId: string; payload: Record<string, unknown> };
  'webhooks.process': { webhookEventId: string };
  'mail.send': { emailId: string };
  'notifications.deliver': { deliveryId: string };
  'notifications.fan-out': { sourceId: string; page: number };
  'wallet.removal-refund': { episodeId: string; page: number };
  'billing.sync': { store: string; transactionId: string };
  'billing.checkout-poll': { checkoutSessionId: string };
  'billing.renew': { subscriptionId: string };
  'billing.refund': { refundId: string };
  'billing.receipt': { receiptId: string };
  'ads.verify': { adSessionId: string };
  'finance.import': { importId: string };
  'admin.export': { exportId: string };
  'search.reindex': { seriesId: string };
  'seo.refresh': { entityType: string; key: string };
  'marketing.publish': { variantId: string; slot: string };
  'users.export': { requestId: string };
  'users.erase': { requestId: string };
  'media.scan': { assetId: string };
  'media.render': { renderJobId: string };
  'media.purge': { assetId: string };
  'ai.dispatch': { generationJobId: string };
  /** `cancel`: only asks the seller to stop, beside the checks that are already planned. It plans no check itself. */
  'ai.poll': { attemptId: string; poll: number; cancel?: true };
  /** `tries`: how often the file of a paid take could not be brought in so far. */
  'ai.import': { attemptId: string; tries?: number };
  'ai.reconcile': { attemptId: string };
  'studio.stage': { stageRunId: string };
  'localization.step': { localizationJobId: string };
  'system.dead-letter': DeadLetterPayload;
  // Cron tasks
  'catalog.publish-due': EmptyPayload;
  'notifications.schedule-due': EmptyPayload;
  'marketing.schedule-due': EmptyPayload;
  'billing.checkout-due': EmptyPayload;
  'wallet.expire-lots': EmptyPayload;
  'access.expire-entitlements': EmptyPayload;
  'ads.expire-attempts': EmptyPayload;
  'rights.expire': EmptyPayload;
  'ai.sweep': EmptyPayload;
  'media.sweep': EmptyPayload;
  'billing.renew-due': EmptyPayload;
  'admin.report-schedules': EmptyPayload;
  'wallet.reconcile': EmptyPayload;
  'ai.model-stats': EmptyPayload;
  'analytics.rollup': EmptyPayload;
  'discovery.counters': EmptyPayload;
  'wallet.reconcile-full': EmptyPayload;
  'audit.verify-chain': EmptyPayload;
  'billing.reconcile': EmptyPayload;
  'ai.costs-reconcile': EmptyPayload;
  'ads.revenue-import': EmptyPayload;
  'ads.counter-check': EmptyPayload;
  'finance.settlements-due': EmptyPayload;
  'retention.purge': EmptyPayload;
  'rights.warn': EmptyPayload;
  'users.delete-due': EmptyPayload;
  'users.lift-suspensions': EmptyPayload;
  'seo.performance-import': EmptyPayload;
}
export type QueueName = keyof QueuePayloads;
export type EmptyPayload = Record<string, never>;

export interface DeadLetterPayload {
  queue: string;
  jobId: string;
  data: unknown;
  attempts: number;
  errorCode: string | null;
  errorMessage: string | null;
}

export interface QueueSpec {
  readonly role: ConsumerRole;
  readonly concurrency: number;
  /** 0 = first, 9 = last. The caller may override it per job. */
  readonly priority: number;
  readonly timeoutSeconds: number;
  readonly retries: number;
  /** Delay before the first retry. Later ones grow exponentially. */
  readonly backoffSeconds: number;
  /** `short`: one waiting job per singleton key. `singleton`: one running job per singleton key. */
  readonly policy: 'standard' | 'short' | 'singleton';
  /** How often a worker looks for work. */
  readonly pollSeconds: number;
}

const queue = (
  role: ConsumerRole,
  concurrency: number,
  priority: number,
  timeoutSeconds: number,
  retries: number,
  extra: Partial<Pick<QueueSpec, 'backoffSeconds' | 'policy' | 'pollSeconds'>> = {},
): QueueSpec => ({
  role,
  concurrency,
  priority,
  timeoutSeconds,
  retries,
  backoffSeconds: extra.backoffSeconds ?? 30,
  policy: extra.policy ?? 'standard',
  pollSeconds: extra.pollSeconds ?? (priority <= 1 ? 1 : 3),
});

/** A task that the clock starts: one waiting run, one worker. */
const cronTask = (role: ConsumerRole, extra: Partial<QueueSpec> = {}): QueueSpec => ({
  ...queue(role, 1, 5, 300, 3, { policy: 'short', pollSeconds: 10 }),
  ...extra,
});

const MIN = 60;

export const QUEUES: { readonly [Q in QueueName]: QueueSpec } = {
  'events.handle': queue('scheduler', 10, 2, 60, 8, { backoffSeconds: 10 }),
  'webhooks.process': queue('scheduler', 5, 0, 60, 8, { backoffSeconds: 15 }),
  'mail.send': queue('scheduler', 3, 1, 60, 5),
  'notifications.deliver': queue('scheduler', 5, 4, 60, 5),
  'notifications.fan-out': queue('scheduler', 1, 5, 5 * MIN, 3),
  'wallet.removal-refund': queue('scheduler', 1, 2, 5 * MIN, 8),
  'billing.sync': queue('scheduler', 3, 1, 60, 8, { policy: 'short' }),
  'billing.checkout-poll': queue('scheduler', 3, 1, 60, 5, { policy: 'short' }),
  // No retry: the next cron run checks the state at the provider before it charges again.
  'billing.renew': queue('scheduler', 2, 1, 2 * MIN, 0, { policy: 'singleton' }),
  // Every run asks for the state of our reference first, so a retry never sends the same refund twice (BR-726).
  'billing.refund': queue('scheduler', 2, 1, 2 * MIN, 8, { policy: 'singleton', backoffSeconds: 60 }),
  'billing.receipt': queue('scheduler', 2, 4, 60, 8, { backoffSeconds: 60 }),
  'ads.verify': queue('scheduler', 3, 1, 60, 5, { backoffSeconds: 10 }),
  'finance.import': queue('scheduler', 1, 5, 10 * MIN, 3),
  'admin.export': queue('scheduler', 1, 5, 15 * MIN, 3),
  'search.reindex': queue('scheduler', 2, 6, 60, 5, { policy: 'short' }),
  'seo.refresh': queue('scheduler', 2, 6, 60, 5, { policy: 'short' }),
  // No retry: a lost answer after posting must not create a second post.
  'marketing.publish': queue('scheduler', 2, 4, 5 * MIN, 0),
  'users.export': queue('scheduler', 1, 6, 15 * MIN, 5),
  'users.erase': queue('scheduler', 1, 6, 15 * MIN, 5),
  'media.scan': queue('worker-media', 2, 1, 10 * MIN, 3),
  // No retry here: `render_jobs.max_attempts` decides, and every attempt is a new job.
  'media.render': queue('worker-media', 1, 5, 60 * MIN, 0),
  'media.purge': queue('worker-media', 1, 0, 5 * MIN, 8),
  'ai.dispatch': queue('worker-ai', 4, 3, 10 * MIN, 3, { policy: 'short' }),
  'ai.poll': queue('worker-ai', 8, 3, 60, 3),
  'ai.import': queue('worker-ai', 2, 2, 10 * MIN, 5),
  'ai.reconcile': queue('worker-ai', 1, 5, 60, 5, { policy: 'short' }),
  // Copies a take and cuts its last frame before it orders the next one.
  'studio.stage': queue('worker-ai', 4, 3, 5 * MIN, 5, { policy: 'singleton' }),
  'localization.step': queue('worker-ai', 4, 4, 60, 5, { policy: 'singleton' }),
  'system.dead-letter': queue('scheduler', 1, 1, 60, 10),

  'catalog.publish-due': cronTask('scheduler', {
    priority: 0,
    timeoutSeconds: 2 * MIN,
    retries: 5,
    pollSeconds: 2,
  }),
  'notifications.schedule-due': cronTask('scheduler', { pollSeconds: 5 }),
  'marketing.schedule-due': cronTask('scheduler', { pollSeconds: 5 }),
  'billing.checkout-due': cronTask('scheduler', { pollSeconds: 5 }),
  'wallet.expire-lots': cronTask('scheduler'),
  'access.expire-entitlements': cronTask('scheduler'),
  'ads.expire-attempts': cronTask('scheduler'),
  'rights.expire': cronTask('scheduler'),
  'ai.sweep': cronTask('worker-ai'),
  'media.sweep': cronTask('worker-media'),
  'billing.renew-due': cronTask('scheduler'),
  'admin.report-schedules': cronTask('scheduler'),
  'wallet.reconcile': cronTask('scheduler'),
  'ai.model-stats': cronTask('worker-ai'),
  'analytics.rollup': cronTask('scheduler', { timeoutSeconds: 15 * MIN }),
  'discovery.counters': cronTask('scheduler'),
  'wallet.reconcile-full': cronTask('scheduler', { timeoutSeconds: 30 * MIN }),
  'audit.verify-chain': cronTask('scheduler', { timeoutSeconds: 30 * MIN }),
  'billing.reconcile': cronTask('scheduler', { timeoutSeconds: 30 * MIN }),
  'ai.costs-reconcile': cronTask('worker-ai', { timeoutSeconds: 15 * MIN }),
  'ads.revenue-import': cronTask('scheduler', { timeoutSeconds: 15 * MIN }),
  'ads.counter-check': cronTask('scheduler'),
  'finance.settlements-due': cronTask('scheduler'),
  'retention.purge': cronTask('scheduler', { timeoutSeconds: 30 * MIN }),
  'rights.warn': cronTask('scheduler'),
  'users.delete-due': cronTask('scheduler'),
  'users.lift-suspensions': cronTask('scheduler'),
  'seo.performance-import': cronTask('scheduler', { timeoutSeconds: 15 * MIN }),
};

export const QUEUE_NAMES = Object.keys(QUEUES) as QueueName[];
export const DEAD_LETTER_QUEUE = 'system.dead-letter' satisfies QueueName;

/** Start times in UTC. Daily tasks are spread over the night so that they do not compete for the database. */
export const CRON: Partial<Record<QueueName, string>> = {
  'catalog.publish-due': '* * * * *',
  'notifications.schedule-due': '* * * * *',
  'marketing.schedule-due': '* * * * *',
  'billing.checkout-due': '* * * * *',
  'wallet.expire-lots': '*/5 * * * *',
  'access.expire-entitlements': '*/5 * * * *',
  'ads.expire-attempts': '*/5 * * * *',
  'rights.expire': '*/5 * * * *',
  'users.lift-suspensions': '*/5 * * * *',
  'ai.sweep': '*/5 * * * *',
  'media.sweep': '*/5 * * * *',
  'billing.renew-due': '5 * * * *',
  'admin.report-schedules': '10 * * * *',
  'wallet.reconcile': '15 * * * *',
  'ai.model-stats': '20 * * * *',
  'analytics.rollup': '25 * * * *',
  'discovery.counters': '35 * * * *',
  'wallet.reconcile-full': '0 1 * * *',
  'audit.verify-chain': '20 1 * * *',
  'billing.reconcile': '40 1 * * *',
  'ai.costs-reconcile': '0 2 * * *',
  'ads.revenue-import': '20 2 * * *',
  'ads.counter-check': '40 2 * * *',
  'finance.settlements-due': '0 3 * * *',
  'retention.purge': '20 3 * * *',
  'rights.warn': '40 3 * * *',
  'users.delete-due': '0 4 * * *',
  'seo.performance-import': '20 4 * * *',
};

/** What every job stores: the original queue and id survive the move to the dead letter queue. */
export interface JobEnvelope<T = unknown> {
  v: 1;
  queue: string;
  jobId: string | null;
  requestId: string | null;
  data: T;
  /** Only when a job went to the dead letter queue without using its retries. */
  error?: { code: string; message: string; attempts: number };
}
