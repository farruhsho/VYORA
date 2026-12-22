import type { AdNetwork, ClientPlatform, IntegrationStatus } from '@platform/contracts';
import { Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import type { AdProvider, Prisma } from '@prisma/client';
import { AppError } from '../../common/errors/app-error';
import { AppConfig } from '../../config/app-config.service';
import { Clock } from '../../kernel/clock/clock';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { ADMOB_SAMPLE_PUBLISHER } from './admob';
import type { AdNetworkSpec, NoNetworkReason, UnlockNetwork } from './ads.types';

/**
 * What this server can do with each network (BR-503, BR-520). Ad Manager and AppLixir sign their callbacks too, but their
 * format is only built after a real callback was captured with an account; until then they wait for configuration.
 */
export const AD_NETWORKS: Readonly<Record<AdNetwork, AdNetworkSpec>> = {
  ADMOB: { verification: 'SIGNED_CALLBACK', isBuilt: true, requiredConfig: ['appId'] },
  GAM_APP: { verification: 'SIGNED_CALLBACK', isBuilt: false, requiredConfig: ['networkCode'] },
  GAM_WEB: { verification: 'SIGNED_CALLBACK', isBuilt: false, requiredConfig: ['networkCode'] },
  APPLIXIR_WEB: { verification: 'SIGNED_CALLBACK', isBuilt: false, requiredConfig: ['zoneId'] },
  YANDEX_WEB: { verification: 'NONE', isBuilt: true, requiredConfig: [] },
  // The TEST ad of a development stand, proven by this server (test-ad-network.ts). Never in production.
  TEST_WEB: { verification: 'SIGNED_CALLBACK', isBuilt: true, requiredConfig: [] },
};

/** How old the copy for the synchronous status of the callback intake may be in another process. */
const SNAPSHOT_MS = 30_000;

/** Ad units that may serve here: production never serves one marked as a test, nor one of Google's samples. */
export const servableUnits = (isProduction: boolean): Prisma.AdPlacementWhereInput =>
  isProduction ? { isTestUnit: false, NOT: { adUnitId: { startsWith: ADMOB_SAMPLE_PUBLISHER } } } : {};

/** The rows of `ad_providers` and the question which network may open content where. */
@Injectable()
export class AdProvidersService implements OnApplicationBootstrap {
  private readonly logger = new Logger(AdProvidersService.name);
  private snapshot: { at: number; rows: readonly AdProvider[] } = { at: 0, rows: [] };

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfig,
    private readonly clock: Clock,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.refresh();
  }

  async refresh(): Promise<void> {
    this.snapshot = { at: this.clock.now().getTime(), rows: await this.prisma.adProvider.findMany() };
  }

  /**
   * A network that is not built, or lacks a public id, is waiting for configuration whatever its row says. The TEST network
   * counts only on a development stand with ADS_TEST_NETWORK on, never in production.
   */
  isConfigured(provider: Pick<AdProvider, 'network' | 'config'>): boolean {
    if (provider.network === 'TEST_WEB' && !this.config.adsTestNetworkEnabled) return false;
    const spec = AD_NETWORKS[provider.network];
    const config = (provider.config ?? {}) as Record<string, unknown>;
    return spec.isBuilt && spec.requiredConfig.every((key) => typeof config[key] === 'string' && config[key] !== '');
  }

  /**
   * Synchronous, for the callback intake: the best state of the network on any platform. The copy is at most 30 s old in
   * another process; `requireCallbacks` checks the database again before anything is stored.
   */
  callbackStatus(network: AdNetwork): IntegrationStatus {
    if (this.clock.now().getTime() - this.snapshot.at > SNAPSHOT_MS) {
      this.refresh().catch((error: unknown) => this.logger.error({ err: error }, 'Ad providers were not read'));
    }
    if (!this.config.get('ADS_SSV_ENABLED')) return 'DISABLED';
    return bestStatus(this.snapshot.rows.filter((row) => row.network === network), this.config.isProduction);
  }

  async requireCallbacks(network: AdNetwork): Promise<void> {
    const rows = await this.prisma.adProvider.findMany({ where: { network } });
    const status = bestStatus(rows, this.config.isProduction);
    if (status !== 'ACTIVE' && status !== 'SANDBOX') {
      throw new AppError('INTEGRATION_AWAITING_CONFIGURATION', { integration: network.toLowerCase() });
    }
  }

  /**
   * The network that may open content on this platform now, with an enabled rewarded unit: ACTIVE (SANDBOX only for test
   * accounts outside production, or the TEST network of a stand for anybody there), approved by the owner, and with a proof of the view or the owner's acceptance without
   * one (BR-520, BR-521). Production never serves a test unit or a sample of Google.
   */
  async forUnlock(
    platform: ClientPlatform,
    { isTest, tx }: { isTest: boolean; tx?: Tx },
  ): Promise<UnlockNetwork | { reason: NoNetworkReason }> {
    const db = tx ?? this.prisma;
    const rows = await db.adProvider.findMany({ where: { platform }, orderBy: [{ priority: 'asc' }, { id: 'asc' }] });
    const live = rows.filter(
      (row) =>
        this.isConfigured(row) &&
        (row.status === 'ACTIVE' ||
          (row.status === 'SANDBOX' && (isTest || row.network === 'TEST_WEB') && !this.config.isProduction)),
    );
    if (live.length === 0) {
      return { reason: rows.some((row) => row.status !== 'DISABLED') ? 'AWAITING_CONFIGURATION' : 'NO_NETWORK' };
    }
    const approved = live.filter(
      (row) => row.contentUnlockApproved && (row.verificationMethod !== 'NONE' || row.clientAttestedAllowed),
    );
    for (const provider of approved) {
      const placement = await db.adPlacement.findFirst({
        where: {
          platform,
          network: provider.network,
          format: 'REWARDED',
          enabled: true,
          ...servableUnits(this.config.isProduction),
        },
        orderBy: { createdAt: 'asc' },
        select: { id: true, key: true, adUnitId: true, isTestUnit: true },
      });
      if (placement) return { provider, placement };
    }
    return { reason: approved.length === 0 ? 'NOT_APPROVED' : 'NO_NETWORK' };
  }
}

function bestStatus(rows: readonly AdProvider[], isProduction: boolean): IntegrationStatus {
  if (rows.some((row) => row.status === 'ACTIVE')) return 'ACTIVE';
  if (!isProduction && rows.some((row) => row.status === 'SANDBOX')) return 'SANDBOX';
  return rows.some((row) => row.status === 'DISABLED') ? 'DISABLED' : 'AWAITING_CONFIGURATION';
}
