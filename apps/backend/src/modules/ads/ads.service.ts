import type {
  AdConfig,
  AdEligibility,
  AdEligibilityQuery,
  AdSession,
  AdSessionCreated,
  AdSessionReportRequest,
  AdSessionRequest,
} from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import { AppError } from '../../common/errors/app-error';
import { AppConfig } from '../../config/app-config.service';
import { Clock } from '../../kernel/clock/clock';
import type { Actor, UserActor } from '../../kernel/context/actor';
import { ContextService } from '../../kernel/context/request-context';
import { SettingsService } from '../../kernel/settings/settings.service';
import { PrismaService } from '../../prisma/prisma.service';
import { AccessService } from '../access/access.service';
import { DevicesService } from '../auth/devices.service';
import { UsersService } from '../users/users.service';
import { AdFreePlans } from './ad-free-plans';
import { servableUnits } from './ad-providers.service';
import { RewardedUnlocksService } from './rewarded-unlocks.service';
import { TestAdNetwork } from './test-ad-network';

/** The routes of the viewer: what the client may show, whether it may start a rewarded ad, and starting one. */
@Injectable()
export class AdsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly context: ContextService,
    private readonly env: AppConfig,
    private readonly settings: SettingsService,
    private readonly users: UsersService,
    private readonly access: AccessService,
    private readonly plans: AdFreePlans,
    private readonly devices: DevicesService,
    private readonly unlocks: RewardedUnlocksService,
    private readonly testNetwork: TestAdNetwork,
  ) {}

  /**
   * What the ad SDK reported (BR-506). It never unlocks by itself; for the TEST ad of a development stand the server then
   * acts as the network and proves an ad it saw on screen long enough (test-ad-network.ts).
   */
  async report(user: UserActor, adSessionId: string, event: AdSessionReportRequest): Promise<AdSession> {
    const view = await this.unlocks.report(user, adSessionId, event);
    return this.testNetwork.afterReport(user, adSessionId, event, view);
  }

  /**
   * Ad units for this person and platform (BR-530..535). Empty for an ad-free plan, on a day without ads and while no
   * network is configured. Where a consent form applies the units come too: the app shows the form of the network before
   * an ad and sends its answer with the ad session, which refuses an ad without one (BR-1404). `nonPersonalizedOnly`
   * holds the choice stored so far. Interstitials are not built: `interstitial` stays null.
   */
  async config(actor: Actor): Promise<AdConfig> {
    const { platform, countryCode } = this.context.get();
    const viewer = await this.users.viewerContext(actor, countryCode);
    const nonPersonalizedOnly = viewer.isMinor || !viewer.personalizedAds;
    const off = (status: AdConfig['status']): AdConfig => ({
      status,
      nonPersonalizedOnly,
      placements: [],
      interstitial: null,
    });
    if (!(await this.settings.flag('ads', { countryCode }))) return off('OFF');
    // A plan without ads keeps only the rewarded units, and only where the owner allows them (BR-532).
    const isAdFree = actor.kind === 'user' && (await this.plans.isAdFree(actor.userId, this.clock.now()));
    if (isAdFree && !(await this.plans.allowsRewarded())) return off('OFF');
    // Whatever the rules of rewarded unlocks say: on such a day no ad of any kind is shown (BR-513, B-16).
    if (await this.unlocks.isDayWithoutAds(countryCode, this.clock.now())) return off('OFF');
    // The TEST network of a development stand is SANDBOX and counts only there (test-ad-network.ts).
    const providers = await this.prisma.adProvider.findMany({
      where: {
        platform,
        OR: [
          { status: 'ACTIVE', network: { not: 'TEST_WEB' } },
          ...(this.env.adsTestNetworkEnabled ? [{ network: 'TEST_WEB' as const, status: { in: ['ACTIVE' as const, 'SANDBOX' as const] } }] : []),
        ],
      },
    });
    if (providers.length === 0) return off('AWAITING_CONFIGURATION');
    const placements = await this.prisma.adPlacement.findMany({
      where: {
        platform,
        enabled: true,
        network: { in: providers.map((provider) => provider.network) },
        ...(isAdFree ? { format: 'REWARDED' as const } : {}),
        ...servableUnits(this.env.isProduction),
      },
      orderBy: [{ key: 'asc' }, { id: 'asc' }],
    });
    return {
      status: 'ACTIVE',
      nonPersonalizedOnly,
      placements: placements.map(({ key, format, network, adUnitId, isTestUnit }) => ({
        key,
        format,
        network,
        adUnitId,
        isTestUnit,
      })),
      interstitial: null,
    };
  }

  /** May this person start a rewarded ad now, and if not why (BR-216, BR-217). Coin ads are switched off (BR-517). */
  async eligibility(user: UserActor, query: AdEligibilityQuery): Promise<AdEligibility> {
    const at = this.clock.now();
    const quota = await this.unlocks.quota(user.userId, at);
    const answer = (reason: AdEligibility['reason'], retryAt: string | null = null): AdEligibility => ({
      isEligible: reason === null,
      reason,
      retryAt,
      rewardCoins: 0,
      quota,
    });
    if (query.purpose === 'COINS' || query.bundleId !== undefined) return answer('NOT_OFFERED');
    const viewer = await this.users.viewerContext(user, this.context.get().countryCode);
    const { decision } = await this.access.resolve(viewer, query.episodeId);
    if (decision.status === 'ALLOW') return answer('ALREADY_ENTITLED');
    if (decision.status === 'DENY') return answer('NOT_OFFERED');
    const offer = decision.offers.find((item) => item.type === 'REWARDED_AD');
    if (!offer) return answer('NOT_OFFERED');
    return answer(offer.blockedBy, offer.retryAt);
  }

  async createSession(user: UserActor, request: AdSessionRequest): Promise<AdSessionCreated> {
    if (request.purpose === 'COINS') {
      // Coin ads stay off (BR-517); `ads` does not credit coins.
      throw new AppError('FEATURE_DISABLED', { feature: 'ads.coin_rewards' });
    }
    const { platform, countryCode, idempotency } = this.context.get();
    if (!idempotency) throw new AppError('IDEMPOTENCY_KEY_REQUIRED');
    const deviceId = user.deviceId ?? (await this.devices.current())?.id ?? null;
    return this.unlocks.start(user, {
      episodeId: request.episodeId,
      bundleId: request.bundleId ?? null,
      platform,
      deviceId,
      countryCode,
      adConsent: request.adConsent ?? null,
      idempotency,
    });
  }
}
