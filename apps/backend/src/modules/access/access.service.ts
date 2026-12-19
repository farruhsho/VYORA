import type { AccessDecision, AccessOffer, AccessResult } from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import { AppError, notFound } from '../../common/errors/app-error';
import type { Tx } from '../../prisma/prisma.service';
import { Clock } from '../../kernel/clock/clock';
import { PortsService } from '../../kernel/ports/ports';
import { isoOrNull } from '../../kernel/util/time';
import { CatalogService } from '../catalog/catalog.service';
import type { EpisodeAccessFacts } from '../catalog/catalog.types';
import type { ViewerContext } from '../users/users.types';
import {
  NO_GRANTS,
  decideWithGrants,
  decideWithoutGrants,
  wasNeverPublic,
  type Verdict,
} from './access-rules';
import {
  AdOfferPolicy,
  CoinOfferPolicy,
  PlanOfferPolicy,
  WALLET_STATE,
  type OfferPolicy,
  type QualityHeight,
  type ResolvedAccess,
  type WalletStatePort,
} from './access.types';
import { EntitlementsService } from './entitlements.service';
import { GrantsRepository } from './grants.repository';

/** BR-201: one statement answers for a whole feed page. A longer list is a mistake of the caller. */
const MAX_EPISODES = 100;
/** Any of the three methods, with the offers it makes. */
interface AnyPolicy {
  offers(...args: Parameters<OfferPolicy<'COINS'>['offers']>): Promise<ReadonlyMap<string, AccessOffer>>;
}
/** Order of the buttons on the locked sheet (BR-202). */
const OFFER_ORDER = ['COINS', 'REWARDED_AD', 'PREMIUM'] as const;

/**
 * The one place that decides who may watch what, and which offers open the rest (BR-200, BR-201). The rules are in
 * `access-rules.ts`; this class collects the facts for them.
 */
@Injectable()
export class AccessService {
  constructor(
    private readonly clock: Clock,
    private readonly catalog: CatalogService,
    private readonly grants: GrantsRepository,
    private readonly entitlements: EntitlementsService,
    private readonly ads: AdOfferPolicy,
    private readonly coins: CoinOfferPolicy,
    private readonly plans: PlanOfferPolicy,
    private readonly ports: PortsService,
  ) {}

  /**
   * NOT_FOUND when the episode was never public. With `tx` nothing comes from a cache. `offerGate` goes unchanged to the
   * REWARDED_AD method, for a caller that read its gate before it took a lock (see `OfferOptions`).
   */
  async resolve(
    viewer: ViewerContext,
    episodeId: string,
    { tx, offerGate }: { tx?: Tx; offerGate?: unknown } = {},
  ): Promise<ResolvedAccess> {
    const facts = tx
      ? await this.catalog.episodeFactsInTx(tx, episodeId)
      : (await this.catalog.episodeFacts([episodeId])).get(episodeId);
    if (!facts || wasNeverPublic(facts)) throw notFound('episode');
    const at = this.clock.now();
    const early = decideWithoutGrants(viewer, facts, at);
    const held = early === null ? await this.grants.of(viewer, [facts], at, tx) : null;
    const verdict = early ?? decideWithGrants(viewer, facts, held?.byEpisode.get(episodeId) ?? NO_GRANTS, at);
    // A free episode needs no grant, but the plan of the person still decides about the picture.
    const planHeight = held
      ? held.planHeight
      : verdict.status === 'ALLOW'
        ? await this.grants.planHeight(viewer, at, tx)
        : null;
    const [decision] = await this.withOffers(viewer, [{ facts, verdict }], at, tx, offerGate);
    const free = await this.entitlements.freePlan(tx);
    return {
      decision: decision!,
      facts,
      maxHeight: Math.max(free.maxQualityHeight, planHeight ?? 0) as QualityHeight,
    };
  }

  /** Decisions for a list of at most 100 episodes. Unknown and never published ones are missing in the answer. */
  async resolveMany(
    viewer: ViewerContext,
    episodeIds: readonly string[],
  ): Promise<Map<string, AccessDecision>> {
    const ids = [...new Set(episodeIds)];
    if (ids.length > MAX_EPISODES) throw new Error(`resolveMany takes ${MAX_EPISODES} episodes at most`);
    if (ids.length === 0) return new Map();
    const at = this.clock.now();
    const known = [...(await this.catalog.episodeFacts(ids)).values()].filter((f) => !wasNeverPublic(f));
    const early = new Map(known.map((facts) => [facts.episodeId, decideWithoutGrants(viewer, facts, at)]));
    const held = await this.grants.of(
      viewer,
      known.filter((facts) => early.get(facts.episodeId) === null),
      at,
    );
    const decided = known.map((facts) => ({
      facts,
      verdict:
        early.get(facts.episodeId) ??
        decideWithGrants(viewer, facts, held.byEpisode.get(facts.episodeId) ?? NO_GRANTS, at),
    }));
    const decisions = await this.withOffers(viewer, decided, at);
    return new Map(decided.map(({ facts }, index) => [facts.episodeId, decisions[index]!]));
  }

  /** Everything the locked sheet shows (V11). */
  async describe(viewer: ViewerContext, episodeId: string): Promise<AccessResult> {
    const { decision, facts } = await this.resolve(viewer, episodeId);
    const wallet =
      viewer.actor.kind === 'user'
        ? await this.ports.find<WalletStatePort>(WALLET_STATE)?.stateOf(viewer.actor.userId)
        : undefined;
    return {
      episodeId,
      seriesId: facts.seriesId,
      number: facts.sequenceIndex,
      decision,
      spendableCoins: wallet && !wallet.isFrozen ? wallet.spendable : null,
      isWalletFrozen: wallet?.isFrozen ?? false,
    };
  }

  /** The refusal of a decision that is not ALLOW. */
  toError(decision: AccessDecision): AppError {
    switch (decision.status) {
      case 'DENY':
        return new AppError(decision.reason);
      case 'LOCKED':
      case 'LOCKED_PREMIUM':
        return new AppError('ENTITLEMENT_REQUIRED', {
          status: decision.status,
          requiresAccount: decision.requiresAccount,
        });
      case 'ALLOW':
        throw new Error('An allowed episode has no error');
    }
  }

  /** Asks each registered method once for all locked episodes. A method without a module offers nothing. */
  private async withOffers(
    viewer: ViewerContext,
    items: readonly { facts: EpisodeAccessFacts; verdict: Verdict }[],
    at: Date,
    tx?: Tx,
    offerGate?: unknown,
  ): Promise<AccessDecision[]> {
    const policies: Record<AccessOffer['type'], AnyPolicy[]> = {
      COINS: this.coins.values(),
      REWARDED_AD: this.ads.values(),
      PREMIUM: this.plans.values(),
    };
    const offers = new Map<string, AccessOffer[]>();
    for (const type of OFFER_ORDER) {
      const asked = items.filter(({ verdict }) => 'ask' in verdict && verdict.ask.includes(type));
      const [policy] = policies[type];
      if (!policy || asked.length === 0) continue;
      const answer = await policy.offers(
        viewer,
        asked.map(({ facts }) => facts),
        {
          at,
          ...(tx ? { tx } : {}),
          ...(type === 'REWARDED_AD' && offerGate !== undefined ? { offerGate } : {}),
        },
      );
      for (const { facts } of asked) {
        const offer = answer.get(facts.episodeId);
        if (offer) offers.set(facts.episodeId, [...(offers.get(facts.episodeId) ?? []), offer]);
      }
    }
    return items.map(({ facts, verdict }) => toDecision(verdict, offers.get(facts.episodeId) ?? []));
  }
}

function toDecision(verdict: Verdict, offers: AccessOffer[]): AccessDecision {
  switch (verdict.status) {
    case 'ALLOW':
      return { status: 'ALLOW', source: verdict.source, until: isoOrNull(verdict.until) };
    case 'DENY':
      return verdict;
    case 'LOCKED':
      return { status: 'LOCKED', requiresAccount: verdict.requiresAccount, offers };
    case 'LOCKED_PREMIUM':
      return {
        status: 'LOCKED_PREMIUM',
        requiresAccount: verdict.requiresAccount,
        reason: verdict.reason,
        opensAt: isoOrNull(verdict.opensAt),
        offers,
      };
  }
}
