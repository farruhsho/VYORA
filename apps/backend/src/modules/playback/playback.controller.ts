import { routes } from '@platform/contracts';
import { Controller } from '@nestjs/common';
import { AppError } from '../../common/errors/app-error';
import type { Actor, UserActor } from '../../kernel/context/actor';
import { CurrentActor, CurrentUser, Ctx, type RequestContext } from '../../kernel/context/request-context';
import { Input, Route, type RouteInput } from '../../kernel/http/route.decorator';
import { UsersService } from '../users/users.service';
import { ContinueService } from './continue.service';
import { DownloadsService } from './downloads.service';
import { HistoryService } from './history.service';
import { isWatcher, type Watcher } from './owner';
import { PlaybackService } from './playback.service';
import { ProgressService } from './progress.service';
import { UnlockService } from './unlock.service';

const api = routes.playback;

/** Guards let only guests and accounts through, so this only narrows the type. */
function watcher(actor: Actor): Watcher {
  if (!isWatcher(actor)) throw new AppError('UNAUTHORIZED');
  return actor;
}

@Controller()
export class PlaybackController {
  constructor(
    private readonly playback: PlaybackService,
    private readonly progress: ProgressService,
    private readonly history: HistoryService,
    private readonly continues: ContinueService,
    private readonly users: UsersService,
    private readonly unlocks: UnlockService,
    private readonly downloads: DownloadsService,
  ) {}

  @Route(api.createEpisodeDownload)
  async createEpisodeDownload(
    @Ctx() context: RequestContext,
    @Input() { params, body }: RouteInput<typeof api.createEpisodeDownload>,
  ) {
    return this.downloads.create(await this.viewer(context), params.episodeId, body);
  }

  @Route(api.createPlaybackToken)
  async createPlaybackToken(
    @Ctx() context: RequestContext,
    @Input() { params, body }: RouteInput<typeof api.createPlaybackToken>,
  ) {
    return this.playback.grant(await this.viewer(context), params.episodeId, body);
  }

  @Route(api.createPreviewToken)
  createPreviewToken(
    @CurrentUser() actor: UserActor,
    @Input() { params, body }: RouteInput<typeof api.createPreviewToken>,
  ) {
    return this.playback.preview(actor, params.episodeId, body);
  }

  /** A route of the wallet domain, served here because its answer carries a playback grant (ARCHITECTURE 9.2). */
  @Route(routes.wallet.unlockEpisode, { keyStore: 'coin_operations' })
  unlockEpisode(
    @CurrentUser() actor: UserActor,
    @Input() { params, body }: RouteInput<typeof routes.wallet.unlockEpisode>,
  ) {
    return this.unlocks.unlock(actor, params.episodeId, body);
  }

  @Route(api.reportProgress)
  reportProgress(@CurrentActor() actor: Actor, @Input() { body }: RouteInput<typeof api.reportProgress>) {
    return this.progress.report(watcher(actor), body);
  }

  @Route(api.sendHeartbeat)
  sendHeartbeat(@CurrentActor() actor: Actor, @Input() { body }: RouteInput<typeof api.sendHeartbeat>) {
    return this.playback.heartbeat(watcher(actor), body.playbackSessionId);
  }

  @Route(api.endPlaybackSession)
  endPlaybackSession(
    @CurrentActor() actor: Actor,
    @Input() { params }: RouteInput<typeof api.endPlaybackSession>,
  ) {
    return this.playback.end(watcher(actor), params.playbackSessionId);
  }

  @Route(api.listStreams)
  listStreams(@CurrentUser() actor: UserActor) {
    return this.playback.streams(actor);
  }

  @Route(api.stopOtherStreams)
  stopOtherStreams(@CurrentUser() actor: UserActor) {
    return this.playback.stopOthers(actor);
  }

  @Route(api.listHistory)
  async listHistory(@Ctx() context: RequestContext, @Input() { query }: RouteInput<typeof api.listHistory>) {
    return this.history.page(await this.viewer(context), query);
  }

  @Route(api.deleteHistoryItem)
  deleteHistoryItem(
    @CurrentActor() actor: Actor,
    @Input() { params }: RouteInput<typeof api.deleteHistoryItem>,
  ) {
    return this.history.remove(watcher(actor), params.episodeId);
  }

  @Route(api.clearHistory)
  clearHistory(@CurrentActor() actor: Actor) {
    return this.history.clear(watcher(actor));
  }

  @Route(api.listContinueWatching)
  async listContinueWatching(
    @Ctx() context: RequestContext,
    @Input() { query }: RouteInput<typeof api.listContinueWatching>,
  ) {
    return this.continues.page(await this.viewer(context), query);
  }

  @Route(api.deleteContinueWatching)
  deleteContinueWatching(
    @CurrentActor() actor: Actor,
    @Input() { params }: RouteInput<typeof api.deleteContinueWatching>,
  ) {
    return this.continues.hide(watcher(actor), params.seriesId);
  }

  private viewer({ actor, countryCode }: RequestContext) {
    return this.users.viewerContext(actor, countryCode);
  }
}
