import { permissionScope, type PermissionName } from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import type { MediaAsset, Prisma } from '@prisma/client';
import { notFound } from '../../../common/errors/app-error';
import { PrismaService } from '../../../prisma/prisma.service';
import type { UserActor } from '../../../kernel/context/actor';
import { PROJECT_SCOPE, PortsService, type ProjectScopePort } from '../../../kernel/ports/ports';

/**
 * Who may reach a file. An `:any` permission reaches every file, an own-scoped one the uploads of the caller and the
 * files of his projects. Everything else looks as if it did not exist.
 */
@Injectable()
export class FileAccessService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ports: PortsService,
  ) {}

  /** Filter for lists: merge it with `AND`. */
  async filter(
    actor: UserActor,
    permissions: readonly PermissionName[],
  ): Promise<Prisma.MediaAssetWhereInput> {
    if (reachesAll(actor, permissions)) return {};
    return {
      OR: [{ uploadedById: actor.userId }, { projectId: { in: await this.projectIds(actor) } }],
    };
  }

  async require(
    actor: UserActor,
    assetId: string,
    permissions: readonly PermissionName[],
  ): Promise<MediaAsset> {
    const asset = await this.prisma.mediaAsset.findFirst({
      where: { id: assetId, deletedAt: null, AND: [await this.filter(actor, permissions)] },
    });
    if (!asset) throw notFound('asset');
    return asset;
  }

  async requireProject(
    actor: UserActor,
    projectId: string,
    permissions: readonly PermissionName[],
  ): Promise<void> {
    const isAllowed = reachesAll(actor, permissions) || (await this.projectIds(actor)).includes(projectId);
    if (!isAllowed || (await this.prisma.productionProject.count({ where: { id: projectId } })) === 0) {
      throw notFound('project');
    }
  }

  isMember = async (actor: UserActor, projectId: string | null): Promise<boolean> =>
    projectId !== null && (await this.projectIds(actor)).includes(projectId);

  /** Without the studio there are no projects, so nobody is a member of one. */
  private async projectIds(actor: UserActor): Promise<string[]> {
    return (await this.ports.find<ProjectScopePort>(PROJECT_SCOPE)?.memberProjectIds(actor.userId)) ?? [];
  }
}

const reachesAll = (actor: UserActor, permissions: readonly PermissionName[]): boolean =>
  permissions.some((name) => permissionScope(actor.permissions, name) === 'any');
