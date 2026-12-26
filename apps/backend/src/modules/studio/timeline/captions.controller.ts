import { routes } from '@platform/contracts';
import { Controller } from '@nestjs/common';
import type { UserActor } from '../../../kernel/context/actor';
import { CurrentUser } from '../../../kernel/context/request-context';
import { Input, Route, type RouteInput } from '../../../kernel/http/route.decorator';
import { CaptionsService } from './captions.service';

const api = routes.captions;

/** Subtitles of an episode from its script. */
@Controller()
export class CaptionsController {
  constructor(private readonly captions: CaptionsService) {}

  @Route(api.getEpisodeCaptions)
  getEpisodeCaptions(
    @Input() { params }: RouteInput<typeof api.getEpisodeCaptions>,
    @CurrentUser() user: UserActor,
  ) {
    return this.captions.get(user, params.episodeId);
  }

  @Route(api.saveEpisodeCaptions, { keyStore: 'staff_operations' })
  saveEpisodeCaptions(
    @Input() { params, body }: RouteInput<typeof api.saveEpisodeCaptions>,
    @CurrentUser() user: UserActor,
  ) {
    return this.captions.save(user, params.episodeId, body);
  }
}
