import { routes } from '@platform/contracts';
import { Controller } from '@nestjs/common';
import type { Actor, UserActor } from '../../kernel/context/actor';
import { CurrentActor, CurrentUser } from '../../kernel/context/request-context';
import { Input, Route, type RouteInput } from '../../kernel/http/route.decorator';
import { EngagementService, requireFan } from './engagement.service';

const api = routes.engagement;

@Controller()
export class EngagementController {
  constructor(private readonly engagement: EngagementService) {}

  @Route(api.likeEpisode)
  like(@CurrentActor() actor: Actor, @Input() { params }: RouteInput<typeof api.likeEpisode>) {
    return this.engagement.like(requireFan(actor), params.episodeId);
  }

  @Route(api.unlikeEpisode)
  unlike(@CurrentActor() actor: Actor, @Input() { params }: RouteInput<typeof api.unlikeEpisode>) {
    return this.engagement.unlike(requireFan(actor), params.episodeId);
  }

  @Route(api.listFavorites)
  listFavorites(@CurrentActor() actor: Actor, @Input() { query }: RouteInput<typeof api.listFavorites>) {
    return this.engagement.listFavorites(requireFan(actor), query);
  }

  @Route(api.addFavorite)
  addFavorite(@CurrentActor() actor: Actor, @Input() { params }: RouteInput<typeof api.addFavorite>) {
    return this.engagement.addFavorite(requireFan(actor), params.seriesId);
  }

  @Route(api.removeFavorite)
  removeFavorite(@CurrentActor() actor: Actor, @Input() { params }: RouteInput<typeof api.removeFavorite>) {
    return this.engagement.removeFavorite(requireFan(actor), params.seriesId);
  }

  @Route(api.listFollows)
  listFollows(@CurrentUser() user: UserActor, @Input() { query }: RouteInput<typeof api.listFollows>) {
    return this.engagement.listFollows(user, query);
  }

  @Route(api.followSeries)
  follow(@CurrentUser() user: UserActor, @Input() { params, body }: RouteInput<typeof api.followSeries>) {
    return this.engagement.follow(user, params.seriesId, body.notifyNewEpisodes);
  }

  @Route(api.unfollowSeries)
  unfollow(@CurrentUser() user: UserActor, @Input() { params }: RouteInput<typeof api.unfollowSeries>) {
    return this.engagement.unfollow(user, params.seriesId);
  }
}
