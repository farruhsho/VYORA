import { z } from 'zod';

/**
 * Environment configuration, validated at boot. Fail fast on misconfiguration.
 * Paid integrations are optional: when their credentials are absent the
 * corresponding adapter reports status "awaiting_configuration" (decision D-007).
 */
const bool = z
  .enum(['true', 'false', '1', '0'])
  .transform((v) => v === 'true' || v === '1');

export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'staging', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  APP_ENV_LABEL: z.string().default('local'),
  PUBLIC_API_URL: z.string().url().default('http://localhost:4000'),
  PUBLIC_WEB_URL: z.string().url().default('http://localhost:3000'),
  CORS_ORIGINS: z.string().default('http://localhost:3000'),

  DATABASE_URL: z.string().min(1),

  // Auth
  JWT_ACCESS_SECRET: z.string().min(32),
  JWT_ACCESS_TTL_SECONDS: z.coerce.number().int().positive().default(900),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(30),
  GUEST_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(180),
  COOKIE_DOMAIN: z.string().optional(),
  COOKIE_SECURE: bool.default(false),

  // Encryption of provider credentials at rest (AES-256-GCM). 32 bytes, base64.
  CREDENTIALS_MASTER_KEY: z
    .string()
    .refine((v) => Buffer.from(v, 'base64').length === 32, 'CREDENTIALS_MASTER_KEY must be 32 bytes base64'),

  // Playback tokens
  PLAYBACK_TOKEN_SECRET: z.string().min(32),
  PLAYBACK_TOKEN_TTL_SECONDS: z.coerce.number().int().positive().default(300),

  // Media (dev: local disk + FFmpeg HLS; prod: R2 + Cloudflare Stream)
  STORAGE_DRIVER: z.enum(['local', 'r2']).default('local'),
  STORAGE_LOCAL_DIR: z.string().default('../../storage'),
  STREAM_DRIVER: z.enum(['local-hls', 'cloudflare-stream']).default('local-hls'),
  FFMPEG_PATH: z.string().default('ffmpeg'),
  FFPROBE_PATH: z.string().default('ffprobe'),
  R2_ACCOUNT_ID: z.string().optional(),
  R2_ACCESS_KEY_ID: z.string().optional(),
  R2_SECRET_ACCESS_KEY: z.string().optional(),
  R2_BUCKET: z.string().optional(),
  CLOUDFLARE_ACCOUNT_ID: z.string().optional(),
  CLOUDFLARE_STREAM_API_TOKEN: z.string().optional(),
  CLOUDFLARE_STREAM_SIGNING_KEY_ID: z.string().optional(),
  CLOUDFLARE_STREAM_SIGNING_KEY_PEM: z.string().optional(),
  CLOUDFLARE_STREAM_WEBHOOK_SECRET: z.string().optional(),

  // Email
  EMAIL_DRIVER: z.enum(['dev-outbox', 'smtp']).default('dev-outbox'),
  EMAIL_FROM: z.string().default('DASTOVIA <no-reply@app.local>'),
  SMTP_URL: z.string().optional(),

  // Payments
  STRIPE_SECRET_KEY: z.string().optional(),
  STRIPE_WEBHOOK_SECRET: z.string().optional(),
  GOOGLE_PLAY_PACKAGE_NAME: z.string().optional(),
  GOOGLE_PLAY_SERVICE_ACCOUNT_JSON: z.string().optional(),
  GOOGLE_PLAY_RTDN_AUDIENCE: z.string().optional(),
  APPLE_BUNDLE_ID: z.string().optional(),
  APPLE_APP_APPLE_ID: z.string().optional(),
  APPLE_ISSUER_ID: z.string().optional(),
  APPLE_KEY_ID: z.string().optional(),
  APPLE_PRIVATE_KEY_PEM: z.string().optional(),
  APPLE_ENVIRONMENT: z.enum(['Sandbox', 'Production']).default('Sandbox'),

  // Ads
  ADS_SSV_ENABLED: bool.default(true),

  // AI (keys are normally stored encrypted in the DB via Super Admin; env is a bootstrap fallback)
  ANTHROPIC_API_KEY: z.string().optional(),

  // Development-only mock providers (refused when NODE_ENV=production)
  ENABLE_DEV_MOCK_PROVIDERS: bool.default(false),

  // Rate limiting
  THROTTLE_TTL_MS: z.coerce.number().int().positive().default(60_000),
  THROTTLE_LIMIT: z.coerce.number().int().positive().default(300),

  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
});

export type Env = z.infer<typeof envSchema>;

export function validateEnv(raw: Record<string, unknown>): Env {
  const parsed = envSchema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  const env = parsed.data;
  if (env.NODE_ENV === 'production' && env.ENABLE_DEV_MOCK_PROVIDERS) {
    throw new Error('ENABLE_DEV_MOCK_PROVIDERS must never be enabled in production');
  }
  if (env.NODE_ENV === 'production' && !env.COOKIE_SECURE) {
    throw new Error('COOKIE_SECURE must be true in production');
  }
  return env;
}
