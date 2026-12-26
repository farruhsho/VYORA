import { routes } from '@platform/contracts';
import { Controller } from '@nestjs/common';
import type { UserActor } from '../../../kernel/context/actor';
import { CurrentUser } from '../../../kernel/context/request-context';
import { Input, Route, type RouteInput } from '../../../kernel/http/route.decorator';
import { FilmsService } from './films.service';

const api = routes.studio;

/** The film of an episode, and the queue of renders behind it. `streamRender` is not bound: the web asks `getRender`. */
@Controller()
export class FilmsController {
  constructor(private readonly films: FilmsService) {}

  @Route(api.createRender, { keyStore: 'staff_operations' })
  createRender(
    @Input() { params, body }: RouteInput<typeof api.createRender>,
    @CurrentUser() user: UserActor,
  ) {
    return this.films.create(user, params.episodeId, body);
  }

  @Route(api.listRenders)
  listRenders(@Input() { query }: RouteInput<typeof api.listRenders>, @CurrentUser() user: UserActor) {
    return this.films.list(user, query);
  }

  @Route(api.getRender)
  getRender(@Input() { params }: RouteInput<typeof api.getRender>, @CurrentUser() user: UserActor) {
    return this.films.get(user, params.renderId);
  }

  @Route(api.cancelRender)
  cancelRender(@Input() { params }: RouteInput<typeof api.cancelRender>, @CurrentUser() user: UserActor) {
    return this.films.cancel(user, params.renderId);
  }

  @Route(api.retryRender, { keyStore: 'staff_operations' })
  retryRender(@Input() { params }: RouteInput<typeof api.retryRender>, @CurrentUser() user: UserActor) {
    return this.films.retry(user, params.renderId);
  }
}
