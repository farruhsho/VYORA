import { routes } from '@platform/contracts';
import { Controller } from '@nestjs/common';
import type { UserActor } from '../../kernel/context/actor';
import { CurrentUser } from '../../kernel/context/request-context';
import { Input, Route, type RouteInput } from '../../kernel/http/route.decorator';
import { EpisodesService } from './episodes.service';

const api = routes.admin;

@Controller()
export class EpisodesController {
  constructor(private readonly episodes: EpisodesService) {}

  @Route(api.listEpisodes)
  listEpisodes(@Input() { query }: RouteInput<typeof api.listEpisodes>, @CurrentUser() user: UserActor) {
    return this.episodes.list(user, query);
  }

  @Route(api.createEpisode)
  createEpisode(@Input() { body }: RouteInput<typeof api.createEpisode>, @CurrentUser() user: UserActor) {
    return this.episodes.create(user, body);
  }

  @Route(api.getEpisode)
  getEpisode(@Input() { params }: RouteInput<typeof api.getEpisode>, @CurrentUser() user: UserActor) {
    return this.episodes.get(user, params.episodeId);
  }

  @Route(api.updateEpisode)
  updateEpisode(
    @Input() { params, body }: RouteInput<typeof api.updateEpisode>,
    @CurrentUser() user: UserActor,
  ) {
    return this.episodes.update(user, params.episodeId, body);
  }

  @Route(api.putEpisodeTranslation)
  putEpisodeTranslation(
    @Input() { params, body }: RouteInput<typeof api.putEpisodeTranslation>,
    @CurrentUser() user: UserActor,
  ) {
    return this.episodes.putTranslation(user, params.episodeId, params.languageCode, body);
  }

  @Route(api.submitEpisode)
  submitEpisode(@Input() { params }: RouteInput<typeof api.submitEpisode>, @CurrentUser() user: UserActor) {
    return this.episodes.submit(user, params.episodeId);
  }

  @Route(api.unpublishEpisode)
  unpublishEpisode(
    @Input() { params, body }: RouteInput<typeof api.unpublishEpisode>,
    @CurrentUser() user: UserActor,
  ) {
    return this.episodes.unpublish(user, params.episodeId, body);
  }

  @Route(api.deleteEpisode)
  deleteEpisode(@Input() { params }: RouteInput<typeof api.deleteEpisode>, @CurrentUser() user: UserActor) {
    return this.episodes.delete(user, params.episodeId);
  }
}
