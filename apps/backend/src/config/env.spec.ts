import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { environmentProblems, envSchema, validateEnv } from './env';
import { PROCESS_ROLES, PROCESS_ROLE_SPECS } from './process-role';

const random = () => randomBytes(48).toString('base64url');
const development = {
  DATABASE_URL: 'postgresql://app:app_dev_only@localhost:54329/app_dev?schema=public',
  JWT_ACCESS_SECRET: random(),
  PLAYBACK_TOKEN_SECRET: random(),
  IP_HASH_SECRET: random(),
  CREDENTIALS_MASTER_KEY: randomBytes(32).toString('base64'),
};
const production = {
  ...development,
  NODE_ENV: 'production',
  PROCESS_ROLE: 'api',
  DATABASE_URL: 'postgresql://api:secret@db.internal:5432/app?schema=public',
  PUBLIC_API_URL: 'https://api.example.test',
  PUBLIC_WEB_URL: 'https://example.test',
  PUBLIC_MEDIA_URL: 'https://media.example.test',
  CORS_ORIGINS: 'https://example.test',
  COOKIE_SECURE: 'true',
  TRUSTED_COUNTRY_HEADER: 'CF-IPCountry',
  EMAIL_DRIVER: 'smtp',
  SMTP_URL: 'smtps://user:secret@mail.example.test',
  MALWARE_SCANNER: 'clamd',
  STORAGE_DRIVER: 'r2',
  R2_ACCOUNT_ID: 'a',
  R2_ACCESS_KEY_ID: 'b',
  R2_SECRET_ACCESS_KEY: 'c',
  R2_BUCKET_MASTERS: 'masters',
  R2_BUCKET_MEDIA: 'media',
  R2_BUCKET_PUBLIC: 'public',
  R2_BUCKET_PRIVATE: 'private',
  R2_BUCKET_QUARANTINE: 'quarantine',
};

describe('environment', () => {
  it('starts in development with a database and four keys', () => {
    expect(validateEnv(development)).toMatchObject({
      NODE_ENV: 'development',
      PROCESS_ROLE: 'all',
      PORT: 4000,
    });
  });

  it('treats an empty value as missing', () => {
    expect(
      validateEnv({ ...development, STRIPE_SECRET_KEY: '', DB_POOL_SIZE: '' }).STRIPE_SECRET_KEY,
    ).toBeUndefined();
    expect(() => validateEnv({ ...development, IP_HASH_SECRET: '' })).toThrow(/IP_HASH_SECRET/);
  });

  it('names every problem at once and never prints a value', () => {
    const start = () => validateEnv({ ...development, JWT_ACCESS_SECRET: 'too-short', PORT: 'abc' });
    expect(start).toThrow(/JWT_ACCESS_SECRET/);
    expect(start).toThrow(/PORT/);
    expect(start).not.toThrow(/too-short/);
  });

  it('accepts a complete production environment', () => {
    expect(environmentProblems(validateEnv(production))).toEqual([]);
    expect(validateEnv(production).TRUSTED_COUNTRY_HEADER).toBe('cf-ipcountry');
  });

  it.each([
    ['PROCESS_ROLE', 'all'],
    ['ENABLE_DEV_MOCK_PROVIDERS', 'true'],
    ['ADS_TEST_NETWORK', '1'],
    ['COOKIE_SECURE', 'false'],
    ['EMAIL_DRIVER', 'dev-outbox'],
    ['MALWARE_SCANNER', 'none'],
    ['STORAGE_DRIVER', 'local'],
    ['DEV_COUNTRY_CODE', 'KG'],
    ['TRUSTED_COUNTRY_HEADER', ''],
    ['PUBLIC_WEB_URL', 'http://example.test'],
    ['CORS_ORIGINS', 'http://example.test'],
    ['JWT_ACCESS_SECRET', 'ci-only-test-secret-0123456789abcdefghijklmnop'],
    ['DATABASE_URL', development.DATABASE_URL],
    ['STRIPE_SECRET_KEY', 'sk_' + 'test_x'],
    ['R2_BUCKET_PRIVATE', ''],
    ['CACHE_DRIVER', 'redis'],
  ])('refuses %s=%s in production', (name, value) => {
    expect(() => validateEnv({ ...production, [name]: value })).toThrow(new RegExp(name));
  });

  it('refuses a live key outside production, and one key for two purposes', () => {
    expect(() => validateEnv({ ...development, STRIPE_SECRET_KEY: 'sk_' + 'live_x' })).toThrow(
      /STRIPE_SECRET_KEY/,
    );
    expect(() => validateEnv({ ...development, IP_HASH_SECRET: development.JWT_ACCESS_SECRET })).toThrow(
      /must differ/,
    );
  });

  it('is described completely by .env.example, which works after the keys are filled in', () => {
    const text = readFileSync(resolve(__dirname, '../../.env.example'), 'utf8');
    const example = Object.fromEntries(
      [...text.matchAll(/^([A-Z0-9_]+)=(.*)$/gm)].map(([, name, value]) => [name!, value!]),
    );
    expect(Object.keys(example).sort()).toEqual(Object.keys(envSchema.shape).sort());
    const placeholders = Object.entries(example).filter(([, value]) => value.startsWith('<'));
    expect(placeholders.map(([name]) => name).sort()).toEqual(
      ['CREDENTIALS_MASTER_KEY', 'IP_HASH_SECRET', 'JWT_ACCESS_SECRET', 'PLAYBACK_TOKEN_SECRET'].sort(),
    );
    const { DATABASE_URL: _, ...keys } = development;
    expect(() => validateEnv({ ...example, ...keys })).not.toThrow();
  });
});

describe('process roles', () => {
  it('give every queue one kind of consumer, and the schedule to one process', () => {
    const real = PROCESS_ROLES.filter((role) => role !== 'all').map((role) => PROCESS_ROLE_SPECS[role]);
    expect(real.flatMap(({ consumes }) => consumes).sort()).toEqual([
      'scheduler',
      'worker-ai',
      'worker-media',
    ]);
    expect(real.filter(({ runsCron }) => runsCron)).toHaveLength(1);
    expect(real.filter(({ servesApi }) => servesApi)).toHaveLength(1);
  });
});
