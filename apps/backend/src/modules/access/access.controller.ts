import { routes } from '@platform/contracts';
import { Controller } from '@nestjs/common';
import type { Actor } from '../../kernel/context/actor';
import { CurrentActor, Ctx, type RequestContext } from '../../kernel/context/request-context';
import { Input, Route, type RouteInput } from '../../kernel/http/route.decorator';
import { UsersService } from '../users/users.service';
import { AccessConfigService } from './access-config.service';
import { AccessService } from './access.service';

const { playback, admin } = routes;

@Controller()
export class AccessController {
  constructor(
    private readonly access: AccessService,
    private readonly config: AccessConfigService,
    private readonly users: UsersService,
  ) {}

  @Route(playback.getEpisodeAccess)
  async getEpisodeAccess(
    @CurrentActor() actor: Actor,
    @Ctx() { countryCode }: RequestContext,
    @Input() { params }: RouteInput<typeof playback.getEpisodeAccess>,
  ) {
    return this.access.describe(await this.users.viewerContext(actor, countryCode), params.episodeId);
  }

  @Route(admin.updateSeriesAccess)
  updateSeriesAccess(@Input() { params, body }: RouteInput<typeof admin.updateSeriesAccess>) {
    return this.config.updateSeries(params.seriesId, body);
  }

  @Route(admin.updateEpisodeAccess)
  updateEpisodeAccess(@Input() { params, body }: RouteInput<typeof admin.updateEpisodeAccess>) {
    return this.config.updateEpisode(params.episodeId, body);
  }
}
