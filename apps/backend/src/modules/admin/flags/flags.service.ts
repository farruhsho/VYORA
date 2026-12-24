import {
  FEATURE_FLAGS,
  FEATURE_FLAG_KEYS,
  type AdminFlag,
  type AdminFlagRules,
  type AdminUpdateFlagRequest,
  type FeatureFlagKey,
} from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import { Prisma, type FeatureFlag } from '@prisma/client';
import { AuditService } from '../../../kernel/audit/audit.service';
import { ContextService } from '../../../kernel/context/request-context';
import { PortsService, USER_DIRECTORY, type UserDirectoryPort } from '../../../kernel/ports/ports';
import { SettingsService } from '../../../kernel/settings/settings.service';
import { isoOrNull } from '../../../kernel/util/time';
import { PrismaService } from '../../../prisma/prisma.service';
import { OwnerAlerts } from '../alerts/owner-alerts';

interface StoredRules {
  platforms?: string[];
  countries?: string[];
  percentage?: number;
}

/**
 * Feature flags and kill switches (A32). The services read them through `SettingsService.flag`, cached for 10 s, so a
 * switch takes effect at once in this process and within 10 s in the others, without a restart.
 */
@Injectable()
export class FlagsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
    private readonly alerts: OwnerAlerts,
    private readonly context: ContextService,
    private readonly ports: PortsService,
  ) {}

  async list(): Promise<{ items: AdminFlag[] }> {
    const rows = await this.prisma.featureFlag.findMany({ where: { key: { in: FEATURE_FLAG_KEYS } } });
    const byKey = new Map(rows.map((row) => [row.key, row]));
    const people = await this.people(rows.map(({ updatedById }) => updatedById));
    return { items: FEATURE_FLAG_KEYS.map((key) => view(key, byKey.get(key), people)) };
  }

  /**
   * None of today's flags guards payments or the audit log itself, so no change waits for a second person: a kill
   * switch is an emergency stop and must work at once. Every switch of a kill switch reaches all owners (BR-858).
   */
  async update(
    key: FeatureFlagKey,
    request: AdminUpdateFlagRequest,
  ): Promise<{ outcome: 'EXECUTED'; result: AdminFlag }> {
    const actor = this.context.user();
    const spec = FEATURE_FLAGS[key];
    const row = await this.prisma.inTransaction(async (tx) => {
      // Seeded rows exist; an insert covers a flag added to the contract after the seed.
      await tx.featureFlag.upsert({
        where: { key },
        create: {
          key,
          enabled: spec.enabled,
          isKillSwitch: spec.isKillSwitch,
          description: spec.description,
        },
        update: {},
      });
      const [before] = await tx.$queryRaw<FeatureFlag[]>`
        SELECT key, enabled, rules FROM feature_flags WHERE key = ${key} FOR UPDATE`;
      const rules =
        request.rules === undefined ? (before?.rules as StoredRules | null) : stored(request.rules);
      const updated = await tx.featureFlag.update({
        where: { key },
        data: {
          enabled: request.enabled,
          rules: rules ? (rules as Prisma.InputJsonObject) : Prisma.DbNull,
          updatedById: actor.userId,
        },
      });
      const wasEnabled = before?.enabled ?? spec.enabled;
      this.audit.record(tx, {
        // The lines of the log show no values, so the action itself says which way a switch went.
        action:
          wasEnabled === updated.enabled
            ? 'platform.flags.update'
            : updated.enabled
              ? 'platform.flags.turn_on'
              : 'platform.flags.turn_off',
        entityType: 'feature_flag',
        entityId: key,
        before: {
          enabled: wasEnabled,
          rules: (before?.rules ?? null) as Prisma.InputJsonValue,
        },
        after: { enabled: updated.enabled, rules: (updated.rules ?? null) as Prisma.InputJsonValue },
        reasonCode: request.reasonCode,
        reasonText: request.reasonText,
      });
      if (spec.isKillSwitch && before?.enabled !== request.enabled) {
        await this.alerts.security(tx, request.enabled ? 'SWITCH_ON' : 'SWITCH_OFF', key);
      }
      this.prisma.afterCommit(tx, () => this.settings.forgetFlags());
      return updated;
    });
    const people = await this.people([row.updatedById]);
    return { outcome: 'EXECUTED', result: view(key, row, people) };
  }

  private async people(ids: readonly (string | null)[]) {
    const wanted = [...new Set(ids.filter((id): id is string => id !== null))];
    if (wanted.length === 0) return new Map<string, { id: string; displayName: string }>();
    const refs = await this.ports.require<UserDirectoryPort>(USER_DIRECTORY).refs(wanted);
    return new Map([...refs].map(([id, { displayName }]) => [id, { id, displayName }]));
  }
}

/** Null when nothing restricts the flag, so the stored row stays small and `matches` skips it. */
function stored(rules: AdminFlagRules): StoredRules | null {
  const out: StoredRules = {};
  if (rules.platforms) out.platforms = rules.platforms;
  if (rules.countries) out.countries = rules.countries;
  if (rules.percentage !== null) out.percentage = rules.percentage;
  return Object.keys(out).length > 0 ? out : null;
}

function view(
  key: FeatureFlagKey,
  row: FeatureFlag | undefined,
  people: Map<string, { id: string; displayName: string }>,
): AdminFlag {
  const spec = FEATURE_FLAGS[key];
  const rules = (row?.rules ?? {}) as StoredRules;
  return {
    key,
    description: spec.description,
    enabled: row?.enabled ?? spec.enabled,
    isKillSwitch: spec.isKillSwitch,
    rules: {
      platforms: (rules.platforms as AdminFlagRules['platforms']) ?? null,
      countries: rules.countries ?? null,
      percentage: rules.percentage ?? null,
    },
    updatedBy: row?.updatedById ? (people.get(row.updatedById) ?? null) : null,
    updatedAt: isoOrNull(row?.updatedById ? row.updatedAt : null),
  };
}
