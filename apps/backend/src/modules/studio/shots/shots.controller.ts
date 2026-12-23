import { routes } from '@platform/contracts';
import { Controller } from '@nestjs/common';
import type { UserActor } from '../../../kernel/context/actor';
import { ContextService, CurrentUser } from '../../../kernel/context/request-context';
import { Input, Route, type RouteInput } from '../../../kernel/http/route.decorator';
import { ShotsGenerationService } from './shots-generation.service';
import { ShotsTakesService } from './shots-takes.service';
import { ShotsService } from './shots.service';

const api = routes.studio;

/** The shots slice of the studio (W4-4): shots, their prompt, takes and the two-step generation of shots and scenes. */
@Controller()
export class ShotsController {
  constructor(
    private readonly shots: ShotsService,
    private readonly generation: ShotsGenerationService,
    private readonly takes: ShotsTakesService,
    private readonly context: ContextService,
  ) {}

  @Route(api.listShots)
  listShots(@Input() { params, query }: RouteInput<typeof api.listShots>, @CurrentUser() user: UserActor) {
    return this.shots.list(user, params.episodeId, query);
  }

  @Route(api.createShot)
  createShot(@Input() { params, body }: RouteInput<typeof api.createShot>, @CurrentUser() user: UserActor) {
    return this.shots.create(user, params.sceneId, body);
  }

  @Route(api.getShot)
  getShot(@Input() { params }: RouteInput<typeof api.getShot>, @CurrentUser() user: UserActor) {
    return this.shots.get(user, params.shotId);
  }

  @Route(api.updateShot)
  updateShot(@Input() { params, body }: RouteInput<typeof api.updateShot>, @CurrentUser() user: UserActor) {
    return this.shots.update(user, params.shotId, body);
  }

  @Route(api.deleteShot)
  deleteShot(@Input() { params }: RouteInput<typeof api.deleteShot>, @CurrentUser() user: UserActor) {
    return this.shots.delete(user, params.shotId);
  }

  @Route(api.setShotPrompt)
  setShotPrompt(
    @Input() { params, body }: RouteInput<typeof api.setShotPrompt>,
    @CurrentUser() user: UserActor,
  ) {
    return this.shots.setPrompt(user, params.shotId, body);
  }

  /** Without a token: the estimate. With the token of that estimate and a new key: one job per take. */
  @Route(api.generateShot, { keyStore: 'generation_jobs' })
  generateShot(
    @Input() { params, body }: RouteInput<typeof api.generateShot>,
    @CurrentUser() user: UserActor,
  ) {
    return this.generation.generateShot(user, params.shotId, body, this.context.idempotency().key);
  }

  @Route(api.generateScene, { keyStore: 'generation_jobs' })
  generateScene(
    @Input() { params, body }: RouteInput<typeof api.generateScene>,
    @CurrentUser() user: UserActor,
  ) {
    return this.generation.generateScene(user, params.sceneId, body, this.context.idempotency().key);
  }

  @Route(api.listTakes)
  listTakes(@Input() { params }: RouteInput<typeof api.listTakes>, @CurrentUser() user: UserActor) {
    return this.takes.list(user, params.shotId);
  }

  @Route(api.selectTake)
  selectTake(@Input() { params }: RouteInput<typeof api.selectTake>, @CurrentUser() user: UserActor) {
    return this.takes.select(user, params.shotId, params.resultId);
  }
}
