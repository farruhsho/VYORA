import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from './env';
import { PROCESS_ROLE_SPECS, type ProcessRole, type ProcessRoleSpec } from './process-role';

/** Typed accessor over the validated environment. Inject this instead of ConfigService. */
@Injectable()
export class AppConfig {
  constructor(private readonly config: ConfigService<Env, true>) {}

  get<K extends keyof Env>(key: K): Env[K] {
    const value = this.config.get(key, { infer: true }) as Env[K] | '';
    // validateEnv drops empty values ("not set"), but ConfigService then falls back to the raw process.env value, which
    // is still ''. Docker Compose sets every optional variable this way (`${VAR:-}`), so '' must read as not set too.
    // Otherwise DEV_COUNTRY_CODE='' became a country '' and every sign-in failed on a database check (K-020).
    return (value === '' ? undefined : value) as Env[K];
  }

  get isProduction(): boolean {
    return this.get('NODE_ENV') === 'production';
  }

  get isTest(): boolean {
    return this.get('NODE_ENV') === 'test';
  }

  get devMocksEnabled(): boolean {
    return !this.isProduction && this.get('ENABLE_DEV_MOCK_PROVIDERS');
  }

  /** The TEST ad network of a development stand (TEST_WEB). Never in production, whatever the environment says. */
  get adsTestNetworkEnabled(): boolean {
    return !this.isProduction && this.get('ADS_TEST_NETWORK') === true;
  }

  get processRole(): ProcessRole {
    return this.get('PROCESS_ROLE');
  }

  get role(): ProcessRoleSpec {
    return PROCESS_ROLE_SPECS[this.processRole];
  }

  get prismaPoolSize(): number {
    return this.get('DB_POOL_SIZE') ?? this.role.prismaPool;
  }

  get jobsPoolSize(): number {
    return this.get('JOBS_DB_POOL_SIZE') ?? this.role.jobsPool;
  }

  /** DATABASE_URL with the pool size and `statement_timeout` of this process. */
  databaseUrl(base: string = this.get('DATABASE_URL')): string {
    const url = new URL(base);
    url.searchParams.set('connection_limit', String(this.prismaPoolSize));
    if (!url.searchParams.has('pool_timeout')) url.searchParams.set('pool_timeout', '10');
    if (!url.searchParams.has('options')) {
      url.searchParams.set('options', `-c statement_timeout=${this.role.statementTimeoutMs}`);
    }
    return url.toString();
  }
}
