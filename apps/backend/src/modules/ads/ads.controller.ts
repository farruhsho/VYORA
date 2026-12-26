import { routes } from '@platform/contracts';
import { Controller } from '@nestjs/common';
import type { Actor, UserActor } from '../../kernel/context/actor';
import { AppError } from '../../common/errors/app-error';
import { CurrentActor } from '../../kernel/context/request-context';
import { Input, Route, type RouteInput } from '../../kernel/http/route.decorator';
import { AdsAdminService } from './ads-admin.service';
import { AdsService } from './ads.service';
import { GuestRewardedUnlocks } from './guest-rewarded-unlocks.service';
import { RewardPoliciesService } from './reward-policies.service';
import { RewardedUnlocksAdmin } from './rewarded-unlocks.admin';
import { RewardedUnlocksService } from './rewarded-unlocks.service';

const { wallet, admin, finance } = routes;

@Controller()
export class AdsController {
  constructor(
    private readonly ads: AdsService,
    private readonly unlocks: RewardedUnlocksService,
    private readonly guests: GuestRewardedUnlocks,
  ) {}

  @Route(wallet.getAdConfig)
  getAdConfig(@CurrentActor() actor: Actor) {
    return this.ads.config(actor);
  }

  @Route(wallet.getAdEligibility)
  getAdEligibility(@CurrentActor() actor: Actor, @Input() { query }: RouteInput<typeof wallet.getAdEligibility>) {
    if (actor.kind === 'guest') return this.guests.eligibility(actor, query);
    return this.ads.eligibility(asUser(actor), query);
  }

  @Route(wallet.createAdSession, { keyStore: 'rewarded_unlocks' })
  createAdSession(@CurrentActor() actor: Actor, @Input() { body }: RouteInput<typeof wallet.createAdSession>) {
    if (actor.kind === 'guest') return this.guests.start(actor, body);
    return this.ads.createSession(asUser(actor), body);
  }

  @Route(wallet.getAdSession)
  getAdSession(@CurrentActor() actor: Actor, @Input() { params }: RouteInput<typeof wallet.getAdSession>) {
    if (actor.kind === 'guest') return this.guests.ownView(actor, params.adSessionId);
    return this.unlocks.ownView(asUser(actor), params.adSessionId);
  }

  @Route(wallet.reportAdSession)
  reportAdSession(
    @CurrentActor() actor: Actor,
    @Input() { params, body }: RouteInput<typeof wallet.reportAdSession>,
  ) {
    if (actor.kind === 'guest') return this.guests.report(actor, params.adSessionId, body);
    return this.ads.report(asUser(actor), params.adSessionId, body);
  }
}

/** The four routes of rewarded ads take guests (D-035); everybody else needs an account. */
function asUser(actor: Actor): UserActor {
  if (actor.kind !== 'user') throw new AppError('UNAUTHORIZED');
  return actor;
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
