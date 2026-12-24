import type { RouteBody, RouteQuery, Shot, routes } from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import type { Prisma, ProductionProject } from '@prisma/client';
import { AppError, notFound } from '../../../common/errors/app-error';
import { AuditService } from '../../../kernel/audit/audit.service';
import { Clock } from '../../../kernel/clock/clock';
import type { UserActor } from '../../../kernel/context/actor';
import { CryptoService } from '../../../kernel/crypto/crypto.service';
import { PrismaService, type Tx } from '../../../prisma/prisma.service';
import { AiRegistryService, isOwner } from '../../ai/ai-registry.service';
import { EXCLUSIONS } from '../../ai/ai.types';
import { PromptSafetyService } from '../../ai/prompt-safety.service';
import { MediaAssetsService } from '../../media/media-assets.service';
import { GatesService } from '../../studio-core/gates.service';
import { markRemoved, partName, unmarkRemoved } from '../story/board-marks';
import { refuseSandbox } from '../story/story-access';
import { sceneOutputRef } from '../story/story-artifacts';
import { StoryViews } from '../story/story-views';
import { ShotAccess, lockScene, lockShot } from './shot-access';
import {
  DEFAULT_SHOT_SETTINGS,
  UNFINISHED,
  cameraMovementOf,
  settingsAfterPrompt,
  statusAfterPrompt,
} from './shot-rules';

type CreateBody = RouteBody<typeof routes.studio.createShot>;
type UpdateBody = RouteBody<typeof routes.studio.updateShot>;
type PromptBody = RouteBody<typeof routes.studio.setShotPrompt>;
type ListQuery = RouteQuery<typeof routes.studio.listShots>;

const invalid = (path: string, message: string) =>
  new AppError('VALIDATION_FAILED', [{ path, code: 'custom', message }]);

/** Shots of a scene: list, add, edit, delete and the prompt with its frames (spec 9.7, W4-4). */
@Injectable()
export class ShotsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly crypto: CryptoService,
    private readonly audit: AuditService,
    private readonly gates: GatesService,
    private readonly assets: MediaAssetsService,
    private readonly registry: AiRegistryService,
    private readonly safety: PromptSafetyService,
    private readonly access: ShotAccess,
    private readonly views: StoryViews,
  ) {}

  /** Shots of an episode in scene and shot order, filtered as the board asks. */
  async list(actor: UserActor, episodeId: string, query: ListQuery): Promise<{ items: Shot[] }> {
    await this.access.episode(actor, episodeId, 'studio.project.read');
    const scenes = await this.prisma.scene.findMany({
      where: {
        episodeId,
        ...(query.sceneId ? { id: query.sceneId } : {}),
        ...(query.characterId ? { characters: { some: { characterId: query.characterId } } } : {}),
      },
      orderBy: [{ sceneNumber: 'asc' }, { createdAt: 'asc' }],
    });
    const items: Shot[] = [];
    for (const scene of scenes) {
      const rows = await this.prisma.shot.findMany({
        where: {
          sceneId: scene.id,
          ...(query.status ? { status: { in: query.status } } : {}),
          ...(query.modelId ? { selectedModelId: query.modelId } : {}),
        },
        orderBy: { shotNumber: 'asc' },
      });
      items.push(...(await this.views.shots(await this.access.sceneFacts(scene), rows)));
    }
    return { items };
  }

  async get(actor: UserActor, shotId: string): Promise<Shot> {
    await this.access.shot(actor, shotId, 'studio.project.read');
    return this.access.view(shotId);
  }

  /**
   * Adds a shot with the measured recipe as its settings. The shot list is part of the G4 artifact, so an approval of
   * the scene output is voided.
   */
  async create(actor: UserActor, sceneId: string, body: CreateBody): Promise<Shot> {
    const { project } = await this.access.scene(actor, sceneId, 'studio.project.edit');
    refuseSandbox(project);
    const id = await this.prisma.inTransaction(async (tx) => {
      const { scriptVersionId, sceneNumber } = await lockScene(tx, sceneId);
      const last = await tx.shot.aggregate({ where: { sceneId }, _max: { shotNumber: true } });
      const shotNumber = body.shotNumber ?? (last._max.shotNumber ?? 0) + 1;
      const taken = await tx.shot.count({ where: { sceneId, shotNumber } });
      if (taken > 0) throw new AppError('UNIQUE_CONSTRAINT');
      await this.gates.artifactChanged(tx, (await sceneOutputRef(tx, sceneId))!);
      const now = this.clock.now();
      const shot = await tx.shot.create({
        data: {
          id: this.crypto.newId(),
          sceneId,
          shotNumber,
          description: body.description ?? null,
          cameraMovement: body.cameraMovement ?? null,
          framing: body.framing ?? null,
          durationMs: body.durationMs,
          settings: DEFAULT_SHOT_SETTINGS,
          status: 'DRAFT',
          createdAt: now,
          updatedAt: now,
        },
      });
      await unmarkRemoved(tx, scriptVersionId, partName(sceneNumber, shotNumber));
      return shot.id;
    });
    return this.access.view(id);
  }

  async update(actor: UserActor, shotId: string, body: UpdateBody): Promise<Shot> {
    const { project } = await this.access.shot(actor, shotId, 'studio.project.edit');
    await this.prisma.inTransaction(async (tx) => {
      await lockShot(tx, shotId);
      if (body.selectedModelId) await this.requireEligible(tx, actor, project, body.selectedModelId);
      await tx.shot.update({
        where: { id: shotId },
        data: {
          ...(body.description !== undefined ? { description: body.description } : {}),
          ...(body.cameraMovement !== undefined ? { cameraMovement: body.cameraMovement } : {}),
          ...(body.framing !== undefined ? { framing: body.framing } : {}),
          ...(body.durationMs !== undefined ? { durationMs: body.durationMs } : {}),
          ...(body.selectedModelId !== undefined ? { selectedModelId: body.selectedModelId } : {}),
          updatedAt: this.clock.now(),
        },
      });
    });
    return this.access.view(shotId);
  }

  /**
   * Removes a shot, never while one of its jobs runs. Its takes stay in the media library. The shot list is part of the
   * G4 artifact, so an approval of the scene output is voided. The board does not ask for the shot again, although the script
   * has it. Audited.
   */
  async delete(actor: UserActor, shotId: string): Promise<void> {
    const { scene } = await this.access.shot(actor, shotId, 'studio.project.edit');
    await this.prisma.inTransaction(async (tx) => {
      const { scriptVersionId, sceneNumber } = await lockScene(tx, scene.id);
      const shot = await lockShot(tx, shotId);
      const running = await tx.generationJob.count({ where: { shotId, status: { in: [...UNFINISHED] } } });
      if (running > 0) throw new AppError('INVALID_STATE', { currentState: 'GENERATING' });
      await this.gates.artifactChanged(tx, (await sceneOutputRef(tx, scene.id))!);
      await tx.shot.delete({ where: { id: shotId } });
      await markRemoved(tx, scriptVersionId, partName(sceneNumber, shot.shotNumber));
      this.audit.record(tx, {
        action: 'studio.shot.delete',
        entityType: 'shot',
        entityId: shotId,
        before: {
          sceneId: shot.sceneId,
          shotNumber: shot.shotNumber,
          status: shot.status,
          selectedResultId: shot.selectedResultId,
        },
      });
    });
  }

  /**
   * Saves the prompt, settings and references. The prompt is checked by the same safety rules as the gateway
   * (PROMPT_BLOCKED). A shot that has no words yet remembers a refusal, so the board does not offer them again. The camera
   * preset in the prompt sets `cameraMovement` (its ru label). `references` replaces the list; omitted, the stored references
   * stay. Omitted settings stay too, but not the text that an earlier prompt was made of.
   */
  async setPrompt(actor: UserActor, shotId: string, body: PromptBody): Promise<Shot> {
    const { project } = await this.access.shot(actor, shotId, 'studio.project.edit');
    if (body.promptTemplateVersionId)
      throw invalid('body.promptTemplateVersionId', 'Prompt templates are not part of this build');
    const verdict = await this.safety.checkInput(body);
    if (!verdict.ok) {
      await this.prisma.shot.updateMany({
        where: { id: shotId, prompt: null },
        data: { isPromptRefused: true },
      });
      throw new AppError('PROMPT_BLOCKED', { rule: verdict.rule, word: verdict.word });
    }
    const references = body.references ? dedupe(body.references) : null;
    if (references) await this.requireFrames(actor, project, references);
    await this.prisma.inTransaction(async (tx) => {
      const shot = await lockShot(tx, shotId);
      const now = this.clock.now();
      const camera = cameraMovementOf(body.prompt);
      await tx.shot.update({
        where: { id: shotId },
        data: {
          prompt: body.prompt,
          isPromptRefused: false,
          ...(body.negativePrompt !== undefined ? { negativePrompt: body.negativePrompt } : {}),
          settings: settingsAfterPrompt(shot, body) as Prisma.InputJsonValue,
          ...(camera !== undefined ? { cameraMovement: camera } : {}),
          status: statusAfterPrompt(shot.status),
          updatedAt: now,
        },
      });
      if (references) {
        await tx.shotReference.deleteMany({ where: { shotId } });
        await tx.shotReference.createMany({
          data: references.map(({ assetId, kind }, sortOrder) => ({
            id: this.crypto.newId(),
            shotId,
            assetId,
            kind,
            sortOrder,
            createdAt: now,
            updatedAt: now,
          })),
        });
      }
    });
    return this.access.view(shotId);
  }

  /** References are READY pictures the person may reach; at most one first and one last frame. */
  private async requireFrames(
    actor: UserActor,
    project: ProductionProject,
    references: readonly { assetId: string; kind: string }[],
  ): Promise<void> {
    for (const kind of ['FIRST_FRAME', 'LAST_FRAME'])
      if (references.filter((ref) => ref.kind === kind).length > 1)
        throw invalid('body.references', `A shot has one ${kind}`);
    for (const { assetId } of references) {
      const asset = await this.assets.requireAccess(actor, assetId, ['studio.project.edit']);
      if (asset.status !== 'READY') throw new AppError('FILE_QUARANTINED');
      if (asset.kind !== 'IMAGE') throw invalid('body.references', 'A reference is a picture');
      if (asset.projectId !== null && asset.projectId !== project.id) throw notFound('asset');
    }
  }

  /** A model chosen for a shot must be able to make its takes now (BR-1241, BR-1337). A paid one: only the owner (D-045). */
  private async requireEligible(
    tx: Tx,
    actor: UserActor,
    project: ProductionProject,
    modelId: string,
  ): Promise<void> {
    const list = await this.registry.candidates(
      'VIDEO_GENERATION',
      { projectId: project.id, publishable: project.publishable, modelId, ownerAsks: isOwner(actor) },
      tx,
    );
    if (list.eligible.some(({ model }) => model.id === modelId)) return;
    const excluded = list.excluded.find((row) => row.modelId === modelId);
    if (!excluded) throw notFound('model');
    throw new AppError('MODEL_NOT_ELIGIBLE', {
      reasons: excluded.reasons.map((reason) => `${excluded.modelKey}: ${EXCLUSIONS[reason].label}`),
    });
  }
}

const dedupe = <T extends { assetId: string; kind: string }>(refs: readonly T[]): T[] => {
  const seen = new Set<string>();
  return refs.filter(({ assetId, kind }) => {
    const key = `${assetId}:${kind}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};
