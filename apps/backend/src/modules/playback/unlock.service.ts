import { routes, type ProgressBatchResult, type UnlockRequest, type UnlockResult } from '@platform/contracts';
import { Injectable, Logger } from '@nestjs/common';
import { AppError } from '../../common/errors/app-error';
import type { UserActor } from '../../kernel/context/actor';
import { ContextService, type IdempotencyContext } from '../../kernel/context/request-context';
import { LEGAL_STATE, PortsService, type LegalStatePort } from '../../kernel/ports/ports';
import { contentHash } from '../../kernel/util/canonical-json';
import { AccessService } from '../access/access.service';
import { UsersService } from '../users/users.service';
import { WalletService } from '../wallet/wallet.service';
import type { Watcher } from './owner';
import { PlaybackReads, type WatchableEpisode } from './playback-reads.service';
import { PlaybackService } from './playback.service';

type AutoUnlock = ProgressBatchResult['autoUnlocks'][number];

/** Opening an episode with coins, by hand or at the end of the one before (BR-210, BR-215). */
@Injectable()
export class UnlockService {
  private readonly logger = new Logger(UnlockService.name);

  constructor(
    private readonly context: ContextService,
    private readonly ports: PortsService,
    private readonly wallet: WalletService,
    private readonly playback: PlaybackService,
    private readonly users: UsersService,
    private readonly access: AccessService,
    private readonly reads: PlaybackReads,
  ) {}

  /**
   * The debit commits first. The grant comes afterwards and outside of it, so a refusal such as STREAM_LIMIT answers
   * `playback: null` and never takes the unlock back (ARCHITECTURE 9.2). The key guards the coin facts only: the
   * network mode shapes the grant, which every repeat gets fresh, so a retry after the network changed is the same
   * unlock (BR-354).
   */
  async unlock(
    actor: UserActor,
    episodeId: string,
    { expectedPrice, networkMode }: UnlockRequest,
  ): Promise<UnlockResult> {
    const { countryCode } = this.context.get();
    const { key } = this.context.idempotency();
    const coins = await this.wallet.unlockEpisode({
      user: actor,
      episodeId,
      expectedPrice,
      mode: 'MANUAL',
      countryCode,
      idempotency: {
        key,
        requestHash: contentHash({ route: routes.wallet.unlockEpisode.id, episodeId, expectedPrice }),
      },
    });
    const viewer = await this.users.viewerContext(actor, countryCode);
    const playback = await this.playback.grant(viewer, episodeId, { networkMode }).catch((error: unknown) => {
      if (error instanceof AppError) return null;
      throw error;
    });
    return {
      status: coins.status,
      debited: coins.debited,
      wallet: await this.wallet.balance(actor.userId),
      playback,
    };
  }

  /**
   * BR-215, after the progress transaction: the episode after each one completed for the first time, while the
   * preference is on. Minors never (BR-1403), and nobody while a major version of the terms waits for acceptance
   * (BR-1411): the progress route has no legal gate of its own. Every refusal is silent: the next episode stays locked.
   */
  async afterCompletion(
    actor: Watcher,
    completed: readonly WatchableEpisode[],
    countryCode: string | null,
  ): Promise<AutoUnlock[]> {
    if (actor.kind !== 'user' || completed.length === 0) return [];
    const viewer = await this.users.viewerContext(actor, countryCode);
    if (viewer.isMinor || !(await this.reads.autoUnlockOn(actor.userId))) return [];
    if (await this.ports.require<LegalStatePort>(LEGAL_STATE).hasPending(actor.userId)) return [];
    const next = await this.reads.following(completed.map(({ facts }) => facts));
    const opened: AutoUnlock[] = [];
    for (const episode of next) {
      try {
        const { decision } = await this.access.resolve(viewer, episode.episodeId);
        const offer =
          decision.status === 'LOCKED'
            ? decision.offers.find((candidate) => candidate.type === 'COINS')
            : undefined;
        if (!offer) continue;
        const result = await this.wallet.unlockEpisode({
          user: actor,
          episodeId: episode.episodeId,
          expectedPrice: offer.price,
          mode: 'AUTO',
          countryCode,
          idempotency: autoKey(actor.userId, episode.episodeId),
        });
        if (result.status !== 'UNLOCKED') continue;
        opened.push({
          episodeId: episode.episodeId,
          seriesId: episode.seriesId,
          number: episode.number,
          coinsSpent: result.debited,
          balanceAfter: (await this.wallet.balance(actor.userId)).balance,
        });
      } catch (error) {
        if (!(error instanceof AppError))
          this.logger.error({ err: error, episodeId: episode.episodeId }, 'An auto-unlock failed');
      }
    }
    return opened;
  }
}

const autoKey = (userId: string, episodeId: string): IdempotencyContext => ({
  key: `auto:${userId}:${episodeId}`,
  requestHash: contentHash({ episodeId, mode: 'AUTO' }),
});
