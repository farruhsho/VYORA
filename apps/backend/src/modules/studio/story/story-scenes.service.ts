import type { CharacterContinuity, RouteBody, Scene, SceneSummary, routes } from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import type { Prisma, ProductionProject, Scene as SceneRow } from '@prisma/client';
import { AppError } from '../../../common/errors/app-error';
import { AuditService } from '../../../kernel/audit/audit.service';
import { Clock } from '../../../kernel/clock/clock';
import type { UserActor } from '../../../kernel/context/actor';
import { CryptoService } from '../../../kernel/crypto/crypto.service';
import { contentHash } from '../../../kernel/util/canonical-json';
import { iso } from '../../../kernel/util/time';
import { PrismaService, type Tx } from '../../../prisma/prisma.service';
import { MediaAssetsService } from '../../media/media-assets.service';
import { GatesService } from '../../studio-core/gates.service';
import { isOfReplacedScript } from '../timeline/replaced-script';
import { markRemoved, partName, unmarkRemoved } from './board-marks';
import { refuseSandbox, StoryAccess } from './story-access';
import {
  isTestTake,
  SELECTED_TAKE_TEST_SELECT,
  sceneGateSubject,
  sceneOutputRef,
  scriptVersionRef,
} from './story-artifacts';
import { STORY_MESSAGE, storyMessage } from './story-messages';
import { StoryViews, UNFINISHED_JOB_STATUSES } from './story-views';

type CreateBody = RouteBody<typeof routes.studio.createScene>;
type UpdateBody = RouteBody<typeof routes.studio.updateScene>;
type KeepBody = RouteBody<typeof routes.studio.keepStaleScene>;

/** Fields of a scene that change what is generated from it. */
const CONTENT_FIELDS = [
  'heading',
  'locationId',
  'timeOfDay',
  'mood',
  'visualStyle',
  'cameraDirection',
  'durationTargetMs',
  'negativePrompt',
  'selectedModelId',
] as const;
type ContentField = (typeof CONTENT_FIELDS)[number];

/** Shots whose takes become outdated when their scene changes. */
const MADE_STATUSES = ['GENERATED', 'SELECTED'] as const;

/** Scenes of an episode: made by hand from the approved script version (G1), edited, kept when stale, deleted. */
@Injectable()
export class StoryScenesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly crypto: CryptoService,
    private readonly audit: AuditService,
    private readonly gates: GatesService,
    private readonly assets: MediaAssetsService,
    private readonly access: StoryAccess,
    private readonly views: StoryViews,
  ) {}

  async list(actor: UserActor, episodeId: string): Promise<{ items: SceneSummary[] }> {
    await this.access.episode(actor, episodeId, 'studio.project.read');
    const rows = await this.prisma.scene.findMany({
      where: { episodeId },
      orderBy: [{ sceneNumber: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
    });
    return { items: await this.summaries(rows) };
  }

  async create(actor: UserActor, episodeId: string, body: CreateBody): Promise<Scene> {
    const { project } = await this.access.episode(actor, episodeId, 'studio.project.edit');
    refuseSandbox(project);
    refuseUnstored(body);
    const id = await this.prisma.inTransaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM scripts WHERE episode_id = ${episodeId}::uuid FOR UPDATE`;
      const approved = await this.approvedVersion(tx, project, episodeId);
      await this.requireReferences(tx, project, body);
      const sceneNumber =
        body.sceneNumber ??
        ((
          await tx.scene.aggregate({
            where: { scriptVersionId: approved.id },
            _max: { sceneNumber: true },
          })
        )._max.sceneNumber ?? 0) + 1;
      const isTaken = await tx.scene.count({ where: { scriptVersionId: approved.id, sceneNumber } });
      if (isTaken > 0) throw new AppError('UNIQUE_CONSTRAINT');
      const now = this.clock.now();
      const fields = contentOf(body);
      const characterIds = [...new Set(body.characterIds ?? [])];
      const sceneId = this.crypto.newId();
      await tx.scene.create({
        data: {
          id: sceneId,
          projectId: project.id,
          episodeId,
          scriptVersionId: approved.id,
          sceneNumber,
          ...fields,
          status: 'DRAFT',
          version: 1,
          contentHash: sceneHash(fields, characterIds, []),
          createdAt: now,
          updatedAt: now,
        },
      });
      await this.setCharacters(tx, { id: sceneId, episodeId, sceneNumber }, characterIds);
      await unmarkRemoved(tx, approved.id, partName(sceneNumber));
      return sceneId;
    });
    return this.get(actor, id);
  }

  async get(actor: UserActor, sceneId: string): Promise<Scene> {
    const { project, scene } = await this.access.scene(actor, sceneId, 'studio.project.read');
    return this.view(project, scene);
  }

  /**
   * Saves scene fields. When shots of the scene already have takes, they become STALE and the scene too, and the G4
   * approval of the old output is voided through `GatesService.artifactChanged`. Nothing regenerates.
   */
  async update(actor: UserActor, sceneId: string, body: UpdateBody): Promise<Scene> {
    const { project } = await this.access.scene(actor, sceneId, 'studio.project.edit');
    refuseUnstored(body);
    await this.prisma.inTransaction(async (tx) => {
      const scene = await this.lockScene(tx, sceneId);
      await this.requireReferences(tx, project, body);
      if (body.references)
        for (const { assetId } of body.references)
          await this.assets.requireAccess(actor, assetId, ['studio.project.edit']);
      const before = await this.contentFacts(tx, scene);
      const fields = { ...sceneFields(scene), ...contentOf(body) };
      const characterIds = body.characterIds ? [...new Set(body.characterIds)] : before.characterIds;
      const references = body.references ? dedupe(body.references) : before.references;
      const hash = sceneHash(fields, characterIds, references);
      if (hash === scene.contentHash) return;
      // A take that is still being made was asked for with the old scene. Editing now would let it arrive later as a
      // fresh take of the new version, so the edit waits until the jobs end (or are cancelled).
      if ((await this.unfinishedJobs(tx, sceneId)) > 0)
        throw new AppError('INVALID_STATE', { currentState: 'GENERATING' });
      const outputBefore = (await sceneOutputRef(tx, sceneId))!;
      const made = await tx.shot.findMany({
        where: { sceneId, status: { in: [...MADE_STATUSES] } },
        select: { id: true },
      });
      const now = this.clock.now();
      await tx.scene.update({
        where: { id: sceneId },
        data: {
          ...contentOf(body),
          version: scene.version + 1,
          contentHash: hash,
          ...(made.length > 0 ? { status: 'STALE' } : {}),
          updatedAt: now,
        },
      });
      if (body.characterIds) await this.setCharacters(tx, scene, characterIds);
      if (body.references) {
        await tx.sceneReference.deleteMany({ where: { sceneId } });
        await tx.sceneReference.createMany({
          data: references.map(({ assetId, kind }, sortOrder) => ({
            id: this.crypto.newId(),
            sceneId,
            assetId,
            kind,
            sortOrder,
            createdAt: now,
            updatedAt: now,
          })),
        });
      }
      if (made.length > 0)
        await tx.shot.updateMany({
          where: { id: { in: made.map(({ id }) => id) } },
          data: { status: 'STALE', updatedAt: now },
        });
      // The output that G4 approved is gone: void the approval and what was made from it.
      await this.gates.artifactChanged(tx, outputBefore);
    });
    return this.get(actor, sceneId);
  }

  /** The board does not ask for the scene again, although the script has it. */
  async delete(actor: UserActor, sceneId: string): Promise<void> {
    await this.access.scene(actor, sceneId, 'studio.project.edit');
    await this.prisma.inTransaction(async (tx) => {
      const scene = await this.lockScene(tx, sceneId);
      if ((await this.unfinishedJobs(tx, sceneId)) > 0)
        throw new AppError('INVALID_STATE', { currentState: 'GENERATING' });
      const output = (await sceneOutputRef(tx, sceneId))!;
      await this.gates.artifactChanged(tx, output);
      // Takes stay in the media library: results and assets are not deleted with the scene.
      await tx.scene.delete({ where: { id: sceneId } });
      await unmarkRemoved(tx, scene.scriptVersionId, partName(scene.sceneNumber));
      await markRemoved(tx, scene.scriptVersionId, partName(scene.sceneNumber));
      this.audit.record(tx, {
        action: 'studio.scene.delete',
        entityType: 'scene',
        entityId: sceneId,
        before: {
          episodeId: scene.episodeId,
          scriptVersionId: scene.scriptVersionId,
          sceneNumber: scene.sceneNumber,
          version: scene.version,
          heading: scene.heading,
        },
      });
    });
  }

  /** Keeps the takes of a stale scene. G4 was voided by the change and must be decided again. */
  async keepStale(actor: UserActor, sceneId: string, body: KeepBody): Promise<Scene> {
    await this.access.scene(actor, sceneId, 'studio.project.edit');
    await this.prisma.inTransaction(async (tx) => {
      const scene = await this.lockScene(tx, sceneId);
      if (scene.status !== 'STALE') throw new AppError('INVALID_STATE', { currentState: scene.status });
      const now = this.clock.now();
      const stale = await tx.shot.findMany({
        where: { sceneId, status: 'STALE' },
        select: { id: true, selectedResultId: true },
      });
      const selected = stale.filter(({ selectedResultId }) => selectedResultId !== null).map(({ id }) => id);
      const generated = stale.filter(({ selectedResultId }) => selectedResultId === null).map(({ id }) => id);
      await tx.shot.updateMany({
        where: { id: { in: selected } },
        data: { status: 'SELECTED', updatedAt: now },
      });
      await tx.shot.updateMany({
        where: { id: { in: generated } },
        data: { status: 'GENERATED', updatedAt: now },
      });
      await tx.scene.update({
        where: { id: sceneId },
        data: { status: stale.length > 0 ? 'GENERATED' : 'DRAFT', updatedAt: now },
      });
      this.audit.record(tx, {
        action: 'studio.scene.keep_stale',
        entityType: 'scene',
        entityId: sceneId,
        before: { status: 'STALE', version: scene.version },
        after: { keptShotIds: stale.map(({ id }) => id) },
        reasonText: body.reason,
      });
    });
    return this.get(actor, sceneId);
  }

  async view(project: ProductionProject, scene: SceneRow): Promise<Scene> {
    const [[summary], characters, references, dialogue, shots, blockers] = await Promise.all([
      this.summaries([scene]),
      this.prisma.sceneCharacter.findMany({
        where: { sceneId: scene.id },
        include: { character: { select: { name: true } } },
        orderBy: { createdAt: 'asc' },
      }),
      this.prisma.sceneReference.findMany({
        where: { sceneId: scene.id },
        include: { asset: true },
        orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
      }),
      this.prisma.dialogueLine.findMany({ where: { sceneId: scene.id }, orderBy: { lineNo: 'asc' } }),
      this.prisma.shot.findMany({ where: { sceneId: scene.id }, orderBy: { shotNumber: 'asc' } }),
      this.blockers(project, scene),
    ]);
    const characterIds = characters.map(({ characterId }) => characterId);
    return {
      ...summary!,
      projectId: scene.projectId,
      locationId: scene.locationId,
      timeOfDay: scene.timeOfDay,
      mood: scene.mood,
      visualStyle: scene.visualStyle,
      cameraDirection: scene.cameraDirection,
      // No column holds these in this build; saving them is refused, so they are always empty.
      lighting: null,
      audioRequirements: null,
      negativePrompt: scene.negativePrompt,
      selectedModelId: scene.selectedModelId,
      dialogue: dialogue.map((line) => ({
        id: line.id,
        lineNo: line.lineNo,
        characterId: line.characterId,
        text: line.text,
        emotion: line.emotion,
        deliveryNotes: line.deliveryNotes,
        startMs: line.startMs,
        endMs: line.endMs,
      })),
      characters: characters.map((row): CharacterContinuity => ({
        sceneId: scene.id,
        characterId: row.characterId,
        characterName: row.character.name,
        characterVersion: row.characterVersion,
        identityVersionId: row.identityVersionId,
        outfitId: row.outfitId,
        hair: row.hair,
        injuries: row.injuries,
        objects: objectsOf(row.objects),
        emotionalState: row.emotionalState,
        exitState: (row.exitState ?? null) as CharacterContinuity['exitState'],
        continuityNotes: row.continuityNotes,
        previousSceneId: null,
        warnings: [],
      })),
      continuityRules: [],
      references: await Promise.all(
        references.map(async ({ kind, sortOrder, asset }) => ({
          kind,
          sortOrder,
          asset: await this.views.asset(asset),
        })),
      ),
      shots: await this.views.shots(
        { id: scene.id, sceneNumber: scene.sceneNumber, locationId: scene.locationId, characterIds },
        shots,
      ),
      generationBlockers: blockers,
      updatedAt: iso(scene.updatedAt),
    };
  }

  private async summaries(rows: readonly SceneRow[]): Promise<SceneSummary[]> {
    if (rows.length === 0) return [];
    const ids = rows.map(({ id }) => id);
    const [shots, decisions, approvedVersions, keys] = await Promise.all([
      this.prisma.shot.findMany({
        where: { sceneId: { in: ids } },
        select: {
          id: true,
          sceneId: true,
          selectedResultId: true,
          shotNumber: true,
          selectedResult: SELECTED_TAKE_TEST_SELECT,
        },
        orderBy: { shotNumber: 'asc' },
      }),
      this.views.latestDecisions('G4_SCENE_OUTPUT', ids),
      this.prisma.scriptVersion.findMany({
        where: { id: { in: [...new Set(rows.map(({ scriptVersionId }) => scriptVersionId))] } },
        select: { id: true, version: true, script: { select: { approvedVersionNo: true } } },
      }),
      this.prisma.shotReference.findMany({
        where: { kind: 'FIRST_FRAME', shot: { sceneId: { in: ids } } },
        include: { asset: true, shot: { select: { sceneId: true, shotNumber: true } } },
        orderBy: [{ sortOrder: 'asc' }],
      }),
    ]);
    const staff = await this.views.staff([...decisions.values()].map(({ decidedById }) => decidedById));
    return Promise.all(
      rows.map(async (scene): Promise<SceneSummary> => {
        const own = shots
          .filter(({ sceneId }) => sceneId === scene.id)
          .map((shot) => ({ ...shot, selectedIsTest: isTestTake(shot.selectedResult) }));
        const selected = own.filter(({ selectedResultId }) => selectedResultId !== null).length;
        const version = approvedVersions.find(({ id }) => id === scene.scriptVersionId);
        const staleReasons = [
          ...(scene.status === 'STALE' ? [STORY_MESSAGE.sceneStale] : []),
          ...(version && isOfReplacedScript(version)
            ? [storyMessage(STORY_MESSAGE.scriptVersionSuperseded, version.version)]
            : []),
        ];
        const key = keys
          .filter(({ shot }) => shot.sceneId === scene.id)
          .sort((a, b) => a.shot.shotNumber - b.shot.shotNumber)[0];
        return {
          id: scene.id,
          episodeId: scene.episodeId,
          scriptVersionId: scene.scriptVersionId,
          sceneNumber: scene.sceneNumber,
          heading: scene.heading,
          status: scene.status,
          version: scene.version,
          durationTargetMs: scene.durationTargetMs,
          thumbnailUrl: key ? (await this.views.asset(key.asset)).thumbnailUrl : null,
          shotCount: own.length,
          readyShotCount: selected,
          gate: this.views.gate(
            'G4_SCENE_OUTPUT',
            sceneGateSubject(scene, own),
            decisions.get(scene.id) ?? null,
            staff,
            '',
          ),
          staleReasons,
        };
      }),
    );
  }

  /** Why the scene cannot be shot now. The shots module checks the same gates before it spends anything. */
  private async blockers(project: ProductionProject, scene: SceneRow): Promise<string[]> {
    const blockers: string[] = [];
    const version = await this.prisma.scriptVersion.findUnique({
      where: { id: scene.scriptVersionId },
      select: { id: true, contentHash: true },
    });
    const isApproved =
      version !== null &&
      (await this.gates.isApproved(
        null,
        'G1_SCRIPT',
        scriptVersionRef({ ...version, projectId: project.id, episodeId: scene.episodeId }),
      ));
    if (!isApproved) blockers.push(STORY_MESSAGE.scriptNotApproved);
    const unlocked = await this.prisma.sceneCharacter.findMany({
      where: { sceneId: scene.id, identityVersionId: null },
      include: { character: { select: { name: true } } },
    });
    for (const { character } of unlocked)
      blockers.push(storyMessage(STORY_MESSAGE.identityNotLocked, character.name));
    if (scene.status === 'STALE') blockers.push(STORY_MESSAGE.sceneStale);
    return blockers;
  }

  /** The approved version of the script of the episode; GATE_NOT_PASSED(G1) without one. */
  private async approvedVersion(tx: Tx, project: ProductionProject, episodeId: string) {
    const script = await tx.script.findUnique({ where: { episodeId } });
    const version =
      script?.approvedVersionNo != null
        ? await tx.scriptVersion.findUnique({
            where: { scriptId_version: { scriptId: script.id, version: script.approvedVersionNo } },
          })
        : null;
    if (
      !version ||
      !(await this.gates.isApproved(
        tx,
        'G1_SCRIPT',
        scriptVersionRef({ ...version, projectId: project.id, episodeId }),
      ))
    )
      throw new AppError('GATE_NOT_PASSED', { gate: 'G1_SCRIPT' });
    return version;
  }

  /** Characters, places and models must belong to the project (or exist), so nothing points at another studio. */
  private async requireReferences(
    tx: Tx,
    project: ProductionProject,
    body: { locationId?: string | null; characterIds?: string[]; selectedModelId?: string | null },
  ): Promise<void> {
    if (body.locationId) {
      const found = await tx.location.count({ where: { id: body.locationId, projectId: project.id } });
      if (found === 0) throw invalid('body.locationId', 'The location is not in this project');
    }
    if (body.characterIds && body.characterIds.length > 0) {
      const ids = [...new Set(body.characterIds)];
      const found = await tx.character.count({
        where: { id: { in: ids }, projectId: project.id, deletedAt: null },
      });
      if (found !== ids.length) throw invalid('body.characterIds', 'A character is not in this project');
    }
    if (body.selectedModelId) {
      const found = await tx.aiModel.count({ where: { id: body.selectedModelId } });
      if (found === 0) throw invalid('body.selectedModelId', 'The model does not exist');
    }
  }

  /**
   * Sets who is in the scene. A character that joins starts from its state in its previous scene of the episode, with
   * that scene's exit state applied; the identity is the locked version, if there is one (G2).
   */
  private async setCharacters(
    tx: Tx,
    scene: { id: string; episodeId: string; sceneNumber: number },
    characterIds: readonly string[],
  ): Promise<void> {
    await tx.sceneCharacter.deleteMany({
      where: { sceneId: scene.id, characterId: { notIn: [...characterIds] } },
    });
    const present = new Set(
      (await tx.sceneCharacter.findMany({ where: { sceneId: scene.id }, select: { characterId: true } })).map(
        ({ characterId }) => characterId,
      ),
    );
    const now = this.clock.now();
    for (const characterId of characterIds) {
      if (present.has(characterId)) continue;
      const [character, locked, previous] = await Promise.all([
        tx.character.findUniqueOrThrow({ where: { id: characterId }, select: { version: true } }),
        tx.characterIdentityVersion.findFirst({
          where: { characterId, state: 'LOCKED' },
          orderBy: { version: 'desc' },
          select: { id: true },
        }),
        tx.sceneCharacter.findFirst({
          where: {
            characterId,
            scene: { episodeId: scene.episodeId, sceneNumber: { lt: scene.sceneNumber } },
          },
          orderBy: { scene: { sceneNumber: 'desc' } },
        }),
      ]);
      const exit = (previous?.exitState ?? {}) as Prisma.JsonObject;
      const carried = <T>(key: string, value: T): T => (key in exit ? (exit[key] as T) : value);
      await tx.sceneCharacter.create({
        data: {
          sceneId: scene.id,
          characterId,
          characterVersion: character.version,
          identityVersionId: locked?.id ?? null,
          outfitId: carried('outfitId', previous?.outfitId ?? null),
          hair: carried('hair', previous?.hair ?? null),
          injuries: carried('injuries', previous?.injuries ?? null),
          objects: carried('objects', (previous?.objects ?? []) as Prisma.InputJsonValue),
          emotionalState: carried('emotionalState', previous?.emotionalState ?? null),
          createdAt: now,
          updatedAt: now,
        },
      });
    }
  }

  /** Jobs of the scene or its shots that have not ended. */
  private unfinishedJobs(tx: Tx, sceneId: string): Promise<number> {
    return tx.generationJob.count({
      where: {
        status: { in: [...UNFINISHED_JOB_STATUSES] },
        OR: [{ sceneId }, { shot: { sceneId } }],
      },
    });
  }

  private async lockScene(tx: Tx, sceneId: string): Promise<SceneRow> {
    await tx.$queryRaw`SELECT id FROM scenes WHERE id = ${sceneId}::uuid FOR UPDATE`;
    return tx.scene.findUniqueOrThrow({ where: { id: sceneId } });
  }

  private async contentFacts(tx: Tx, scene: SceneRow) {
    const [characters, references] = await Promise.all([
      tx.sceneCharacter.findMany({ where: { sceneId: scene.id }, select: { characterId: true } }),
      tx.sceneReference.findMany({
        where: { sceneId: scene.id },
        select: { assetId: true, kind: true },
        orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
      }),
    ]);
    return { characterIds: characters.map(({ characterId }) => characterId), references };
  }
}

type SceneFields = Pick<SceneRow, ContentField>;

/** The fields that the body sets. Unset fields stay as they are. */
function contentOf(body: Partial<Record<ContentField, unknown>>): Partial<SceneFields> {
  const fields: Partial<Record<ContentField, unknown>> = {};
  for (const key of CONTENT_FIELDS) if (body[key] !== undefined) fields[key] = body[key];
  return fields as Partial<SceneFields>;
}

export const sceneFields = (scene: SceneRow): SceneFields =>
  Object.fromEntries(CONTENT_FIELDS.map((key) => [key, scene[key]])) as SceneFields;

const dedupe = <T extends { assetId: string; kind: string }>(items: readonly T[]): T[] => {
  const seen = new Set<string>();
  return items.filter(({ assetId, kind }) => {
    const key = `${assetId}:${kind}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

/** Hash of what a scene asks for: its fields, its cast and its references. */
export function sceneHash(
  fields: Partial<SceneFields>,
  characterIds: readonly string[],
  references: readonly { assetId: string; kind: string }[],
): string {
  return contentHash({
    ...Object.fromEntries(CONTENT_FIELDS.map((key) => [key, fields[key] ?? null])),
    characterIds: [...characterIds].sort(),
    references: references.map(({ assetId, kind }) => ({ assetId, kind })),
  });
}

/** `lighting` and `audioRequirements` have no column in this build. Refusing them is honest; dropping them is not. */
function refuseUnstored(body: { lighting?: string | null; audioRequirements?: string | null }): void {
  for (const key of ['lighting', 'audioRequirements'] as const)
    if (body[key] !== undefined && body[key] !== null)
      throw invalid(`body.${key}`, `${key} is not stored in this build; put it in cameraDirection or mood`);
}

const objectsOf = (value: Prisma.JsonValue): CharacterContinuity['objects'] =>
  Array.isArray(value)
    ? value.flatMap((item) =>
        item && typeof item === 'object' && !Array.isArray(item) && typeof item.name === 'string'
          ? [{ name: item.name, ...(typeof item.note === 'string' ? { note: item.note } : {}) }]
          : [],
      )
    : [];

const invalid = (path: string, message: string) =>
  new AppError('VALIDATION_FAILED', [{ path, code: 'custom', message }]);
