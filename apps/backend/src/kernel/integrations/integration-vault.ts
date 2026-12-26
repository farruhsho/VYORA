import { Injectable, Logger } from '@nestjs/common';
import { AppError } from '../../common/errors/app-error';
import { AppConfig } from '../../config/app-config.service';
import type { Env } from '../../config/env';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { AuditService, type OverrideReason } from '../audit/audit.service';
import { CacheService } from '../cache/cache.service';
import { Clock } from '../clock/clock';
import { ContextService } from '../context/request-context';
import { CryptoService } from '../crypto/crypto.service';

const FIELD = /^[a-z0-9_]{1,64}$/;
const TTL_SECONDS = 60;

/**
 * Values from the environment, for a first start without a database row. Keys are those of ADMIN_INTEGRATIONS. A group
 * counts only when every required field is there.
 */
const ENVIRONMENT: Record<
  string,
  { required: Record<string, keyof Env>; optional?: Record<string, keyof Env> }
> = {
  stripe: { required: { secret_key: 'STRIPE_SECRET_KEY', webhook_secret: 'STRIPE_WEBHOOK_SECRET' } },
  'google-play': {
    required: {
      package_name: 'GOOGLE_PLAY_PACKAGE_NAME',
      service_account_json: 'GOOGLE_PLAY_SERVICE_ACCOUNT_JSON',
      rtdn_audience: 'GOOGLE_PLAY_RTDN_AUDIENCE',
    },
    optional: { rtdn_service_account: 'GOOGLE_PLAY_RTDN_SERVICE_ACCOUNT' },
  },
  'apple-app-store': {
    required: {
      bundle_id: 'APPLE_BUNDLE_ID',
      app_apple_id: 'APPLE_APP_APPLE_ID',
      issuer_id: 'APPLE_ISSUER_ID',
      key_id: 'APPLE_KEY_ID',
      private_key_pem: 'APPLE_PRIVATE_KEY_PEM',
    },
    optional: { environment: 'APPLE_ENVIRONMENT' },
  },
  streaming: {
    required: {
      account_id: 'CLOUDFLARE_ACCOUNT_ID',
      api_token: 'CLOUDFLARE_STREAM_API_TOKEN',
      signing_key_id: 'CLOUDFLARE_STREAM_SIGNING_KEY_ID',
      signing_key_pem: 'CLOUDFLARE_STREAM_SIGNING_KEY_PEM',
    },
    optional: { webhook_secret: 'CLOUDFLARE_STREAM_WEBHOOK_SECRET' },
  },
};

/**
 * Sealed credentials of payment providers, stores and ad networks, one row per field (ARCHITECTURE section 4.9). Adapters
 * read them, the admin integration routes write them, and no route returns a value.
 */
@Injectable()
export class IntegrationVault {
  private readonly logger = new Logger(IntegrationVault.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfig,
    private readonly cache: CacheService,
    private readonly crypto: CryptoService,
    private readonly audit: AuditService,
    private readonly context: ContextService,
    private readonly clock: Clock,
  ) {}

  /** Live credentials in production, test ones elsewhere. Null = AWAITING_CONFIGURATION. Cached for 60 s. */
  async get(key: string): Promise<Readonly<Record<string, string>> | null> {
    const { fields } = await this.cache.wrap(`vault:${key}`, TTL_SECONDS, async () => ({
      fields: (await this.stored(key)) ?? this.fromEnvironment(key),
    }));
    return fields;
  }

  /** Stores a new version of the given fields and revokes the old one. Fields that are not named stay. */
  async set(tx: Tx, key: string, fields: Record<string, string>, reason: OverrideReason): Promise<void> {
    const names = Object.keys(fields);
    if (names.length === 0) return;
    for (const name of names) {
      if (!FIELD.test(name) || !fields[name]) {
        throw new AppError('VALIDATION_FAILED', [
          { path: `fields.${name}`, code: 'custom', message: 'The field name or its value is not valid' },
        ]);
      }
    }
    const actor = this.context.get().actor;
    const now = this.clock.now();
    await tx.integrationCredential.updateMany({
      where: { integrationKey: key, name: { in: names }, isTestMode: this.isTestMode, status: 'ACTIVE' },
      data: { status: 'ROTATED', revokedAt: now },
    });
    for (const name of names) {
      const value = fields[name]!;
      const sealed = this.crypto.seal(value, aad(key, name));
      await tx.integrationCredential.create({
        data: {
          integrationKey: key,
          name,
          ciphertext: new Uint8Array(sealed.ciphertext),
          iv: new Uint8Array(sealed.iv),
          authTag: new Uint8Array(sealed.authTag),
          keyVersion: sealed.keyVersion,
          maskedHint: maskedHint(value),
          isTestMode: this.isTestMode,
          createdById: actor.kind === 'user' ? actor.userId : null,
        },
      });
    }
    this.audit.record(tx, {
      action: 'integrations.credentials.set',
      entityType: 'integration',
      entityId: key,
      after: { fields: names, isTestMode: this.isTestMode },
      ...reason,
    });
    this.prisma.afterCommit(tx, () => this.cache.delete(`vault:${key}`));
  }

  async revoke(tx: Tx, key: string, reason: OverrideReason): Promise<void> {
    const { count } = await tx.integrationCredential.updateMany({
      where: { integrationKey: key, isTestMode: this.isTestMode, status: 'ACTIVE' },
      data: { status: 'REVOKED', revokedAt: this.clock.now() },
    });
    this.audit.record(tx, {
      action: 'integrations.credentials.revoke',
      entityType: 'integration',
      entityId: key,
      after: { revoked: count, isTestMode: this.isTestMode },
      ...reason,
    });
    this.prisma.afterCommit(tx, () => this.cache.delete(`vault:${key}`));
  }

  /** Names and masked hints for the integration page. Never values. */
  async describe(key: string): Promise<{ name: string; maskedHint: string; updatedAt: Date }[]> {
    return this.prisma.integrationCredential.findMany({
      where: { integrationKey: key, isTestMode: this.isTestMode, status: 'ACTIVE' },
      select: { name: true, maskedHint: true, updatedAt: true },
      orderBy: { name: 'asc' },
    });
  }

  private get isTestMode(): boolean {
    return !this.config.isProduction;
  }

  private async stored(key: string): Promise<Record<string, string> | null> {
    const rows = await this.prisma.integrationCredential.findMany({
      where: { integrationKey: key, isTestMode: this.isTestMode, status: 'ACTIVE' },
    });
    if (rows.length === 0) return null;
    const fields: Record<string, string> = {};
    for (const row of rows) {
      try {
        fields[row.name] = this.crypto.open(
          {
            ciphertext: Buffer.from(row.ciphertext),
            iv: Buffer.from(row.iv),
            authTag: Buffer.from(row.authTag),
            keyVersion: row.keyVersion,
          },
          aad(key, row.name),
        );
      } catch {
        // Sealed with another CREDENTIALS_MASTER_KEY. It counts as not set, so the integration stays off and the value can
        // be entered again; the environment does not step in for it.
        this.logger.error(
          `${key}.${row.name} cannot be decrypted with the current master key: enter it again`,
        );
      }
    }
    return fields;
  }

  private fromEnvironment(key: string): Record<string, string> | null {
    const group = ENVIRONMENT[key];
    if (!group) return null;
    const fields: Record<string, string> = {};
    for (const [name, variable] of Object.entries(group.required)) {
      const value = this.config.get(variable);
      if (value === undefined || value === '') return null;
      fields[name] = String(value);
    }
    for (const [name, variable] of Object.entries(group.optional ?? {})) {
      const value = this.config.get(variable);
      if (value !== undefined && value !== '') fields[name] = String(value);
    }
    return fields;
  }
}

const aad = (key: string, name: string) => `integration:${key}:${name}`;

/** Last four characters of a long value, nothing of a short one. */
const maskedHint = (value: string) =>
  value.length >= 16 && !value.includes('\n') ? `…${value.slice(-4)}` : '…';
