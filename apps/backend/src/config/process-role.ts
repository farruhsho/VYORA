/** What one process of this build does (ARCHITECTURE section 2). All roles load the same modules. */
export const PROCESS_ROLES = ['api', 'scheduler', 'worker-media', 'worker-ai', 'all'] as const;
export type ProcessRole = (typeof PROCESS_ROLES)[number];
/** Roles that consume queues. `all` consumes everything and is refused in production. */
export type ConsumerRole = 'scheduler' | 'worker-media' | 'worker-ai';

export interface ProcessRoleSpec {
  /** False: only the health routes answer. */
  readonly servesApi: boolean;
  readonly consumes: readonly ConsumerRole[];
  readonly runsCron: boolean;
  /** Runs pg-boss maintenance (expired jobs, archive). */
  readonly supervisesJobs: boolean;
  readonly prismaPool: number;
  readonly jobsPool: number;
  readonly statementTimeoutMs: number;
}

export const PROCESS_ROLE_SPECS: Readonly<Record<ProcessRole, ProcessRoleSpec>> = {
  api: {
    servesApi: true,
    consumes: [],
    runsCron: false,
    supervisesJobs: false,
    prismaPool: 15,
    jobsPool: 2,
    statementTimeoutMs: 5_000,
  },
  scheduler: {
    servesApi: false,
    consumes: ['scheduler'],
    runsCron: true,
    supervisesJobs: true,
    prismaPool: 10,
    jobsPool: 5,
    statementTimeoutMs: 60_000,
  },
  'worker-media': {
    servesApi: false,
    consumes: ['worker-media'],
    runsCron: false,
    supervisesJobs: false,
    prismaPool: 5,
    jobsPool: 3,
    statementTimeoutMs: 60_000,
  },
  'worker-ai': {
    servesApi: false,
    consumes: ['worker-ai'],
    runsCron: false,
    supervisesJobs: false,
    prismaPool: 8,
    jobsPool: 4,
    statementTimeoutMs: 60_000,
  },
  all: {
    servesApi: true,
    consumes: ['scheduler', 'worker-media', 'worker-ai'],
    runsCron: true,
    supervisesJobs: true,
    prismaPool: 10,
    jobsPool: 4,
    statementTimeoutMs: 60_000,
  },
};
