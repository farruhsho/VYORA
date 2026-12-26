import type { PermissionName } from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import type { Episode, ProductionProject, Scene } from '@prisma/client';
import { AppError, notFound } from '../../../common/errors/app-error';
import type { UserActor } from '../../../kernel/context/actor';
import { PrismaService } from '../../../prisma/prisma.service';
import { ProjectsService } from '../../studio-core/projects.service';
import { isSandbox } from './sandbox';

/**
 * Every route of the story subset finds its project through `ProjectsService.requireProject`, so a project of other
 * people does not exist (404) for a person who may only see his own.
 */
@Injectable()
export class StoryAccess {
  constructor(
    private readonly prisma: PrismaService,
    private readonly projects: ProjectsService,
  ) {}

  async project(actor: UserActor, projectId: string, permission: PermissionName): Promise<ProductionProject> {
    await this.projects.requireProject(actor, projectId, permission);
    return this.prisma.productionProject.findUniqueOrThrow({ where: { id: projectId } });
  }

  /** An episode of a production project. Uploaded episodes have no project and are not found here. */
  async episode(
    actor: UserActor,
    episodeId: string,
    permission: PermissionName,
  ): Promise<{ project: ProductionProject; episode: Episode }> {
    const owner = await this.projects.ofEpisode(episodeId);
    if (!owner) throw notFound('episode');
    const project = await this.project(actor, owner.id, permission);
    const episode = await this.prisma.episode.findFirst({ where: { id: episodeId, deletedAt: null } });
    if (!episode) throw notFound('episode');
    return { project, episode };
  }

  async scene(
    actor: UserActor,
    sceneId: string,
    permission: PermissionName,
  ): Promise<{ project: ProductionProject; scene: Scene }> {
    const scene = await this.prisma.scene.findUnique({ where: { id: sceneId } });
    if (!scene) throw notFound('scene');
    const project = await this.project(actor, scene.projectId, permission);
    return { project, scene };
  }
}

/** A sandbox has no story: no episodes, scripts or scenes, so nothing of it can reach a publication gate. */
export function refuseSandbox(project: ProductionProject): void {
  if (isSandbox(project)) throw new AppError('INVALID_STATE', { currentState: 'SANDBOX' });
}
