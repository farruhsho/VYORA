import type {
  AdConfig,
  AdEligibility,
  AdEligibilityQuery,
  AdSessionCreated,
  AdSessionRequest,
} from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import { AppError } from '../../common/errors/app-error';
import { AppConfig } from '../../config/app-config.service';
import { Clock } from '../../kernel/clock/clock';
import type { Actor, UserActor } from '../../kernel/context/actor';
import { ContextService } from '../../kernel/context/request-context';
import { SettingsService } from '../../kernel/settings/settings.service';
import { isConsentRequired } from '../../kernel/util/regions';
import { PrismaService } from '../../prisma/prisma.service';
import { AccessService } from '../access/access.service';
import { EntitlementsService } from '../access/entitlements.service';
import { DevicesService } from '../auth/devices.service';
import { UsersService } from '../users/users.service';
import { servableUnits } from './ad-providers.service';
import { RewardedUnlocksService } from './rewarded-unlocks.service';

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
    private readonly entitlements: EntitlementsService,
    private readonly devices: DevicesService,
    private readonly unlocks: RewardedUnlocksService,
  ) {}

  /**
   * Ad units for this person and platform (BR-530..535). Empty for an ad-free plan, without consent where it is needed,
   * on a day without ads and while no network is configured. Interstitials are not built: `interstitial` stays null.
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
    if (actor.kind === 'user' && (await this.isAdFree(actor))) return off('OFF');
    // Whatever the rules of rewarded unlocks say: on such a day no ad of any kind is shown (BR-513, B-16).
    if (await this.unlocks.isDayWithoutAds(countryCode, this.clock.now())) return off('OFF');
    const providers = await this.prisma.adProvider.findMany({ where: { platform, status: 'ACTIVE' } });
    if (providers.length === 0) return off('AWAITING_CONFIGURATION');
    if (isConsentRequired(countryCode)) return off('CONSENT_REQUIRED');
    const placements = await this.prisma.adPlacement.findMany({
      where: {
        platform,
        enabled: true,
        network: { in: providers.map((provider) => provider.network) },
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

  /** A plan without ads (BR-501, BR-530). */
  private async isAdFree(user: UserActor): Promise<boolean> {
    const plan = await this.entitlements.effective(user.userId, this.clock.now());
    return plan.accessUntil !== null && plan.benefits.adExperience === 'AD_FREE';
  }

  async createSession(user: UserActor, request: AdSessionRequest): Promise<AdSessionCreated> {
    if (request.purpose === 'COINS') {
      // Coin ads stay off (BR-517); `ads` does not credit coins.
      throw new AppError('FEATURE_DISABLED', { feature: 'ads.coin_rewards' });
    }
    const { platform, countryCode, idempotency } = this.context.get();
    if (!idempotency) throw new AppError('IDEMPOTENCY_KEY_REQUIRED');
    if ((await this.isAdFree(user)) && !(await this.settings.get('ads.rewarded.allow_premium'))) {
      throw new AppError('AD_NOT_ELIGIBLE');
    }
    const deviceId = user.deviceId ?? (await this.devices.current())?.id ?? null;
    return this.unlocks.start(user, {
      episodeId: request.episodeId,
      bundleId: request.bundleId ?? null,
      platform,
      deviceId,
      countryCode,
      idempotency,
    });
  }
}
