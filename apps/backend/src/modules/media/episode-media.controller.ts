import { routes } from '@platform/contracts';
import { Controller } from '@nestjs/common';
import type { UserActor } from '../../kernel/context/actor';
import { CurrentUser } from '../../kernel/context/request-context';
import { Input, Route, requiredPermissions, type RouteInput } from '../../kernel/http/route.decorator';
import { EpisodeMediaService } from './episode-media.service';

const r = routes.media;

/** Video, tracks and files of one episode. */
@Controller()
export class EpisodeMediaController {
  constructor(private readonly episodes: EpisodeMediaService) {}

  @Route(r.getEpisodeMedia)
  getEpisodeMedia(
    @CurrentUser() actor: UserActor,
    @Input() { params }: RouteInput<typeof r.getEpisodeMedia>,
  ) {
    return this.episodes.get(actor, params.episodeId, requiredPermissions(r.getEpisodeMedia));
  }

  @Route(r.setEpisodeSource, { keyStore: 'staff_operations' })
  setEpisodeSource(
    @CurrentUser() actor: UserActor,
    @Input() { params, body }: RouteInput<typeof r.setEpisodeSource>,
  ) {
    return this.episodes.setSource(actor, params.episodeId, body.assetId);
  }

  @Route(r.setEpisodeFile)
  setEpisodeFile(
    @CurrentUser() actor: UserActor,
    @Input() { params, body }: RouteInput<typeof r.setEpisodeFile>,
  ) {
    return this.episodes.setEpisodeFile(actor, params.episodeId, body, requiredPermissions(r.setEpisodeFile));
  }

  @Route(r.addEpisodeAudioTrack, { keyStore: 'staff_operations' })
  addEpisodeAudioTrack(
    @CurrentUser() actor: UserActor,
    @Input() { params, body }: RouteInput<typeof r.addEpisodeAudioTrack>,
  ) {
    return this.episodes.addAudioTrack(actor, params.episodeId, body);
  }

  @Route(r.addEpisodeSubtitleTrack, { keyStore: 'staff_operations' })
  addEpisodeSubtitleTrack(
    @CurrentUser() actor: UserActor,
    @Input() { params, body }: RouteInput<typeof r.addEpisodeSubtitleTrack>,
  ) {
    return this.episodes.addSubtitleTrack(actor, params.episodeId, body);
  }

  @Route(r.repackageVideo, { keyStore: 'staff_operations' })
  repackageVideo(@CurrentUser() actor: UserActor, @Input() { params }: RouteInput<typeof r.repackageVideo>) {
    return this.episodes.repackage(actor, params.videoAssetId);
  }
}
