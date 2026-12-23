import { z } from 'zod';
import { PROCESS_ROLES } from './process-role';

/**
 * Environment configuration, validated at start (ARCHITECTURE section 22.1). Business values are settings, never
 * environment variables. A missing optional group makes its adapter report AWAITING_CONFIGURATION (D-007).
 */

const bool = z.enum(['true', 'false', '1', '0']).transform((value) => value === 'true' || value === '1');
const positiveInt = z.coerce.number().int().positive();
const key32 = (name: string) =>
  z
    .string()
    .refine((value) => Buffer.from(value, 'base64').length === 32, `${name} must be 32 bytes in base64`);
/** Comma-separated list. */
const list = (defaultValue = '') =>
  z
    .string()
    .default(defaultValue)
    .transform((value) =>
      value
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean),
    );

export const envSchema = z.object({
  // Process
  NODE_ENV: z.enum(['development', 'test', 'staging', 'production']).default('development'),
  PROCESS_ROLE: z.enum(PROCESS_ROLES).default('all'),
  PORT: positiveInt.default(4000),
  APP_ENV_LABEL: z.string().default('local'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  /** Connections of this process. Defaults come from the process role. */
  DB_POOL_SIZE: positiveInt.max(100).optional(),
  JOBS_DB_POOL_SIZE: positiveInt.max(50).optional(),

  // URLs
  PUBLIC_API_URL: z.url().default('http://localhost:4000'),
  PUBLIC_WEB_URL: z.url().default('http://localhost:3000'),
  PUBLIC_MEDIA_URL: z.url().default('http://localhost:4000/media'),
  CORS_ORIGINS: list('http://localhost:3000'),

  // Database and cache
  DATABASE_URL: z.string().min(1),
  DATABASE_REPLICA_URL: z.string().optional(),
  CACHE_DRIVER: z.enum(['memory', 'redis']).default('memory'),
  REDIS_URL: z.string().optional(),

  // Sessions
  JWT_ACCESS_SECRET: z.string().min(32),
  JWT_ACCESS_TTL_SECONDS: positiveInt.max(3600).default(900),
  REFRESH_TOKEN_TTL_DAYS: positiveInt.max(365).default(30),
  COOKIE_DOMAIN: z.string().optional(),
  COOKIE_SECURE: bool.default(false),
  GOOGLE_OAUTH_CLIENT_IDS: list(),
  APPLE_SIGN_IN_CLIENT_IDS: list(),

  // Keys. The master key seals provider credentials and TOTP seeds (AES-256-GCM).
  CREDENTIALS_MASTER_KEY: key32('CREDENTIALS_MASTER_KEY'),
  CREDENTIALS_MASTER_KEY_PREVIOUS: key32('CREDENTIALS_MASTER_KEY_PREVIOUS').optional(),
  /** Version number of CREDENTIALS_MASTER_KEY. The previous key has this number minus one. */
  CREDENTIALS_MASTER_KEY_VERSION: positiveInt.default(1),
  PLAYBACK_TOKEN_SECRET: z.string().min(32),
  PLAYBACK_TOKEN_SECRET_PREVIOUS: z.string().min(32).optional(),
  PLAYBACK_TOKEN_TTL_SECONDS: positiveInt.max(600).default(600),
  /** Keys the HMAC of IP addresses. Changing it only separates old hashes from new ones. */
  IP_HASH_SECRET: z.string().min(32),

  // Edge
  /** Header with the country of the client, set by the edge, for example `cf-ipcountry`. */
  TRUSTED_COUNTRY_HEADER: z.string().toLowerCase().optional(),
  /** Shared with the web server, which renders public pages for everybody from one address (section 20.2). */
  WEB_SERVER_TOKEN: z.string().min(32).optional(),
  DEV_COUNTRY_CODE: z
    .string()
    .regex(/^[A-Z]{2}$/)
    .optional(),

  // Storage and streaming
  STORAGE_DRIVER: z.enum(['local', 'r2']).default('local'),
  STORAGE_LOCAL_DIR: z.string().default('../../storage'),
  STREAM_DRIVER: z.enum(['local-hls', 'r2-hls', 'cloudflare-stream']).default('local-hls'),
  R2_ACCOUNT_ID: z.string().optional(),
  R2_ACCESS_KEY_ID: z.string().optional(),
  R2_SECRET_ACCESS_KEY: z.string().optional(),
  R2_BUCKET_MASTERS: z.string().optional(),
  R2_BUCKET_MEDIA: z.string().optional(),
  R2_BUCKET_PUBLIC: z.string().optional(),
  R2_BUCKET_PRIVATE: z.string().optional(),
  R2_BUCKET_QUARANTINE: z.string().optional(),
  CLOUDFLARE_ACCOUNT_ID: z.string().optional(),
  CLOUDFLARE_STREAM_API_TOKEN: z.string().optional(),
  CLOUDFLARE_STREAM_SIGNING_KEY_ID: z.string().optional(),
  CLOUDFLARE_STREAM_SIGNING_KEY_PEM: z.string().optional(),
  CLOUDFLARE_STREAM_WEBHOOK_SECRET: z.string().optional(),

  // Media tools
  FFMPEG_PATH: z.string().default('ffmpeg'),
  FFPROBE_PATH: z.string().default('ffprobe'),
  MALWARE_SCANNER: z.enum(['none', 'clamd']).default('none'),
  CLAMD_HOST: z.string().default('127.0.0.1'),
  CLAMD_PORT: positiveInt.default(3310),

  // Email
  EMAIL_DRIVER: z.enum(['dev-outbox', 'smtp']).default('dev-outbox'),
  EMAIL_FROM: z.string().default('no-reply@app.local'),
  SMTP_URL: z.string().optional(),

  // Payments. Fallback for a first start: the admin panel stores them sealed (IntegrationVault).
  STRIPE_SECRET_KEY: z.string().optional(),
  STRIPE_WEBHOOK_SECRET: z.string().optional(),
  GOOGLE_PLAY_PACKAGE_NAME: z.string().optional(),
  GOOGLE_PLAY_SERVICE_ACCOUNT_JSON: z.string().optional(),
  GOOGLE_PLAY_RTDN_AUDIENCE: z.string().optional(),
  GOOGLE_PLAY_RTDN_SERVICE_ACCOUNT: z.string().optional(),
  APPLE_BUNDLE_ID: z.string().optional(),
  APPLE_APP_APPLE_ID: z.string().optional(),
  APPLE_ISSUER_ID: z.string().optional(),
  APPLE_KEY_ID: z.string().optional(),
  APPLE_PRIVATE_KEY_PEM: z.string().optional(),
  APPLE_ENVIRONMENT: z.enum(['Sandbox', 'Production']).default('Sandbox'),

  // Ads
  ADS_SSV_ENABLED: bool.default(true),
  /**
   * Development stands only: the TEST ad network of this server (TEST_WEB), whose ad the server proves itself, so a stand
   * without an ad account can walk the whole rewarded unlock. Refused in production here and ignored there by the code.
   */
  ADS_TEST_NETWORK: bool.default(false),

  // AI
  ANTHROPIC_API_KEY: z.string().optional(),
  ENABLE_DEV_MOCK_PROVIDERS: bool.default(false),
  COMFYUI_URL: z.url().optional(),
  /** Shared GPU lock file of the local lab (production/dastovia_production/adapters/gpu_lock.py). Local ComfyUI only. */
  COMFYUI_GPU_LOCK_PATH: z.string().min(1).optional(),
  CHARACTER_ENGINE_URL: z.url().optional(),

  // Limit over all routes, per person or guest; per IP address for unknown callers
  THROTTLE_TTL_MS: positiveInt.default(60_000),
  THROTTLE_LIMIT: positiveInt.default(600),

  // Telemetry
  SENTRY_DSN: z.string().optional(),
  OTEL_EXPORTER_OTLP_ENDPOINT: z.url().optional(),
});

export type Env = z.infer<typeof envSchema>;

/** Secrets of the example file, the tests and this repository. They must never protect real data. */
const DEVELOPMENT_SECRET = /generate|change[-_]?me|example|dev[-_]?only|development|test[-_]?secret/i;

/** Text of a live credential outside production, or of a test one inside it (BR-806). */
const LIVE_KEYS: readonly (readonly [keyof Env, RegExp])[] = [['STRIPE_SECRET_KEY', /^(sk|rk)_live_/]];
const TEST_KEYS: readonly (readonly [keyof Env, RegExp])[] = [['STRIPE_SECRET_KEY', /^(sk|rk)_test_/]];

/** Problems that a schema cannot express. Empty = fine. */
export function environmentProblems(env: Env): string[] {
  const problems: string[] = [];
  const production = env.NODE_ENV === 'production';
  const refuse = (condition: boolean, message: string) => {
    if (condition) problems.push(message);
  };

  refuse(env.CACHE_DRIVER === 'redis', 'CACHE_DRIVER=redis is not implemented yet (D-004): use memory');
  refuse(env.EMAIL_DRIVER === 'smtp' && !env.SMTP_URL, 'EMAIL_DRIVER=smtp needs SMTP_URL');
  if (env.STORAGE_DRIVER === 'r2') {
    const required = [
      'R2_ACCOUNT_ID',
      'R2_ACCESS_KEY_ID',
      'R2_SECRET_ACCESS_KEY',
      'R2_BUCKET_MASTERS',
      'R2_BUCKET_MEDIA',
      'R2_BUCKET_PUBLIC',
      'R2_BUCKET_PRIVATE',
      'R2_BUCKET_QUARANTINE',
    ] as const;
    for (const name of required) refuse(!env[name], `STORAGE_DRIVER=r2 needs ${name}`);
  }
  const secrets = [
    env.JWT_ACCESS_SECRET,
    env.PLAYBACK_TOKEN_SECRET,
    env.IP_HASH_SECRET,
    ...(env.WEB_SERVER_TOKEN === undefined ? [] : [env.WEB_SERVER_TOKEN]),
  ];
  refuse(
    new Set(secrets).size !== secrets.length,
    'JWT_ACCESS_SECRET, PLAYBACK_TOKEN_SECRET, IP_HASH_SECRET and WEB_SERVER_TOKEN must differ',
  );
  for (const [name, pattern] of production ? TEST_KEYS : LIVE_KEYS) {
    const value = env[name];
    refuse(
      typeof value === 'string' && pattern.test(value),
      `${name}: a ${production ? 'test' : 'live'} credential is not allowed with NODE_ENV=${env.NODE_ENV}`,
    );
  }

  if (!production) return problems;
  refuse(env.PROCESS_ROLE === 'all', 'PROCESS_ROLE=all is for development only');
  refuse(env.ENABLE_DEV_MOCK_PROVIDERS, 'ENABLE_DEV_MOCK_PROVIDERS must be off');
  refuse(env.ADS_TEST_NETWORK, 'ADS_TEST_NETWORK must be off: the test ad network opens content without a real ad');
  refuse(!env.COOKIE_SECURE, 'COOKIE_SECURE must be true');
  refuse(env.EMAIL_DRIVER === 'dev-outbox', 'EMAIL_DRIVER=dev-outbox stores mails with links: use smtp');
  refuse(env.MALWARE_SCANNER === 'none', 'MALWARE_SCANNER=none is for development only');
  refuse(env.STORAGE_DRIVER === 'local', 'STORAGE_DRIVER=local is for development only');
  refuse(env.DEV_COUNTRY_CODE !== undefined, 'DEV_COUNTRY_CODE is for development only');
  refuse(!env.TRUSTED_COUNTRY_HEADER, 'TRUSTED_COUNTRY_HEADER is required: region rules depend on it');
  for (const name of ['PUBLIC_API_URL', 'PUBLIC_WEB_URL', 'PUBLIC_MEDIA_URL'] as const) {
    refuse(!env[name].startsWith('https://'), `${name} must use https`);
  }
  for (const origin of env.CORS_ORIGINS) {
    refuse(!origin.startsWith('https://'), `CORS_ORIGINS: ${origin} must use https`);
  }
  for (const name of [
    'JWT_ACCESS_SECRET',
    'PLAYBACK_TOKEN_SECRET',
    'IP_HASH_SECRET',
    'WEB_SERVER_TOKEN',
  ] as const) {
    refuse(DEVELOPMENT_SECRET.test(env[name] ?? ''), `${name} looks like a development secret`);
  }
  refuse(
    /app_dev_only|@localhost|@127\.0\.0\.1/.test(env.DATABASE_URL),
    'DATABASE_URL points to a development database',
  );
  return problems;
}

export function validateEnv(raw: Record<string, unknown>): Env {
  // An empty value in a .env file means "not set".
  const present = Object.fromEntries(Object.entries(raw).filter(([, value]) => value !== ''));
  const parsed = envSchema.safeParse(present);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `  - ${issue.path.join('.')}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  const problems = environmentProblems(parsed.data);
  if (problems.length > 0) {
    throw new Error(
      `Invalid environment configuration:\n${problems.map((problem) => `  - ${problem}`).join('\n')}`,
    );
  }
  return parsed.data;
}
