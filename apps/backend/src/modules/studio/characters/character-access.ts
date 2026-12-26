import type { PermissionName } from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import type { Character, CharacterReference, ProductionProject } from '@prisma/client';
import { AppError, notFound } from '../../../common/errors/app-error';
import type { UserActor } from '../../../kernel/context/actor';
import { PrismaService, type Tx } from '../../../prisma/prisma.service';
import { StoryAccess } from '../story/story-access';

/**
 * Every character route finds its project through `ProjectsService.requireProject` (in StoryAccess), so a character of
 * other people's project does not exist (404). The sandbox of the generator may have characters: they are never published.
 */
@Injectable()
export class CharacterAccess {
  constructor(
    private readonly prisma: PrismaService,
    private readonly story: StoryAccess,
  ) {}

  project(actor: UserActor, projectId: string, permission: PermissionName): Promise<ProductionProject> {
    return this.story.project(actor, projectId, permission);
  }

  async character(
    actor: UserActor,
    characterId: string,
    permission: PermissionName,
  ): Promise<{ project: ProductionProject; character: Character }> {
    const character = await this.prisma.character.findFirst({ where: { id: characterId, deletedAt: null } });
    if (!character) throw notFound('character');
    return { project: await this.project(actor, character.projectId, permission), character };
  }

  async reference(
    actor: UserActor,
    referenceId: string,
    permission: PermissionName,
  ): Promise<{ project: ProductionProject; character: Character; reference: CharacterReference }> {
    const reference = await this.prisma.characterReference.findUnique({ where: { id: referenceId } });
    if (!reference) throw notFound('reference');
    return { reference, ...(await this.character(actor, reference.characterId, permission)) };
  }
}

/** One edit of a character at a time: its pictures and its texts are read and written under this lock. */
export async function lockCharacter(tx: Tx, characterId: string): Promise<Character> {
  await tx.$queryRaw`SELECT id FROM characters WHERE id = ${characterId}::uuid FOR UPDATE`;
  const character = await tx.character.findFirst({ where: { id: characterId, deletedAt: null } });
  if (!character) throw notFound('character');
  return character;
}

/** The pictures of a look are frozen once it is approved (UR-03; the database refuses it too). */
export async function requireOpenLook(tx: Tx, characterId: string, versionId: string | null): Promise<void> {
  if (versionId === null) return;
  const version = await tx.characterIdentityVersion.findFirst({
    where: { id: versionId, characterId },
    select: { state: true },
  });
  if (!version) throw notFound('identityVersion');
  if (version.state !== 'DRAFT' && version.state !== 'CANDIDATE') throw new AppError('IDENTITY_LOCKED');
}
