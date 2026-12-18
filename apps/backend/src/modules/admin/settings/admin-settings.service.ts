import {
  SETTING_KEYS,
  hasPermission,
  settingPermission,
  settingSpec,
  type AdminSetting,
  type AdminSettingChange,
  type AdminSettingVersion,
  type AdminUpdateSettingsRequest,
  type AdminUpdateSettingsResult,
  type Page,
  type PermissionName,
  type SettingKey,
  type SettingValue,
} from '@platform/contracts';
import { Injectable, type OnModuleInit } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { AppError } from '../../../common/errors/app-error';
import { AuditService, type OverrideReason } from '../../../kernel/audit/audit.service';
import type { UserActor } from '../../../kernel/context/actor';
import { ContextService } from '../../../kernel/context/request-context';
import { PortsService, USER_DIRECTORY, type UserDirectoryPort } from '../../../kernel/ports/ports';
import { SettingsService } from '../../../kernel/settings/settings.service';
import { decodeCursor, toPage } from '../../../kernel/util/pagination';
import { iso, isoOrNull } from '../../../kernel/util/time';
import { PrismaService, type Tx } from '../../../prisma/prisma.service';
import { ApprovalsService } from '../../approvals/approvals.service';
import { ApprovalExecutors, type ApprovedCommand } from '../../approvals/approvals.types';

type Affected = AdminUpdateSettingsResult['affected'];

/** Carries the result of a preview out of its transaction, which it rolls back. */
class Preview extends Error {
  constructor(readonly result: AdminUpdateSettingsResult) {
    super('Preview of a settings change');
  }
}
type Outcome =
  | { outcome: 'EXECUTED'; result: AdminUpdateSettingsResult }
  | { outcome: 'PENDING_APPROVAL'; approvalId: string; expiresAt: string };

/** Who holds `economy.config.read` sees the money rules without being able to change them (finance, PRD row 22). */
const ECONOMY_READERS: readonly PermissionName[] = ['economy.config.read', 'economy.config.edit'];
const ECONOMY_PREFIXES = ['access.', 'economy.', 'rewards.', 'referral.', 'premium.', 'ads.', 'payments.'];

/**
 * The limits of BR-853. A higher value lets more pass without a second person, except the window: a shorter one adds up
 * less. Loosening one removes a protection, so it becomes a request of DISABLE_PROTECTION.
 */
const PROTECTIONS: Partial<Record<SettingKey, 'higher' | 'lower'>> = {
  'admin.four_eyes.coin_grant_threshold': 'higher',
  'admin.four_eyes.refund_threshold_usd': 'higher',
  'admin.four_eyes.window_days': 'lower',
  'admin.four_eyes.staff_daily_coins': 'higher',
  'admin.four_eyes.staff_daily_refund_usd': 'higher',
  'admin.four_eyes.comp_premium_days': 'higher',
  'admin.four_eyes.access_grants_per_user': 'higher',
};

const AUDIT_ACTION = 'platform.settings.update';
const lockKey = (key: SettingKey) => `platform-setting:${key}`;

interface Row {
  key: string;
  value: Prisma.JsonValue;
  version: number;
  updatedById: string | null;
  updatedAt: Date;
}

/** Platform settings of A12, A18, A19, A20 and A32. Every save is one version per key and one audit record each. */
@Injectable()
export class AdminSettingsService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly approvals: ApprovalsService,
    private readonly executors: ApprovalExecutors,
    private readonly audit: AuditService,
    private readonly context: ContextService,
    private readonly ports: PortsService,
  ) {}

  onModuleInit(): void {
    this.executors.register('DISABLE_PROTECTION', {
      execute: async (tx, command) => this.executeProtection(tx, command),
      summarize: (payload) =>
        `Loosen ${((payload.changes ?? []) as { key: string }[]).map(({ key }) => key).join(', ')}`,
      changes: async (payload) => {
        const changes = (payload.changes ?? []) as { key: SettingKey; value: unknown }[];
        return Promise.all(
          changes.map(async ({ key, value }) => ({
            path: key,
            before: await this.settings.get(key),
            after: value,
          })),
        );
      },
    });
  }

  async list(prefix: string | undefined): Promise<{ items: AdminSetting[] }> {
    const actor = this.context.user();
    const keys = SETTING_KEYS.filter(
      (key) => (prefix === undefined || key.startsWith(prefix)) && canRead(actor, key),
    );
    const rows = await this.prisma.platformSetting.findMany({ where: { key: { in: keys } } });
    return { items: await this.views(actor, keys, rows) };
  }

  async versions(
    key: SettingKey,
    query: { cursor?: string | undefined; limit: number },
  ): Promise<Page<AdminSettingVersion>> {
    const actor = this.context.user();
    if (!canRead(actor, key)) throw new AppError('FORBIDDEN', { permission: settingPermission(key) });
    const row = await this.prisma.platformSetting.findUnique({ where: { key }, select: { version: true } });
    const current = row?.version ?? 0;
    const cursor = decodeCursor(query.cursor);
    // The records of the settings service are the history: newest first, one per version.
    const rows = await this.prisma.auditLog.findMany({
      where: {
        action: AUDIT_ACTION,
        entityType: 'platform_setting',
        entityId: key,
        result: 'SUCCESS',
        ...(cursor ? { seq: { lt: BigInt(cursor[0] as number) } } : {}),
      },
      orderBy: { seq: 'desc' },
      take: query.limit + 1,
    });
    const offset = cursor
      ? await this.prisma.auditLog.count({
          where: {
            action: AUDIT_ACTION,
            entityType: 'platform_setting',
            entityId: key,
            result: 'SUCCESS',
            seq: { gte: BigInt(cursor[0] as number) },
          },
        })
      : 0;
    const people = await this.people(rows.map(({ actorUserId }) => actorUserId));
    return toPage(
      rows,
      query.limit,
      (entry) => [Number(entry.seq), entry.id],
      (entry) => {
        const index = offset + rows.indexOf(entry);
        const after = (entry.after ?? {}) as { value?: unknown };
        return {
          version: current - index,
          value: after.value ?? null,
          note: entry.reasonText || null,
          changedBy: entry.actorUserId ? (people.get(entry.actorUserId) ?? null) : null,
          changedAt: iso(entry.occurredAt),
          auditId: entry.id,
        };
      },
    );
  }

  /**
   * All changes or none. Every key needs its own permission, the version that the person saw, and a value inside its
   * bounds (the contract checked the shape, `SettingsService.set` checks it again and knows the time zones).
   */
  async update(request: AdminUpdateSettingsRequest): Promise<Outcome> {
    const actor = this.context.user();
    const changes = [...request.changes].sort((a, b) => a.key.localeCompare(b.key));
    const keys = changes.map(({ key }) => key);
    if (new Set(keys).size !== keys.length) {
      throw new AppError('VALIDATION_FAILED', [
        { path: 'changes', code: 'custom', message: 'A setting is changed twice' },
      ]);
    }
    for (const { key } of changes) {
      if (!hasPermission(actor.permissions, settingPermission(key))) {
        await this.audit.recordDenied({
          action: AUDIT_ACTION,
          entityType: 'platform_setting',
          entityId: key,
        });
        throw new AppError('FORBIDDEN', { permission: settingPermission(key) });
      }
    }
    return this.prisma
      .inTransaction(async (tx): Promise<Outcome> => {
        const before = await this.lockAndCompare(tx, changes);
        if (request.dryRun)
          throw new Preview(await this.preview(tx, actor, changes, before, reasonOf(request.note)));
        const reason = reasonOf(request.note);
        const loosened = changes.filter(({ key, value }) => loosens(key, before.get(key), value));
        if (loosened.length > 0) {
          const decided = await this.approvals.requestOrDecide(tx, {
            action: 'DISABLE_PROTECTION',
            payload: {
              changes: changes.map(({ key, value, expectedVersion }) => ({
                key,
                value: value as Prisma.InputJsonValue,
                expectedVersion,
              })),
              ...(request.note ? { note: request.note } : {}),
            },
            reason: {
              reasonCode: 'OTHER',
              reasonText: request.note ?? `Loosen ${loosened.map(({ key }) => key).join(', ')}`,
            },
          });
          if (decided.status === 'PENDING') {
            const approval = await tx.approval.findUniqueOrThrow({ where: { id: decided.approvalId } });
            return {
              outcome: 'PENDING_APPROVAL',
              approvalId: decided.approvalId,
              expiresAt: iso(approval.expiresAt),
            };
          }
        } else {
          await this.apply(tx, changes, reason);
        }
        return { outcome: 'EXECUTED', result: await this.result(tx, actor, keys, true, []) };
      })
      .catch((error: unknown): Outcome => {
        if (error instanceof Preview) return { outcome: 'EXECUTED', result: error.result };
        throw error;
      });
  }

  private async executeProtection(tx: Tx, command: ApprovedCommand): Promise<{ resultRef: string }> {
    const changes = (command.payload.changes ?? []) as unknown as AdminSettingChange[];
    const note = typeof command.payload.note === 'string' ? command.payload.note : undefined;
    await this.lockAndCompare(tx, changes);
    await this.apply(tx, changes, reasonOf(note), command.id);
    return {
      resultRef: changes
        .map(({ key }) => key)
        .join(',')
        .slice(0, 200),
    };
  }

  /** Advisory locks in key order, then the version under them: a missing row has no row lock to wait for. */
  private async lockAndCompare(
    tx: Tx,
    changes: readonly Pick<AdminSettingChange, 'key' | 'expectedVersion'>[],
  ): Promise<Map<SettingKey, unknown>> {
    const before = new Map<SettingKey, unknown>();
    for (const { key, expectedVersion } of changes) {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey(key)}, 0))`;
      const row = await tx.platformSetting.findUnique({ where: { key }, select: { version: true } });
      const currentVersion = row?.version ?? 0;
      if (currentVersion !== expectedVersion) throw new AppError('VERSION_CONFLICT', { currentVersion });
      before.set(key, await this.settings.getInTx(tx, key));
    }
    return before;
  }

  private async apply(
    tx: Tx,
    changes: readonly AdminSettingChange[],
    reason: OverrideReason,
    approvalId?: string,
  ): Promise<void> {
    for (const { key, value } of changes) {
      await this.settings.set(tx, key, value as SettingValue<typeof key>, reason);
    }
    if (approvalId) {
      // The settings service writes its own record; this one ties the versions to the decision.
      this.audit.record(tx, {
        action: 'platform.settings.protection',
        entityType: 'approval',
        entityId: approvalId,
        after: { keys: changes.map(({ key }) => key) },
        approvalId,
        flagged: true,
        ...reason,
      });
    }
  }

  /**
   * What would change. The preview saves for real and the caller rolls it back, so it refuses exactly what the save
   * refuses (bounds, a zone that PostgreSQL does not know). The versions stay those the person saw.
   */
  private async preview(
    tx: Tx,
    actor: UserActor,
    changes: readonly AdminSettingChange[],
    before: Map<SettingKey, unknown>,
    reason: OverrideReason,
  ): Promise<AdminUpdateSettingsResult> {
    const keys = changes.map(({ key }) => key);
    const current = await this.result(tx, actor, keys, false, []);
    const affected: Affected = [];
    for (const { key, value } of changes) {
      if (JSON.stringify(before.get(key)) !== JSON.stringify(value))
        affected.push(...(await affectedBy(tx, key)));
    }
    await this.apply(tx, changes, reason);
    const settings = await Promise.all(
      current.settings.map(async (setting) => ({
        ...setting,
        value: await this.settings.getInTx(tx, setting.key),
      })),
    );
    return { applied: false, settings, affected: merge(affected) };
  }

  private async result(
    tx: Tx,
    actor: UserActor,
    keys: readonly SettingKey[],
    applied: boolean,
    affected: Affected,
  ): Promise<AdminUpdateSettingsResult> {
    const rows = await tx.platformSetting.findMany({ where: { key: { in: [...keys] } } });
    return { applied, settings: await this.views(actor, keys, rows), affected };
  }

  private async views(
    actor: UserActor,
    keys: readonly SettingKey[],
    rows: readonly Row[],
  ): Promise<AdminSetting[]> {
    const byKey = new Map(rows.map((row) => [row.key, row]));
    const people = await this.people(rows.map(({ updatedById }) => updatedById));
    return keys.map((key) => {
      const spec = settingSpec(key);
      const row = spec.table ? undefined : byKey.get(key);
      const parsed = row ? spec.schema.safeParse(row.value) : null;
      return {
        key,
        value: parsed?.success ? parsed.data : spec.default,
        defaultValue: spec.default,
        version: row?.version ?? 0,
        description: spec.description,
        refs: spec.refs,
        needsFounderApproval: spec.founder === true,
        managedBy: spec.table ?? null,
        canEdit: spec.table === undefined && hasPermission(actor.permissions, settingPermission(key)),
        updatedBy: row?.updatedById ? (people.get(row.updatedById) ?? null) : null,
        updatedAt: isoOrNull(row?.updatedAt ?? null),
      };
    });
  }

  private async people(ids: readonly (string | null)[]) {
    const wanted = [...new Set(ids.filter((id): id is string => id !== null))];
    const refs = wanted.length
      ? await this.ports.require<UserDirectoryPort>(USER_DIRECTORY).refs(wanted)
      : new Map<string, { id: string; displayName: string }>();
    return new Map([...refs].map(([id, { displayName }]) => [id, { id, displayName }]));
  }
}

function canRead(actor: UserActor, key: SettingKey): boolean {
  if (hasPermission(actor.permissions, settingPermission(key))) return true;
  return (
    ECONOMY_PREFIXES.some((prefix) => key.startsWith(prefix)) &&
    hasPermission(actor.permissions, ECONOMY_READERS)
  );
}

function loosens(key: SettingKey, before: unknown, after: unknown): boolean {
  const direction = PROTECTIONS[key];
  if (!direction || typeof before !== 'number' || typeof after !== 'number') return false;
  return direction === 'higher' ? after > before : after < before;
}

/** A note is optional for settings; the kernel wants a reason shape for its record. */
const reasonOf = (note: string | undefined): OverrideReason => ({
  reasonCode: 'OTHER',
  reasonText: note ?? '',
});

/** Rows that read a default and would follow its new value. */
async function affectedBy(tx: Tx, key: SettingKey): Promise<Affected> {
  switch (key) {
    case 'access.episode_price_default_coins': {
      const [series, episodes] = await Promise.all([
        tx.series.count({ where: { coinPriceDefault: null, status: { notIn: ['ARCHIVED', 'REMOVED'] } } }),
        tx.episode.count({
          where: {
            coinPrice: null,
            series: { coinPriceDefault: null, status: { notIn: ['ARCHIVED', 'REMOVED'] } },
          },
        }),
      ]);
      return [
        { entity: 'SERIES', count: series },
        { entity: 'EPISODE', count: episodes },
      ];
    }
    case 'access.free_episode_count_default':
    case 'access.free_episode_share_max':
      return [
        {
          entity: 'SERIES',
          count: await tx.series.count({
            where: { freeEpisodeCountAuto: true, status: { notIn: ['ARCHIVED', 'REMOVED'] } },
          }),
        },
      ];
    default:
      return [];
  }
}

function merge(affected: Affected): Affected {
  const sums = new Map<Affected[number]['entity'], number>();
  for (const { entity, count } of affected) sums.set(entity, Math.max(sums.get(entity) ?? 0, count));
  return [...sums].map(([entity, count]) => ({ entity, count }));
}
