import { createHash, randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * Environment of one test file. Runs before the file imports the application, because the configuration is read then.
 * Every file gets a database and a storage directory of its own. Secrets are derived, so nothing real is needed.
 */
const secret = (name: string) => createHash('sha256').update(`harness:${name}`).digest();
const suite = `app_s_${process.env.APP_TEST_RUN ?? 'solo'}_${randomUUID().slice(0, 8)}_test`;
const server = new URL(
  process.env.DATABASE_URL ?? 'postgresql://app:app_dev_only@localhost:54329/app_test?schema=public',
);
server.pathname = `/${suite}`;

Object.assign(process.env, {
  NODE_ENV: 'test',
  PROCESS_ROLE: 'all',
  LOG_LEVEL: process.env.TEST_LOG_LEVEL ?? 'silent',
  DATABASE_URL: server.toString(),
  DB_POOL_SIZE: '12',
  JOBS_DB_POOL_SIZE: '2',
  JWT_ACCESS_SECRET: secret('access').toString('hex'),
  PLAYBACK_TOKEN_SECRET: secret('playback').toString('hex'),
  IP_HASH_SECRET: secret('ip').toString('hex'),
  WEB_SERVER_TOKEN: secret('web-server').toString('hex'),
  CREDENTIALS_MASTER_KEY: secret('master').toString('base64'),
  COOKIE_SECURE: 'false',
  PUBLIC_WEB_URL: 'http://web.test',
  CORS_ORIGINS: 'http://web.test',
  TRUSTED_COUNTRY_HEADER: 'x-test-country',
  STORAGE_DRIVER: 'local',
  STORAGE_LOCAL_DIR: join(tmpdir(), suite),
  EMAIL_DRIVER: 'dev-outbox',
  MALWARE_SCANNER: 'none',
  ENABLE_DEV_MOCK_PROVIDERS: 'false',
  // Set by a file that tests it (test-ad-network.fixture-spec.ts); the files after it in the same worker start without it.
  ADS_TEST_NETWORK: 'false',
  THROTTLE_LIMIT: '100000',
});
// A test must never reach a real service by accident.
for (const name of [
  'DATABASE_REPLICA_URL',
  'REDIS_URL',
  'SENTRY_DSN',
  'OTEL_EXPORTER_OTLP_ENDPOINT',
  'SMTP_URL',
]) {
  delete process.env[name];
}
for (const name of Object.keys(process.env)) {
  if (/^(STRIPE|GOOGLE|APPLE|R2|CLOUDFLARE|ANTHROPIC|COMFYUI|CHARACTER_ENGINE)_/.test(name))
    delete process.env[name];
}
