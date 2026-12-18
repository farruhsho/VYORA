import { routes } from '@platform/contracts';
import { Controller } from '@nestjs/common';
import type { Actor, UserActor } from '../../kernel/context/actor';
import { CurrentActor, CurrentUser } from '../../kernel/context/request-context';
import { Input, Route, type RouteInput } from '../../kernel/http/route.decorator';
import { AdsAdminService } from './ads-admin.service';
import { AdsService } from './ads.service';
import { RewardPoliciesService } from './reward-policies.service';
import { RewardedUnlocksAdmin } from './rewarded-unlocks.admin';
import { RewardedUnlocksService } from './rewarded-unlocks.service';

const { wallet, admin, finance } = routes;

@Controller()
export class AdsController {
  constructor(
    private readonly ads: AdsService,
    private readonly unlocks: RewardedUnlocksService,
  ) {}

  @Route(wallet.getAdConfig)
  getAdConfig(@CurrentActor() actor: Actor) {
    return this.ads.config(actor);
  }

  @Route(wallet.getAdEligibility)
  getAdEligibility(@CurrentUser() user: UserActor, @Input() { query }: RouteInput<typeof wallet.getAdEligibility>) {
    return this.ads.eligibility(user, query);
  }

  @Route(wallet.createAdSession, { keyStore: 'rewarded_unlocks' })
  createAdSession(@CurrentUser() user: UserActor, @Input() { body }: RouteInput<typeof wallet.createAdSession>) {
    return this.ads.createSession(user, body);
  }

  @Route(wallet.getAdSession)
  getAdSession(@CurrentUser() user: UserActor, @Input() { params }: RouteInput<typeof wallet.getAdSession>) {
    return this.unlocks.ownView(user, params.adSessionId);
  }

  @Route(wallet.reportAdSession)
  reportAdSession(
    @CurrentUser() user: UserActor,
    @Input() { params, body }: RouteInput<typeof wallet.reportAdSession>,
  ) {
    return this.unlocks.report(user, params.adSessionId, body);
  }
}

@Controller()
export class AdsAdminController {
  constructor(
    private readonly admin: AdsAdminService,
    private readonly policies: RewardPoliciesService,
    private readonly unlocks: RewardedUnlocksAdmin,
  ) {}

  @Route(admin.listRewardPolicies)
  listRewardPolicies(@Input() { query }: RouteInput<typeof admin.listRewardPolicies>) {
    return this.policies.list(query.includeRetired);
  }

  @Route(admin.setRewardPolicy)
  setRewardPolicy(@Input() { body }: RouteInput<typeof admin.setRewardPolicy>) {
    return this.policies.set(body);
  }

  @Route(admin.retireRewardPolicy)
  retireRewardPolicy(@Input() { params, body }: RouteInput<typeof admin.retireRewardPolicy>) {
    return this.policies.retire(params.rewardPolicyId, body);
  }

  @Route(admin.getAdConfig)
  getAdConfig() {
    return this.admin.config();
  }

  @Route(admin.updateAdProvider)
  updateAdProvider(@Input() { params, body }: RouteInput<typeof admin.updateAdProvider>) {
    return this.admin.updateProvider(params.adProviderId, body);
  }

  @Route(admin.createAdPlacement)
  createAdPlacement(@Input() { body }: RouteInput<typeof admin.createAdPlacement>) {
    return this.admin.createPlacement(body);
  }

  @Route(admin.updateAdPlacement)
  updateAdPlacement(@Input() { params, body }: RouteInput<typeof admin.updateAdPlacement>) {
    return this.admin.updatePlacement(params.placementId, body);
  }

  @Route(admin.updateAdRules)
  updateAdRules(@Input() { body }: RouteInput<typeof admin.updateAdRules>) {
    return this.admin.updateRules(body);
  }

  @Route(finance.listRewardedUnlocks)
  listRewardedUnlocks(@Input() { query }: RouteInput<typeof finance.listRewardedUnlocks>) {
    return this.unlocks.list(query);
  }

  @Route(finance.reverseRewardedUnlock)
  reverseRewardedUnlock(@Input() { params, body }: RouteInput<typeof finance.reverseRewardedUnlock>) {
    return this.unlocks.reverse(params.rewardedUnlockId, body);
  }
}
