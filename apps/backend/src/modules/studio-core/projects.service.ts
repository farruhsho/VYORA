import { permissionScope, type PermissionName } from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import type { ProductionProject } from '@prisma/client';
import { notFound } from '../../common/errors/app-error';
import { requireScope, type UserActor } from '../../kernel/context/actor';
import type { ProjectScopePort } from '../../kernel/ports/ports';
import { PrismaService } from '../../prisma/prisma.service';
import type { ProjectView } from './studio-core.types';

/** Production projects and who works on them. */
@Injectable()
export class ProjectsService implements ProjectScopePort {
  constructor(private readonly prisma: PrismaService) {}

  /** A project of other people does not exist for a person who may only see his own. */
  async requireProject(
    actor: UserActor,
    projectId: string,
    permission: PermissionName,
  ): Promise<ProjectView> {
    const project = await this.prisma.productionProject.findUnique({ where: { id: projectId } });
    if (!project) throw notFound('project');
    if (permissionScope(actor.permissions, permission) !== 'any') {
      const isMember = (await this.memberProjectIds(actor.userId)).includes(projectId);
      if (!isMember) throw notFound('project');
      requireScope(actor, permission, isMember);
    }
    return toView(project);
  }

  async requireMember(actor: UserActor, projectId: string, permission: PermissionName): Promise<void> {
    await this.requireProject(actor, projectId, permission);
  }

  /** Projects the person owns or was added to. */
  async memberProjectIds(userId: string): Promise<string[]> {
    const projects = await this.prisma.productionProject.findMany({
      where: { OR: [{ ownerId: userId }, { members: { some: { userId } } }] },
      select: { id: true },
    });
    return projects.map(({ id }) => id);
  }

  /** Null for an uploaded episode. */
  async ofEpisode(episodeId: string): Promise<ProjectView | null> {
    const project = await this.prisma.productionProject.findFirst({
      where: { series: { episodes: { some: { id: episodeId } } } },
    });
    return project && toView(project);
  }
}

const toView = (project: ProductionProject): ProjectView => ({
  id: project.id,
  seriesId: project.seriesId,
  title: project.title,
  contentType: project.contentType,
  status: project.status,
  ownerId: project.ownerId,
  originalLanguageCode: project.originalLanguageCode,
});
