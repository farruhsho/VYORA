import { permissionScope, type PermissionName } from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { notFound } from '../../common/errors/app-error';
import { requireScope, type UserActor } from '../../kernel/context/actor';
import { PROJECT_SCOPE, PortsService, type ProjectScopePort } from '../../kernel/ports/ports';

/** The permissions that let a person read the drafts of a title, see CONTENT_READ of the contract. */
const READ: readonly PermissionName[] = ['content.edit', 'content.publish', 'content.preview'];

export const holdsAll = (actor: UserActor, names: readonly PermissionName[]): boolean =>
  names.some((name) => permissionScope(actor.permissions, name) === 'any');

export interface OwnedSeries {
  ownerUserId: string | null;
  productionProject?: { id: string } | null;
}

/** A creator works on the titles that he owns and on those of projects where he is a member. Staff work on all. */
@Injectable()
export class ContentScope {
  constructor(private readonly ports: PortsService) {}

  /** Condition on `series s`: the titles this person may read. Staff read all. */
  async visible(actor: UserActor, names: readonly PermissionName[] = READ): Promise<Prisma.Sql> {
    if (holdsAll(actor, names)) return Prisma.sql`true`;
    const projects = await this.projects(actor.userId);
    return Prisma.sql`(s.owner_user_id = ${actor.userId}::uuid OR EXISTS (
      SELECT 1 FROM production_projects p WHERE p.series_id = s.id AND p.id = ANY (${projects}::uuid[])))`;
  }

  /** The titles of other people do not exist for a person who may only see his own. */
  async requireVisible(actor: UserActor, series: OwnedSeries, resource: string): Promise<void> {
    if (!holdsAll(actor, READ) && !(await this.owns(actor, series))) throw notFound(resource);
  }

  /** One of the permissions, in the scope that this title needs. */
  async requireEdit(
    actor: UserActor,
    series: OwnedSeries,
    resource: string,
    names: readonly PermissionName[] = ['content.edit'],
  ): Promise<void> {
    if (holdsAll(actor, names)) return;
    await this.requireVisible(actor, series, resource);
    const held = names.find((name) => permissionScope(actor.permissions, name) !== null) ?? names[0]!;
    requireScope(actor, held, await this.owns(actor, series));
  }

  private async owns(actor: UserActor, { ownerUserId, productionProject }: OwnedSeries): Promise<boolean> {
    if (ownerUserId === actor.userId) return true;
    return productionProject ? (await this.projects(actor.userId)).includes(productionProject.id) : false;
  }

  private async projects(userId: string): Promise<string[]> {
    return (await this.ports.find<ProjectScopePort>(PROJECT_SCOPE)?.memberProjectIds(userId)) ?? [];
  }
}
