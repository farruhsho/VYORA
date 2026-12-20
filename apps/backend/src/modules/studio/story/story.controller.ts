import { routes } from '@platform/contracts';
import { Controller } from '@nestjs/common';
import type { UserActor } from '../../../kernel/context/actor';
import { CurrentUser } from '../../../kernel/context/request-context';
import { Input, Route, type RouteInput } from '../../../kernel/http/route.decorator';
import { StoryEpisodesService } from './story-episodes.service';
import { StoryGatesService } from './story-gates.service';
import { StoryProjectsService } from './story-projects.service';
import { StoryScenesService } from './story-scenes.service';
import { StoryScriptsService } from './story-scripts.service';

const api = routes.studio;

/** The story subset of the studio (W4-2): projects, episodes, scripts, scenes, the pipeline and gates G1 and G4. */
@Controller()
export class StoryController {
  constructor(
    private readonly projects: StoryProjectsService,
    private readonly episodes: StoryEpisodesService,
    private readonly scripts: StoryScriptsService,
    private readonly scenes: StoryScenesService,
    private readonly gates: StoryGatesService,
  ) {}

  // ---- projects ----

  @Route(api.listProjects)
  listProjects(@Input() { query }: RouteInput<typeof api.listProjects>, @CurrentUser() user: UserActor) {
    return this.projects.list(user, query);
  }

  @Route(api.createProject, { keyStore: 'staff_operations' })
  createProject(@Input() { body }: RouteInput<typeof api.createProject>, @CurrentUser() user: UserActor) {
    return this.projects.create(user, body);
  }

  @Route(api.getProject)
  getProject(@Input() { params }: RouteInput<typeof api.getProject>, @CurrentUser() user: UserActor) {
    return this.projects.get(user, params.projectId);
  }

  // ---- episodes and pipeline ----

  @Route(api.listEpisodes)
  listEpisodes(
    @Input() { params, query }: RouteInput<typeof api.listEpisodes>,
    @CurrentUser() user: UserActor,
  ) {
    return this.episodes.list(user, params.projectId, query);
  }

  @Route(api.createEpisodes, { keyStore: 'staff_operations' })
  createEpisodes(
    @Input() { params, body }: RouteInput<typeof api.createEpisodes>,
    @CurrentUser() user: UserActor,
  ) {
    return this.episodes.create(user, params.projectId, body);
  }

  @Route(api.getPipeline)
  getPipeline(@Input() { params }: RouteInput<typeof api.getPipeline>, @CurrentUser() user: UserActor) {
    return this.episodes.pipeline(user, params.episodeId);
  }

  // ---- script ----

  @Route(api.getScript)
  getScript(@Input() { params }: RouteInput<typeof api.getScript>, @CurrentUser() user: UserActor) {
    return this.scripts.get(user, params.episodeId);
  }

  @Route(api.saveScriptDraft)
  saveScriptDraft(
    @Input() { params, body }: RouteInput<typeof api.saveScriptDraft>,
    @CurrentUser() user: UserActor,
  ) {
    return this.scripts.saveDraft(user, params.episodeId, body);
  }

  @Route(api.createScriptVersion, { keyStore: 'staff_operations' })
  createScriptVersion(
    @Input() { params, body }: RouteInput<typeof api.createScriptVersion>,
    @CurrentUser() user: UserActor,
  ) {
    return this.scripts.freeze(user, params.episodeId, body);
  }

  // ---- scenes ----

  @Route(api.listScenes)
  listScenes(@Input() { params }: RouteInput<typeof api.listScenes>, @CurrentUser() user: UserActor) {
    return this.scenes.list(user, params.episodeId);
  }

  @Route(api.createScene)
  createScene(@Input() { params, body }: RouteInput<typeof api.createScene>, @CurrentUser() user: UserActor) {
    return this.scenes.create(user, params.episodeId, body);
  }

  @Route(api.getScene)
  getScene(@Input() { params }: RouteInput<typeof api.getScene>, @CurrentUser() user: UserActor) {
    return this.scenes.get(user, params.sceneId);
  }

  @Route(api.updateScene)
  updateScene(@Input() { params, body }: RouteInput<typeof api.updateScene>, @CurrentUser() user: UserActor) {
    return this.scenes.update(user, params.sceneId, body);
  }

  @Route(api.deleteScene)
  deleteScene(@Input() { params }: RouteInput<typeof api.deleteScene>, @CurrentUser() user: UserActor) {
    return this.scenes.delete(user, params.sceneId);
  }

  @Route(api.keepStaleScene)
  keepStaleScene(
    @Input() { params, body }: RouteInput<typeof api.keepStaleScene>,
    @CurrentUser() user: UserActor,
  ) {
    return this.scenes.keepStale(user, params.sceneId, body);
  }

  // ---- gates ----

  @Route(api.decideGate, { keyStore: 'staff_operations' })
  decideGate(@Input() { body }: RouteInput<typeof api.decideGate>, @CurrentUser() user: UserActor) {
    return this.gates.decide(user, body);
  }
}
