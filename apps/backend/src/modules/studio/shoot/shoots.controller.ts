import { routes } from '@platform/contracts';
import { Controller } from '@nestjs/common';
import type { UserActor } from '../../../kernel/context/actor';
import { CurrentUser } from '../../../kernel/context/request-context';
import { Input, Route, type RouteInput } from '../../../kernel/http/route.decorator';
import { ShootsService } from './shoots.service';

const api = routes.studio;

/** An episode shot scene after scene (D-048). */
@Controller()
export class ShootsController {
  constructor(private readonly shoots: ShootsService) {}

  @Route(api.getShoot)
  getShoot(@Input() { params }: RouteInput<typeof api.getShoot>, @CurrentUser() user: UserActor) {
    return this.shoots.board(user, params.episodeId);
  }

  /** Without a token: the price of the list. With the token of that price and a new key: the run. */
  @Route(api.startShoot, { keyStore: 'staff_operations' })
  startShoot(@Input() { params, body }: RouteInput<typeof api.startShoot>, @CurrentUser() user: UserActor) {
    return this.shoots.start(user, params.episodeId, body);
  }

  @Route(api.stopShoot)
  stopShoot(@Input() { params }: RouteInput<typeof api.stopShoot>, @CurrentUser() user: UserActor) {
    return this.shoots.stop(user, params.episodeId);
  }
}
