import { routes } from '@platform/contracts';
import { Controller } from '@nestjs/common';
import type { UserActor } from '../../../kernel/context/actor';
import { CurrentUser } from '../../../kernel/context/request-context';
import { Input, Route, type RouteInput } from '../../../kernel/http/route.decorator';
import { PublicationService } from './publication.service';

const api = routes.admin;

@Controller()
export class PublicationController {
  constructor(private readonly publication: PublicationService) {}

  @Route(api.listPublishingQueue)
  listPublishingQueue(@Input() { query }: RouteInput<typeof api.listPublishingQueue>) {
    return this.publication.queue(query);
  }

  @Route(api.getPublicationReview)
  getPublicationReview(
    @Input() { params }: RouteInput<typeof api.getPublicationReview>,
    @CurrentUser() user: UserActor,
  ) {
    return this.publication.review(user, params.episodeId);
  }

  @Route(api.verifyRightsChecklist)
  verifyRightsChecklist(
    @Input() { params, body }: RouteInput<typeof api.verifyRightsChecklist>,
    @CurrentUser() user: UserActor,
  ) {
    return this.publication.verifyRights(user, params.episodeId, body);
  }

  @Route(api.publishEpisode)
  publishEpisode(
    @Input() { params, body }: RouteInput<typeof api.publishEpisode>,
    @CurrentUser() user: UserActor,
  ) {
    return this.publication.publish(user, params.episodeId, body);
  }

  @Route(api.scheduleEpisode)
  scheduleEpisode(
    @Input() { params, body }: RouteInput<typeof api.scheduleEpisode>,
    @CurrentUser() user: UserActor,
  ) {
    return this.publication.schedule(user, params.episodeId, body);
  }

  @Route(api.unscheduleEpisode)
  unscheduleEpisode(
    @Input() { params }: RouteInput<typeof api.unscheduleEpisode>,
    @CurrentUser() user: UserActor,
  ) {
    return this.publication.unschedule(user, params.episodeId);
  }

  @Route(api.requestEpisodeChanges)
  requestEpisodeChanges(
    @Input() { params, body }: RouteInput<typeof api.requestEpisodeChanges>,
    @CurrentUser() user: UserActor,
  ) {
    return this.publication.requestChanges(user, params.episodeId, body);
  }
}
