import {
  FEATURE_FLAGS,
  SETTINGS,
  hasPermission,
  parseSetting,
  settingPermission,
  settingSpec,
  type FeatureFlagKey,
  type SettingKey,
  type SettingValue,
} from '@platform/contracts';
import { Injectable, Logger } from '@nestjs/common';
import type { FeatureFlag, Prisma } from '@prisma/client';
import { AppError } from '../../common/errors/app-error';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { AuditService, type OverrideReason } from '../audit/audit.service';
import { CacheService } from '../cache/cache.service';
import { ContextService } from '../context/request-context';
import { CryptoService } from '../crypto/crypto.service';
import { knowsTimeZone } from '../util/time-zone';

const SETTING_TTL_SECONDS = 30;
const FLAG_TTL_SECONDS = 10;
/** PostgreSQL computes the reward day with them, so a name it does not know would stop every unlock. */
const TIME_ZONES: ReadonlySet<SettingKey> = new Set(['platform.time_zone', 'rewards.unlock.reset_time_zone']);

export interface FlagSubject {
  userId?: string;
  countryCode?: string | null;
  /** The platform of the subject; without it the platform of the request. */
  platform?: string | null;
}

interface FlagRules {
  platforms?: string[];
  countries?: string[];
  percentage?: number;
}

/** Platform settings and feature flags. Bounds, defaults and the permission of every key are in the contract. */
@Injectable()
export class SettingsService {
  private readonly logger = new Logger(SettingsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly cache: CacheService,
    private readonly context: ContextService,
    private readonly audit: AuditService,
    private readonly crypto: CryptoService,
  ) {}

  /** Cached for 30 s. The contract default when no row exists. */
  get<K extends SettingKey>(key: K): Promise<SettingValue<K>> {
    this.refuseTableSetting(key);
    return this.cache.wrap(`setting:${key}`, SETTING_TTL_SECONDS, () => this.read(this.prisma, key));
  }

  /** Uncached: for a decision inside a transaction. */
  getInTx<K extends SettingKey>(tx: Tx, key: K): Promise<SettingValue<K>> {
    this.refuseTableSetting(key);
    return this.read(tx, key);
  }

  /**
   * Validates, stores with a new version, audits. The permission of the key is checked here too, because one route
   * changes many keys: an owner-only key needs the owner.
   */
  async set<K extends SettingKey>(
    tx: Tx,
    key: K,
    value: SettingValue<K>,
    reason: OverrideReason,
  ): Promise<void> {
    this.refuseTableSetting(key);
    const { actor } = this.context.get();
    const permission = settingPermission(key);
    if (actor.kind !== 'system' && !(actor.kind === 'user' && hasPermission(actor.permissions, permission))) {
      throw new AppError('FORBIDDEN', { permission });
    }
    const parsed = SETTINGS[key].schema.safeParse(value);
    if (!parsed.success) {
      throw new AppError(
        'VALIDATION_FAILED',
        parsed.error.issues.map((issue) => ({
          path: [key, ...issue.path.map(String)].join('.'),
          code: issue.code ?? 'custom',
          message: issue.message,
        })),
      );
    }
    if (TIME_ZONES.has(key) && typeof parsed.data === 'string' && !(await knowsTimeZone(tx, parsed.data))) {
      throw new AppError('VALIDATION_FAILED', [
        { path: key, code: 'custom', message: 'The database does not know this time zone' },
      ]);
    }
    await tx.$queryRaw`SELECT key FROM platform_settings WHERE key = ${key} FOR UPDATE`;
    const before = await this.read(tx, key);
    const stored = parsed.data as Prisma.InputJsonValue;
    const updatedById = actor.kind === 'user' ? actor.userId : null;
    await tx.platformSetting.upsert({
      where: { key },
      create: { key, value: stored, description: settingSpec(key).description, updatedById },
      update: { value: stored, updatedById, version: { increment: 1 } },
    });
    this.audit.record(tx, {
      action: 'platform.settings.update',
      entityType: 'platform_setting',
      entityId: key,
      before: { value: before as Prisma.InputJsonValue },
      after: { value: stored },
      ...reason,
    });
    this.prisma.afterCommit(tx, () => this.cache.delete(`setting:${key}`));
  }

  /** Cached for 10 s. Without a row the contract default. */
  async flag(key: FeatureFlagKey, subject: FlagSubject = {}): Promise<boolean> {
    const row = await this.cache.wrap(
      `flag:${key}`,
      FLAG_TTL_SECONDS,
      async () => ({ flag: await this.prisma.featureFlag.findUnique({ where: { key } }) }),
      ['feature-flags'],
    );
    return row.flag ? this.matches(row.flag, subject) : FEATURE_FLAGS[key].enabled;
  }

  /**
   * Uncached and read through `tx`: for a decision under a lock, which must neither wait for a second connection of the
   * pool nor answer from a switch that the owner changed seconds ago.
   */
  async flagInTx(tx: Tx, key: FeatureFlagKey, subject: FlagSubject = {}): Promise<boolean> {
    const flag = await tx.featureFlag.findUnique({ where: { key } });
    return flag ? this.matches(flag, subject) : FEATURE_FLAGS[key].enabled;
  }

  async requireFlag(key: FeatureFlagKey, subject?: FlagSubject): Promise<void> {
    if (!(await this.flag(key, subject))) throw new AppError('FEATURE_DISABLED', { feature: key });
  }

  /** To call after a change of the table by the owning admin route. */
  async forgetFlags(): Promise<void> {
    await this.cache.invalidateTag('feature-flags');
  }

  private matches(flag: FeatureFlag, subject: FlagSubject): boolean {
    if (!flag.enabled) return false;
    const rules = (flag.rules ?? {}) as FlagRules;
    const context = this.context.peek();
    const platform = subject.platform === undefined ? context?.platform : subject.platform;
    if (rules.platforms && !(platform && rules.platforms.includes(platform))) return false;
    if (rules.countries) {
      const country = subject.countryCode === undefined ? context?.countryCode : subject.countryCode;
      if (!country || !rules.countries.includes(country)) return false;
    }
    if (rules.percentage !== undefined && rules.percentage < 100) {
      const actor = context?.actor;
      const id = subject.userId ?? (actor?.kind === 'user' ? actor.userId : context?.installIdHash);
      if (!id) return false;
      // The same person always lands in the same part.
      const bucket = parseInt(this.crypto.sha256Hex(`${flag.key}:${id}`).slice(0, 8), 16) % 100;
      if (bucket >= rules.percentage) return false;
    }
    return true;
  }

  private async read<K extends SettingKey>(db: Tx, key: K): Promise<SettingValue<K>> {
    const row = await db.platformSetting.findUnique({ where: { key }, select: { value: true } });
    if (!row) return SETTINGS[key].default as SettingValue<K>;
    try {
      return parseSetting(key, row.value);
    } catch (error) {
      // A value written past this service, or bounds that became narrower. The default is always inside the bounds.
      this.logger.error({ err: error, key }, 'A stored setting is out of bounds, the default is used');
      return SETTINGS[key].default as SettingValue<K>;
    }
  }

  private refuseTableSetting(key: SettingKey): void {
    const { table } = settingSpec(key);
    if (table) throw new Error(`Setting ${key} lives in ${table}; ask its module`);
  }
}
