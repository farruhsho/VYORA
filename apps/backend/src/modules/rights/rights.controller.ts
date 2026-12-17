import { routes } from '@platform/contracts';
import { Controller } from '@nestjs/common';
import type { UserActor } from '../../kernel/context/actor';
import { CurrentUser } from '../../kernel/context/request-context';
import { Input, Route, type RouteInput } from '../../kernel/http/route.decorator';
import { RightsService } from './rights.service';

const { setAssetRights } = routes.media;

@Controller()
export class RightsController {
  constructor(private readonly rights: RightsService) {}

  @Route(setAssetRights)
  setAssetRights(
    @CurrentUser() actor: UserActor,
    @Input() { params, body }: RouteInput<typeof setAssetRights>,
  ) {
    return this.rights.setAssetRights(actor, params.assetId, body);
  }
}
