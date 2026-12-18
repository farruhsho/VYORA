import { routes } from '@platform/contracts';
import { Controller } from '@nestjs/common';
import type { UserActor } from '../../kernel/context/actor';
import { CurrentUser, Ctx, type RequestContext } from '../../kernel/context/request-context';
import { Input, Route, type RouteInput } from '../../kernel/http/route.decorator';
import { WalletReads } from './wallet-reads.service';
import { WalletService } from './wallet.service';

const api = routes.wallet;

/** Balance, history and unlocked titles. The coin unlock itself is a route of `playback`, which adds the grant. */
@Controller()
export class WalletController {
  constructor(
    private readonly wallet: WalletService,
    private readonly reads: WalletReads,
  ) {}

  @Route(api.getWallet)
  getWallet(@CurrentUser() actor: UserActor) {
    return this.wallet.balance(actor.userId);
  }

  @Route(api.listLedger)
  listLedger(
    @CurrentUser() actor: UserActor,
    @Ctx() context: RequestContext,
    @Input() { query }: RouteInput<typeof api.listLedger>,
  ) {
    return this.wallet.ledger(actor.userId, { ...query, locale: query.locale ?? context.locale });
  }

  @Route(api.listUnlockedSeries)
  listUnlockedSeries(
    @CurrentUser() actor: UserActor,
    @Ctx() context: RequestContext,
    @Input() { query }: RouteInput<typeof api.listUnlockedSeries>,
  ) {
    return this.reads.unlockedSeries(actor.userId, { ...query, locale: query.locale ?? context.locale });
  }

  @Route(api.listUnlockedEpisodes)
  listUnlockedEpisodes(
    @CurrentUser() actor: UserActor,
    @Ctx() context: RequestContext,
    @Input() { params, query }: RouteInput<typeof api.listUnlockedEpisodes>,
  ) {
    return this.reads.unlockedEpisodes(actor.userId, params.seriesId, {
      ...query,
      locale: query.locale ?? context.locale,
    });
  }
}
