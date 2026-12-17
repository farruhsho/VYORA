import { SetMetadata, type Logger } from '@nestjs/common';
import type { QueueName, QueuePayloads } from './jobs.registry';

export const JOB_HANDLER_METADATA = 'platform:job-handler';

/** Marks the one class that handles a queue. It must implement `JobHandlerOf<Q>`. */
export const JobHandler = (queue: QueueName): ClassDecorator => SetMetadata(JOB_HANDLER_METADATA, queue);

export interface JobContext {
  readonly jobId: string;
  /** 1 for the first run. */
  readonly attempt: number;
  /** No retry follows when this run fails. */
  readonly isLastAttempt: boolean;
  /** Aborts shortly before the queue gives the job to another worker. */
  readonly signal: AbortSignal;
  readonly logger: Logger;
}

export interface JobHandlerOf<Q extends QueueName> {
  /** Runs at least once, sometimes twice in parallel: claim the row in the database before doing anything. */
  handle(data: QueuePayloads[Q], job: JobContext): Promise<void>;
}

/** Trying again cannot help. The job goes straight to the dead letter queue. */
export class PermanentJobError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'PermanentJobError';
  }
}
