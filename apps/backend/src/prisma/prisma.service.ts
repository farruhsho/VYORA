import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { setTimeout as sleep } from 'node:timers/promises';
import { AppConfig } from '../config/app-config.service';
import { isRetryable } from './sqlstate';

export type Tx = Prisma.TransactionClient;

interface TransactionHooks {
  beforeCommit: (() => Promise<void>)[];
  afterCommit: (() => void | Promise<void>)[];
}

const MAX_ATTEMPTS = 4;

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit {
  private readonly logger = new Logger(PrismaService.name);
  private readonly hooks = new WeakMap<object, TransactionHooks>();
  private readonly replicaClient: PrismaClient | null;

  constructor(config: AppConfig) {
    super({ datasourceUrl: config.databaseUrl() });
    const replicaUrl = config.get('DATABASE_REPLICA_URL');
    this.replicaClient = replicaUrl
      ? new PrismaClient({ datasourceUrl: config.databaseUrl(replicaUrl) })
      : null;
  }

  /** Read replica when configured, otherwise the primary. Never used by access, wallet, auth or billing. */
  get replica(): PrismaClient {
    return this.replicaClient ?? this;
  }

  async onModuleInit(): Promise<void> {
    await this.$connect();
    await this.replicaClient?.$connect();
    const [row] = await this.$queryRaw<
      { encoding: string }[]
    >`SELECT current_setting('server_encoding') AS encoding`;
    if (row?.encoding !== 'UTF8') {
      throw new Error(
        `The database encoding is ${row?.encoding}, it must be UTF8. Create it with "npm run db:create"`,
      );
    }
  }

  /** Called by the shutdown sequence of the kernel, after the last request and job. */
  async close(): Promise<void> {
    await this.replicaClient?.$disconnect();
    await this.$disconnect();
  }

  /**
   * READ COMMITTED transaction. Serialization failures and deadlocks run `fn` again, up to 3 times, so `fn` must touch
   * only the database: no network, no mail, no job outside `tx`.
   */
  async inTransaction<T>(fn: (tx: Tx) => Promise<T>, opts: { timeoutMs?: number } = {}): Promise<T> {
    for (let attempt = 1; ; attempt++) {
      const hooks: TransactionHooks = { beforeCommit: [], afterCommit: [] };
      let result: T;
      try {
        result = await this.$transaction(
          async (tx) => {
            this.hooks.set(tx, hooks);
            const value = await fn(tx);
            // Last statements of the transaction: the audit trigger holds a global lock until commit.
            for (const hook of hooks.beforeCommit) await hook();
            return value;
          },
          {
            isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
            timeout: opts.timeoutMs ?? 15_000,
            maxWait: 5_000,
          },
        );
      } catch (error) {
        if (attempt >= MAX_ATTEMPTS || !isRetryable(error)) throw error;
        this.logger.warn(`Transaction attempt ${attempt} failed with a serialization error, trying again`);
        await sleep(attempt * 20 + Math.random() * 50);
        continue;
      }
      for (const hook of hooks.afterCommit) {
        try {
          await hook();
        } catch (error) {
          this.logger.error({ err: error }, 'A hook after commit failed; the transaction stays committed');
        }
      }
      return result;
    }
  }

  /** Runs `hook` as one of the last statements before commit. Only for transactions of `inTransaction`. */
  beforeCommit(tx: Tx, hook: () => Promise<void>): void {
    this.hooksOf(tx).beforeCommit.push(hook);
  }

  /** Runs `hook` after a successful commit, for example to drop cache entries. A failure there changes nothing. */
  afterCommit(tx: Tx, hook: () => void | Promise<void>): void {
    this.hooksOf(tx).afterCommit.push(hook);
  }

  private hooksOf(tx: Tx): TransactionHooks {
    const hooks = this.hooks.get(tx);
    if (!hooks) throw new Error('This transaction was not started by PrismaService.inTransaction');
    return hooks;
  }
}
