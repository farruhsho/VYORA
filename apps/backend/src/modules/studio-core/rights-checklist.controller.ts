import { routes } from '@platform/contracts';
import { Controller } from '@nestjs/common';
import type { UserActor } from '../../kernel/context/actor';
import { CurrentUser } from '../../kernel/context/request-context';
import { Input, Route, type RouteInput } from '../../kernel/http/route.decorator';
import { RightsChecklistService } from './rights-checklist.service';

const api = routes.studio;

@Controller()
export class RightsChecklistController {
  constructor(private readonly checklists: RightsChecklistService) {}

  @Route(api.getRightsChecklist)
  getRightsChecklist(
    @Input() { params }: RouteInput<typeof api.getRightsChecklist>,
    @CurrentUser() user: UserActor,
  ) {
    return this.checklists.get(user, params.episodeId);
  }

  @Route(api.setRightsChecklist)
  setRightsChecklist(
    @Input() { params, body }: RouteInput<typeof api.setRightsChecklist>,
    @CurrentUser() user: UserActor,
  ) {
    return this.checklists.set(user, params.episodeId, body);
  }

  @Route(api.submitRightsChecklist)
  submitRightsChecklist(
    @Input() { params }: RouteInput<typeof api.submitRightsChecklist>,
    @CurrentUser() user: UserActor,
  ) {
    return this.checklists.submit(user, params.episodeId);
  }
}
