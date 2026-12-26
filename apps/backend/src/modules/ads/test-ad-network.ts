import type { AdSession, AdSessionReportRequest } from '@platform/contracts';
import { Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { AppError } from '../../common/errors/app-error';
import { AppConfig } from '../../config/app-config.service';
import { Clock } from '../../kernel/clock/clock';
import type { UserActor } from '../../kernel/context/actor';
import { SECOND } from '../../kernel/util/time';
import { PrismaService } from '../../prisma/prisma.service';
import { AdProvidersService } from './ad-providers.service';
import type { VerifiedAdEvent } from './ads.types';
import { RewardedUnlocksService } from './rewarded-unlocks.service';

/** The network of the TEST ad. Web only: the apps test with the sample units of AdMob. */
export const TEST_NETWORK = 'TEST_WEB' as const;
/** Its one rewarded unit. Not an id of any real network, and always a test unit. */
export const TEST_AD_UNIT = 'dastovia-test/rewarded-web';
/** How long the TEST ad must have been on screen, by the clock of this server, before it counts. The web shows 12 s. */
export const TEST_AD_MIN_SECONDS = 10;

/**
 * The TEST ad network of a development stand (network TEST_WEB). A stand has no account with a real network, so the
 * whole rewarded unlock (BR-214 to BR-219) could not be walked there. This network plays the part of the network: the web
 * shows a clearly labelled TEST ad, and when the browser reports it EARNED this server, which saw it SHOWN, decides
 * itself whether it was on screen long enough and then hands its proof to `RewardedUnlocksService.complete`, the same
 * path a signed AdMob callback takes. No proof from the client is accepted, so there is nothing to forge.
 *
 * Never in production (`AppConfig.adsTestNetworkEnabled`): the environment check refuses ADS_TEST_NETWORK there, the
 * offer leaves the network out, and `prove` refuses. Outside production it needs ADS_TEST_NETWORK=1. Every row it
 * touches is a test row: its unit is a test unit, so the session and the unlock are `is_test`.
 */
@Injectable()
export class TestAdNetwork implements OnApplicationBootstrap {
  private readonly logger = new Logger(TestAdNetwork.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfig,
    private readonly clock: Clock,
    private readonly providers: AdProvidersService,
    private readonly unlocks: RewardedUnlocksService,
  ) {}

  /** With the switch on, the provider and its rewarded unit exist and are enabled; nothing happens otherwise. */
  async onApplicationBootstrap(): Promise<void> {
    if (this.config.isProduction) {
      const left = await this.prisma.adProvider.count({ where: { network: TEST_NETWORK, status: { not: 'DISABLED' } } });
      if (left > 0) this.logger.error('A TEST ad provider is not disabled in production; it is ignored');
      return;
    }
    if (!this.config.adsTestNetworkEnabled) return;
    await this.enable();
  }

  /** Idempotent. The provider is SANDBOX: the panel shows it as a test, and its proof is this server. */
  async enable(): Promise<void> {
    if (!this.config.adsTestNetworkEnabled) throw new AppError('FEATURE_DISABLED', { feature: 'ads.test_network' });
    const now = this.clock.now();
    const provider = {
      status: 'SANDBOX' as const,
      verificationMethod: 'SIGNED_CALLBACK' as const,
      contentUnlockApproved: true,
      policyCheckedAt: now,
      policySourceUrl: 'https://dastovia.local/docs/test-ad-network',
      policyNotes: 'Development stand only: the TEST ad of this server. Production refuses it.',
    };
    await this.prisma.adProvider.upsert({
      where: { platform_network: { platform: 'WEB', network: TEST_NETWORK } },
      create: { platform: 'WEB', network: TEST_NETWORK, priority: 1000, ...provider },
      update: provider,
    });
    await this.prisma.adPlacement.upsert({
      where: { network_adUnitId: { network: TEST_NETWORK, adUnitId: TEST_AD_UNIT } },
      create: {
        key: 'episode_unlock',
        format: 'REWARDED',
        platform: 'WEB',
        network: TEST_NETWORK,
        adUnitId: TEST_AD_UNIT,
        isTestUnit: true,
        enabled: true,
      },
      update: { enabled: true, isTestUnit: true },
    });
    await this.providers.refresh();
  }

  /**
   * After a report of the browser: an EARNED TEST ad that was on screen for `TEST_AD_MIN_SECONDS` gets its proof. Any
   * other report, and any other network, is left alone. Returns the session as it is afterwards.
   */
  async afterReport(user: UserActor, adSessionId: string, event: AdSessionReportRequest, view: AdSession): Promise<AdSession> {
    if (event.event !== 'EARNED') return view;
    const session = await this.prisma.adSession.findFirst({
      where: { id: adSessionId, userId: user.userId, purpose: 'CONTENT_UNLOCK' },
      include: { rewardedUnlock: true },
    });
    if (!session || session.network !== TEST_NETWORK) return view;
    const proof = this.proofOf(session);
    if (!proof) return view;
    await this.unlocks.complete(proof);
    return this.unlocks.ownView(user, adSessionId);
  }

  /**
   * The proof of the TEST network for one session, or null when the ad does not count (yet). Refused outside a stand
   * with the switch on: production never proves a TEST ad, whatever its rows say.
   */
  proofOf(session: {
    id: string;
    userId: string;
    network: string;
    adUnitId: string;
    isTest: boolean;
    providerTransactionId: string | null;
    rewardedUnlock: { status: string; adShownAt: Date | null; clientCompletedAt: Date | null } | null;
  }): VerifiedAdEvent | null {
    if (!this.config.adsTestNetworkEnabled) {
      throw new AppError('INTEGRATION_AWAITING_CONFIGURATION', { integration: 'ads.test_network' });
    }
    if (session.network !== TEST_NETWORK || session.adUnitId !== TEST_AD_UNIT || !session.isTest) return null;
    const attempt = session.rewardedUnlock;
    // Proven once; an attempt that is no longer waiting for its proof gets none.
    if (session.providerTransactionId !== null || !attempt || attempt.status !== 'VERIFICATION_PENDING') return null;
    const shown = attempt.adShownAt;
    const ended = attempt.clientCompletedAt ?? this.clock.now();
    if (!shown || ended.getTime() - shown.getTime() < TEST_AD_MIN_SECONDS * SECOND) {
      this.logger.warn({ adSessionId: session.id }, 'TEST ad reported earned before it could have ended: no proof');
      return null;
    }
    return {
      network: TEST_NETWORK,
      providerEventId: `test_${session.id}`,
      adSessionId: session.id,
      userId: session.userId,
      adUnit: session.adUnitId,
      occurredAt: ended,
      isTest: true,
    };
  }
}
