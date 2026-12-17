import type { AccessDecision } from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import { Clock } from '../../kernel/clock/clock';
import { PortsService } from '../../kernel/ports/ports';
import { AccessService } from '../access/access.service';
import { WALLET_STATE, type WalletStatePort } from '../access/access.types';
import { EntitlementsService } from '../access/entitlements.service';
import type { ViewerContext } from '../users/users.types';

/** Limit of one `resolveMany` call (BR-201). */
const BATCH = 100;

/** Lock states for lists of any length. The decision itself is always made by `access`. */
@Injectable()
export class LockStates {
  constructor(
    private readonly clock: Clock,
    private readonly access: AccessService,
    private readonly entitlements: EntitlementsService,
    private readonly ports: PortsService,
  ) {}

  /** Episodes that are not public are missing in the answer. */
  async decide(viewer: ViewerContext, episodeIds: readonly string[]): Promise<Map<string, AccessDecision>> {
    const decisions = new Map<string, AccessDecision>();
    for (let start = 0; start < episodeIds.length; start += BATCH) {
      const part = await this.access.resolveMany(viewer, episodeIds.slice(start, start + BATCH));
      for (const [id, decision] of part) decisions.set(id, decision);
    }
    return decisions;
  }

  /** Tells for a price whether this person can open the episode now: with coins, or because they have a plan (BR-904). */
  async affordable(
    viewer: ViewerContext,
    decisions: readonly AccessDecision[],
  ): Promise<(price: number | null) => boolean> {
    const { actor } = viewer;
    const isAsked = decisions.some(({ status }) => status === 'LOCKED' || status === 'LOCKED_PREMIUM');
    if (!isAsked || actor.kind !== 'user') return () => false;
    const [plan, wallet] = await Promise.all([
      this.entitlements.effective(actor.userId, this.clock.now()),
      this.ports.find<WalletStatePort>(WALLET_STATE)?.stateOf(actor.userId),
    ]);
    const spendable = wallet && !wallet.isFrozen ? wallet.spendable : 0;
    return (price) => plan.accessUntil !== null || (price !== null && price <= spendable);
  }
}
