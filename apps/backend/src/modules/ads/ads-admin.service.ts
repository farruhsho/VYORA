import {
  adProofLevel,
  type AdminAdConfig,
  type AdminAdPlacement,
  type AdminAdProvider,
  type AdminCreateAdPlacementRequest,
  type AdminUpdateAdPlacementRequest,
  type AdminUpdateAdProviderRequest,
  type AdminUpdateAdRulesRequest,
} from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import type { AdPlacement, AdPolicyRule, AdProvider, Prisma } from '@prisma/client';
import { AppError, notFound } from '../../common/errors/app-error';
import { AppConfig } from '../../config/app-config.service';
import { AuditService } from '../../kernel/audit/audit.service';
import { Clock } from '../../kernel/clock/clock';
import { ContextService } from '../../kernel/context/request-context';
import { OWNER_ALERTS, PortsService, type OwnerAlertsPort } from '../../kernel/ports/ports';
import { iso, isoOrNull } from '../../kernel/util/time';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { AdProvidersService } from './ad-providers.service';
import { isAdmobSampleUnit } from './admob';
import { ANY_COUNTRY } from './reward-policies.service';

const OWNER = 'owner';
/** Regions with a consent dialog (MR-17). No consent platform is configured, so none is ready. */
const CONSENT_REGIONS = ['EEA', 'UK', 'CH'] as const;

/** A20: networks per platform, ad units and rules. Every change is audited with before and after. */
@Injectable()
export class AdsAdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly providers: AdProvidersService,
    private readonly audit: AuditService,
    private readonly context: ContextService,
    private readonly env: AppConfig,
    private readonly clock: Clock,
    private readonly ports: PortsService,
  ) {}

  async config(): Promise<AdminAdConfig> {
    const [providers, placements, rules] = await Promise.all([
      this.prisma.adProvider.findMany({ orderBy: [{ platform: 'asc' }, { priority: 'asc' }] }),
      this.prisma.adPlacement.findMany({ orderBy: [{ platform: 'asc' }, { key: 'asc' }] }),
      this.prisma.adPolicyRule.findMany({
        orderBy: [{ format: 'asc' }, { countryCode: 'asc' }, { ruleType: 'asc' }],
      }),
    ]);
    return {
      providers: providers.map(providerView),
      placements: placements.map(placementView),
      rules: rules.map(ruleView),
      consent: CONSENT_REGIONS.map((region) => ({ region, isReady: false })),
    };
  }

  /**
   * BR-520, BR-521. A network goes live only when this server can verify it and its public ids are entered. Approval for
   * content unlocks needs the page of its policy. Views without a proof only by the owner, for a network without one.
   */
  async updateProvider(providerId: string, request: AdminUpdateAdProviderRequest): Promise<AdminAdProvider> {
    const actor = this.context.user();
    const { note, ...change } = request;
    const updated = await this.prisma.inTransaction(async (tx) => {
      const [locked] = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM ad_providers WHERE id = ${providerId}::uuid FOR UPDATE`;
      if (!locked) throw notFound('ad provider');
      const before = await tx.adProvider.findUniqueOrThrow({ where: { id: providerId } });
      const now = this.clock.now();
      // One switch stops views without a proof (BR-521): such a network then loses its approval for unlocks as well,
      // which the database asks for, unless the same request approves it again, which is refused below.
      const isWithdrawn =
        change.clientAttestedAllowed === false &&
        before.clientAttestedAllowed &&
        before.verificationMethod === 'NONE';
      const contentUnlockApproved = change.contentUnlockApproved ?? (isWithdrawn ? false : undefined);
      const next = {
        ...before,
        ...change,
        contentUnlockApproved: contentUnlockApproved ?? before.contentUnlockApproved,
        config: change.config ?? (before.config as Prisma.JsonObject),
      };
      if (
        change.clientAttestedAllowed !== undefined &&
        change.clientAttestedAllowed !== before.clientAttestedAllowed
      ) {
        if (!(actor.isStaffSession && actor.roles.includes(OWNER))) {
          throw new AppError('FORBIDDEN', { permission: 'owner' });
        }
        if (before.verificationMethod !== 'NONE')
          throw new AppError('INVALID_STATE', { currentState: 'SERVER_VERIFIED' });
      }
      if ((next.status === 'ACTIVE' || next.status === 'SANDBOX') && !this.providers.isConfigured(next)) {
        throw new AppError('INTEGRATION_AWAITING_CONFIGURATION', {
          integration: before.network.toLowerCase(),
        });
      }
      if (next.status === 'SANDBOX' && this.env.isProduction) {
        throw new AppError('INVALID_STATE', { currentState: before.status });
      }
      if (next.contentUnlockApproved && !next.policySourceUrl) {
        throw new AppError('VALIDATION_FAILED', [
          {
            path: 'body.policySourceUrl',
            code: 'custom',
            message: 'Approval needs the page of the network policy',
          },
        ]);
      }
      if (next.contentUnlockApproved && next.verificationMethod === 'NONE' && !next.clientAttestedAllowed) {
        throw new AppError('INVALID_STATE', { currentState: 'CLIENT_ATTESTED' });
      }
      const isApproving = contentUnlockApproved === true && !before.contentUnlockApproved;
      const attestation =
        change.clientAttestedAllowed === undefined ||
        change.clientAttestedAllowed === before.clientAttestedAllowed
          ? {}
          : change.clientAttestedAllowed
            ? {
                clientAttestedAllowed: true,
                clientAttestedAllowedAt: now,
                clientAttestedAllowedById: actor.userId,
              }
            : {
                clientAttestedAllowed: false,
                clientAttestedAllowedAt: null,
                clientAttestedAllowedById: null,
              };
      const after = await tx.adProvider.update({
        where: { id: providerId },
        data: {
          ...(change.status !== undefined ? { status: change.status } : {}),
          ...(contentUnlockApproved !== undefined ? { contentUnlockApproved } : {}),
          ...(change.policySourceUrl !== undefined ? { policySourceUrl: change.policySourceUrl } : {}),
          ...(change.policyNotes !== undefined ? { policyNotes: change.policyNotes } : {}),
          ...(change.priority !== undefined ? { priority: change.priority } : {}),
          ...(change.config !== undefined ? { config: change.config } : {}),
          ...(isApproving || change.policySourceUrl !== undefined ? { policyCheckedAt: now } : {}),
          ...attestation,
          updatedById: actor.userId,
        },
      });
      this.audit.record(tx, {
        action: 'ads.provider.update',
        entityType: 'ad_provider',
        entityId: providerId,
        before: providerAudit(before),
        after: providerAudit(after),
        ...(note ? { reasonText: note } : {}),
      });
      // BR-858: whether a network serves, and whether views without a proof count, matter to every owner at once.
      if (after.status !== before.status || after.clientAttestedAllowed !== before.clientAttestedAllowed) {
        await this.alertOwners(tx, 'PROVIDER_CHANGED', `${after.network}:${after.platform}`);
      }
      this.prisma.afterCommit(tx, () => this.providers.refresh());
      return after;
    });
    return providerView(updated);
  }

  async createPlacement(request: AdminCreateAdPlacementRequest): Promise<AdminAdPlacement> {
    this.refuseTestUnit(request);
    const created = await this.prisma.inTransaction(async (tx) => {
      const row = await tx.adPlacement.create({ data: request });
      this.audit.record(tx, {
        action: 'ads.placement.create',
        entityType: 'ad_placement',
        entityId: row.id,
        after: placementAudit(row),
      });
      return row;
    });
    return placementView(created);
  }

  async updatePlacement(
    placementId: string,
    request: AdminUpdateAdPlacementRequest,
  ): Promise<AdminAdPlacement> {
    const { note, ...change } = request;
    const updated = await this.prisma.inTransaction(async (tx) => {
      const [locked] = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM ad_placements WHERE id = ${placementId}::uuid FOR UPDATE`;
      if (!locked) throw notFound('ad placement');
      const before = await tx.adPlacement.findUniqueOrThrow({ where: { id: placementId } });
      const next = { ...before, ...change };
      this.refuseTestUnit(next);
      if (change.enabled === true && !before.enabled) await this.requireConfigured(tx, before);
      const after = await tx.adPlacement.update({ where: { id: placementId }, data: change });
      this.audit.record(tx, {
        action: 'ads.placement.update',
        entityType: 'ad_placement',
        entityId: placementId,
        before: placementAudit(before),
        after: placementAudit(after),
        ...(note ? { reasonText: note } : {}),
      });
      if (after.enabled !== before.enabled) {
        await this.alertOwners(tx, after.enabled ? 'SWITCH_ON' : 'SWITCH_OFF', after.key);
      }
      return after;
    });
    return placementView(updated);
  }

  async updateRules(request: AdminUpdateAdRulesRequest): Promise<AdminAdConfig> {
    const actor = this.context.user();
    await this.prisma.inTransaction(async (tx) => {
      for (const rule of request.set) {
        const key = {
          format: rule.format,
          countryCode: rule.countryCode ?? ANY_COUNTRY,
          ruleType: rule.ruleType,
        };
        const before = await tx.adPolicyRule.findUnique({ where: { format_countryCode_ruleType: key } });
        const after = await tx.adPolicyRule.upsert({
          where: { format_countryCode_ruleType: key },
          create: { ...key, value: rule.value, updatedById: actor.userId },
          update: { value: rule.value, updatedById: actor.userId },
        });
        this.audit.record(tx, {
          action: 'ads.rule.set',
          entityType: 'ad_policy_rule',
          entityId: after.id,
          before: before ? { ...key, value: before.value } : { ...key, value: null },
          after: { ...key, value: after.value },
          ...(request.note ? { reasonText: request.note } : {}),
        });
      }
      for (const rule of request.remove) {
        const key = { format: rule.format, countryCode: rule.countryCode, ruleType: rule.ruleType };
        const before = await tx.adPolicyRule.findUnique({ where: { format_countryCode_ruleType: key } });
        if (!before) continue;
        await tx.adPolicyRule.delete({ where: { id: before.id } });
        this.audit.record(tx, {
          action: 'ads.rule.remove',
          entityType: 'ad_policy_rule',
          entityId: before.id,
          before: { ...key, value: before.value },
          after: { ...key, value: null },
          ...(request.note ? { reasonText: request.note } : {}),
        });
      }
    });
    return this.config();
  }

  /** Production never serves a unit marked as a test, nor one of Google's samples, whatever its mark says. */
  private refuseTestUnit({
    adUnitId,
    isTestUnit,
    enabled,
  }: Pick<AdPlacement, 'adUnitId' | 'isTestUnit' | 'enabled'>): void {
    if (!this.env.isProduction || !enabled) return;
    if (isTestUnit) {
      throw new AppError('VALIDATION_FAILED', [
        { path: 'body.isTestUnit', code: 'custom', message: 'A test unit cannot serve in production' },
      ]);
    }
    if (isAdmobSampleUnit(adUnitId)) {
      throw new AppError('VALIDATION_FAILED', [
        { path: 'body.adUnitId', code: 'custom', message: 'A sample unit of Google serves only test ads' },
      ]);
    }
  }

  /**
   * One mail to every owner, queued in the transaction of the change, so a change that is rolled back sends nothing
   * (BR-858). Without AdminModule there is no one to send it, and nothing is queued.
   */
  private async alertOwners(
    tx: Tx,
    kind: 'PROVIDER_CHANGED' | 'SWITCH_ON' | 'SWITCH_OFF',
    subject: string,
  ): Promise<void> {
    await this.ports.find<OwnerAlertsPort>(OWNER_ALERTS)?.security(tx, kind, subject);
  }

  private async requireConfigured(tx: Tx, placement: AdPlacement): Promise<void> {
    const provider = await tx.adProvider.findUnique({
      where: { platform_network: { platform: placement.platform, network: placement.network } },
    });
    if (!provider || !this.providers.isConfigured(provider)) {
      throw new AppError('INTEGRATION_AWAITING_CONFIGURATION', {
        integration: placement.network.toLowerCase(),
      });
    }
  }
}

function providerView(row: AdProvider): AdminAdProvider {
  return {
    id: row.id,
    platform: row.platform,
    network: row.network,
    status: row.status,
    verificationMethod: row.verificationMethod,
    proofLevel: adProofLevel(row.verificationMethod),
    contentUnlockApproved: row.contentUnlockApproved,
    clientAttestedAllowed: row.clientAttestedAllowed,
    clientAttestedAllowedAt: isoOrNull(row.clientAttestedAllowedAt),
    policyCheckedAt: isoOrNull(row.policyCheckedAt),
    policySourceUrl: row.policySourceUrl,
    policyNotes: row.policyNotes,
    priority: row.priority,
    config: Object.fromEntries(
      Object.entries((row.config ?? {}) as Record<string, unknown>).filter(
        (entry): entry is [string, string] => typeof entry[1] === 'string',
      ),
    ),
    lastCheckedAt: isoOrNull(row.lastCheckedAt),
    lastError: row.lastError,
    updatedAt: iso(row.updatedAt),
  };
}

function providerAudit(row: AdProvider): Prisma.InputJsonObject {
  return {
    status: row.status,
    contentUnlockApproved: row.contentUnlockApproved,
    clientAttestedAllowed: row.clientAttestedAllowed,
    policySourceUrl: row.policySourceUrl,
    priority: row.priority,
    config: row.config as Prisma.InputJsonObject,
  };
}

function placementView(row: AdPlacement): AdminAdPlacement {
  return {
    id: row.id,
    key: row.key,
    format: row.format,
    platform: row.platform,
    network: row.network,
    adUnitId: row.adUnitId,
    isTestUnit: row.isTestUnit,
    enabled: row.enabled,
    rewardAmount: row.rewardAmount,
    updatedAt: iso(row.updatedAt),
  };
}

function placementAudit(row: AdPlacement): Prisma.InputJsonObject {
  return {
    key: row.key,
    platform: row.platform,
    network: row.network,
    adUnitId: row.adUnitId,
    isTestUnit: row.isTestUnit,
    enabled: row.enabled,
    rewardAmount: row.rewardAmount,
  };
}

function ruleView(row: AdPolicyRule) {
  return {
    format: row.format,
    countryCode: row.countryCode === ANY_COUNTRY ? null : row.countryCode,
    ruleType: row.ruleType,
    value: row.value,
  };
}
