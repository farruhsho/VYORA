import type { PermissionName, Shot } from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import type { ProductionProject, Scene, Shot as ShotRow } from '@prisma/client';
import { notFound } from '../../../common/errors/app-error';
import type { UserActor } from '../../../kernel/context/actor';
import { PrismaService, type Tx } from '../../../prisma/prisma.service';
import { StoryAccess } from '../story/story-access';
import { StoryViews } from '../story/story-views';

export interface ShotContext {
  project: ProductionProject;
  scene: Scene;
  shot: ShotRow;
}

/**
 * Every shot route finds its project through the scene and `ProjectsService.requireProject` (in StoryAccess), so a shot
 * of other people's project does not exist (404).
 */
@Injectable()
export class ShotAccess {
  constructor(
    private readonly prisma: PrismaService,
    private readonly story: StoryAccess,
    private readonly views: StoryViews,
  ) {}

  async shot(actor: UserActor, shotId: string, permission: PermissionName): Promise<ShotContext> {
    const shot = await this.prisma.shot.findUnique({ where: { id: shotId } });
    if (!shot) throw notFound('shot');
    const { project, scene } = await this.story.scene(actor, shot.sceneId, permission);
    return { project, scene, shot };
  }

  scene(actor: UserActor, sceneId: string, permission: PermissionName) {
    return this.story.scene(actor, sceneId, permission);
  }

  episode(actor: UserActor, episodeId: string, permission: PermissionName) {
    return this.story.episode(actor, episodeId, permission);
  }

  /** The contract view of one shot, with its references, selected take and running job. */
  async view(shotId: string): Promise<Shot> {
    const shot = await this.prisma.shot.findUnique({ where: { id: shotId } });
    if (!shot) throw notFound('shot');
    const scene = await this.prisma.scene.findUniqueOrThrow({ where: { id: shot.sceneId } });
    const [view] = await this.views.shots(await this.sceneFacts(scene), [shot]);
    return view!;
  }

  /** What a shot view needs of its scene. */
  async sceneFacts(scene: Pick<Scene, 'id' | 'sceneNumber' | 'locationId'>) {
    const cast = await this.prisma.sceneCharacter.findMany({
      where: { sceneId: scene.id },
      select: { characterId: true },
      orderBy: { createdAt: 'asc' },
    });
    return {
      id: scene.id,
      sceneNumber: scene.sceneNumber,
      locationId: scene.locationId,
      characterIds: cast.map(({ characterId }) => characterId),
    };
  }
}

/** Row locks in one order everywhere (scene, then shot), so two edits of one scene never deadlock. */
export async function lockScene(tx: Tx, sceneId: string): Promise<Scene> {
  await tx.$queryRaw`SELECT id FROM scenes WHERE id = ${sceneId}::uuid FOR UPDATE`;
  const scene = await tx.scene.findUnique({ where: { id: sceneId } });
  if (!scene) throw notFound('scene');
  return scene;
}

export async function lockShot(tx: Tx, shotId: string): Promise<ShotRow> {
  await tx.$queryRaw`SELECT id FROM shots WHERE id = ${shotId}::uuid FOR UPDATE`;
  const shot = await tx.shot.findUnique({ where: { id: shotId } });
  if (!shot) throw notFound('shot');
  return shot;
}
