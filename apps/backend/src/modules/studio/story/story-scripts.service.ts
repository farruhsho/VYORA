import {
  ScreenplaySchema,
  type RouteBody,
  type Screenplay,
  type Script,
  type ScriptVersion,
  type routes,
} from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import type { ProductionProject, Prisma, ScriptVersion as ScriptVersionRow } from '@prisma/client';
import { AppError } from '../../../common/errors/app-error';
import { AuditService } from '../../../kernel/audit/audit.service';
import { Clock } from '../../../kernel/clock/clock';
import type { UserActor } from '../../../kernel/context/actor';
import { CryptoService } from '../../../kernel/crypto/crypto.service';
import { StaffOperationsService } from '../../../kernel/staff-operations/staff-operations.service';
import { iso } from '../../../kernel/util/time';
import { PrismaService, type Tx } from '../../../prisma/prisma.service';
import { refuseSandbox, StoryAccess } from './story-access';
import { screenplayHash } from './story-artifacts';
import { STORY_MESSAGE } from './story-messages';
import { StoryViews } from './story-views';

type SaveBody = RouteBody<typeof routes.studio.saveScriptDraft>;
type FreezeBody = RouteBody<typeof routes.studio.createScriptVersion>;
type Check = ScriptVersion['checks'][number];
type Draft = NonNullable<Script['draft']> & { runtimeEstimateSec: number; checks: Check[] };

/** Spoken Russian and English run at about 2.5 words a second; an action line takes about 4 words a second on screen. */
const DIALOGUE_WORDS_PER_SEC = 2.5;
/** Audit entity type of a script version. */
export const SCRIPT_VERSION_ENTITY = 'script_version';
/** Audit actions whose actors made a script version: they may not approve it themselves (G1). */
export const SCRIPT_MAKER_ACTIONS = ['studio.script.save', 'studio.script.freeze'] as const;
const ACTION_WORDS_PER_SEC = 4;

/**
 * The script of an episode. There is no draft table: the draft is the ScriptVersion row numbered one above
 * `scripts.current_version_no`, still DRAFT and the only mutable version. `revision` is the millisecond of its last save
 * (0 before the first), so a save from an older screen gets VERSION_CONFLICT. Freezing it (createScriptVersion) raises
 * `current_version_no`: from then on the row is immutable and can go to gate G1.
 */
@Injectable()
export class StoryScriptsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly crypto: CryptoService,
    private readonly audit: AuditService,
    private readonly once: StaffOperationsService,
    private readonly access: StoryAccess,
    private readonly views: StoryViews,
  ) {}

  async get(actor: UserActor, episodeId: string): Promise<Script> {
    const { project } = await this.access.episode(actor, episodeId, 'studio.project.read');
    const script = await this.prisma.script.findUnique({
      where: { episodeId },
      include: { versions: { orderBy: { version: 'desc' }, take: 2 } },
    });
    const current = script?.versions.find(({ version }) => version === script.currentVersionNo) ?? null;
    const draft = script?.versions.find(({ version }) => version === script.currentVersionNo + 1) ?? null;
    const target = project.targetEpisodeDurationSec;
    return {
      episodeId,
      // setScriptBrief is not bound in this build, so nothing but the target runtime of the project is known.
      brief: {
        goal: null,
        beats: [],
        cliffhanger: null,
        targetRuntimeSec: target !== null && target >= 10 && target <= 1800 ? target : null,
        notes: null,
      },
      current: current ? await this.versionView(project, episodeId, current) : null,
      approvedVersion: script?.approvedVersionNo ?? null,
      draft: draft ? await this.draftView(project, draft) : null,
      staleReasons: [],
    };
  }

  async saveDraft(actor: UserActor, episodeId: string, body: SaveBody): Promise<Draft> {
    const { project } = await this.access.episode(actor, episodeId, 'studio.project.edit');
    refuseSandbox(project);
    const row = await this.prisma.inTransaction(async (tx) => {
      const script = await this.lockScript(tx, project, episodeId);
      const draft = await this.draftOf(tx, script);
      const revision = revisionOf(draft);
      if (body.revision !== revision) throw new AppError('VERSION_CONFLICT', { currentVersion: revision });
      const content = body.content;
      const data = {
        content: content as Prisma.InputJsonObject,
        title: content.title ?? null,
        plainText: plainTextOf(content),
        runtimeEstimateSec: runtimeOf(content),
        contentHash: screenplayHash(content),
        createdById: actor.userId,
        // Strictly later than the last save, so every save has its own revision even with a clock that stands still.
        updatedAt: new Date(Math.max(this.clock.now().getTime(), revision + 1)),
      };
      const saved = draft
        ? await tx.scriptVersion.update({ where: { id: draft.id }, data })
        : await tx.scriptVersion.create({
            data: {
              ...data,
              id: this.crypto.newId(),
              scriptId: script.id,
              version: script.currentVersionNo + 1,
              status: 'DRAFT',
              createdAt: this.clock.now(),
            },
          });
      // `createdById` names only the last person who saved. Each person who wrote in this version gets one audit row,
      // so the four-eyes check of G1 knows every author (not one row per autosave).
      const known = draft
        ? await tx.auditLog.count({
            where: {
              entityType: SCRIPT_VERSION_ENTITY,
              entityId: saved.id,
              action: 'studio.script.save',
              actorUserId: actor.userId,
            },
          })
        : 0;
      if (known === 0)
        this.audit.record(tx, {
          action: 'studio.script.save',
          entityType: SCRIPT_VERSION_ENTITY,
          entityId: saved.id,
          after: { episodeId, version: saved.version, contentHash: saved.contentHash },
        });
      return saved;
    });
    return this.draftView(project, row);
  }

  async freeze(actor: UserActor, episodeId: string, body: FreezeBody): Promise<ScriptVersion> {
    const { project } = await this.access.episode(actor, episodeId, 'studio.project.edit');
    refuseSandbox(project);
    const { id } = await this.prisma.inTransaction((tx) =>
      this.once.once(tx, async () => {
        const script = await this.lockScript(tx, project, episodeId);
        const draft = await this.draftOf(tx, script);
        if (!draft) throw new AppError('INVALID_STATE', { currentState: 'NO_DRAFT' });
        if (body.revision !== revisionOf(draft))
          throw new AppError('VERSION_CONFLICT', { currentVersion: revisionOf(draft) });
        const now = this.clock.now();
        await tx.scriptVersion.update({
          where: { id: draft.id },
          data: {
            status: 'IN_REVIEW',
            changeNote: body.changeNote ?? null,
            // createdById stays the author of the draft; the person who freezes it is in the audit row below.
            updatedAt: new Date(Math.max(now.getTime(), revisionOf(draft) + 1)),
          },
        });
        await tx.script.update({
          where: { id: script.id },
          data: { currentVersionNo: draft.version, updatedAt: now },
        });
        this.audit.record(tx, {
          action: 'studio.script.freeze',
          entityType: SCRIPT_VERSION_ENTITY,
          entityId: draft.id,
          before: { status: 'DRAFT' },
          after: {
            episodeId,
            version: draft.version,
            status: 'IN_REVIEW',
            contentHash: draft.contentHash,
            changeNote: body.changeNote ?? null,
          },
        });
        return { id: draft.id };
      }),
    );
    const row = await this.prisma.scriptVersion.findUniqueOrThrow({ where: { id } });
    return this.versionView(project, episodeId, row);
  }

  async versionView(
    project: ProductionProject,
    episodeId: string,
    row: ScriptVersionRow,
  ): Promise<ScriptVersion> {
    const content = screenplayOf(row.content);
    const [decisions, bible] = await Promise.all([
      this.views.latestDecisions('G1_SCRIPT', [row.id]),
      row.storyBibleVersionId
        ? this.prisma.storyBibleVersion.findUnique({
            where: { id: row.storyBibleVersionId },
            select: { version: true },
          })
        : null,
    ]);
    const latest = decisions.get(row.id) ?? null;
    const staff = await this.views.staff([row.createdById, latest?.decidedById]);
    return {
      id: row.id,
      episodeId,
      version: row.version,
      status: row.status,
      title: row.title,
      runtimeEstimateSec: row.runtimeEstimateSec,
      changeNote: row.changeNote,
      createdBy: staff(row.createdById),
      createdAt: iso(row.createdAt),
      content,
      context: {
        storyBibleVersionId: row.storyBibleVersionId,
        storyBibleVersion: bible?.version ?? null,
        episodeSummaryIds: row.episodeSummaryIds,
        promptTemplateVersionId: row.promptTemplateVersionId,
        modelId: row.modelId,
        generationJobId: row.generationJobId,
      },
      checks: await this.checks(project, content, row.runtimeEstimateSec),
      continuityCheckedAt: null,
      removedFromBoard: row.removedFromBoard,
      gate: this.views.gate(
        'G1_SCRIPT',
        row.status === 'DRAFT'
          ? null
          : { id: row.id, version: row.version, hash: row.contentHash, undecided: 'IN_REVIEW', missing: [] },
        latest,
        staff,
        STORY_MESSAGE.scriptNotFrozen,
      ),
    };
  }

  private async draftView(project: ProductionProject, row: ScriptVersionRow): Promise<Draft> {
    const content = screenplayOf(row.content);
    const staff = await this.views.staff([row.createdById]);
    return {
      content,
      revision: revisionOf(row),
      updatedBy: staff(row.createdById),
      updatedAt: iso(row.updatedAt),
      runtimeEstimateSec: row.runtimeEstimateSec ?? runtimeOf(content),
      checks: await this.checks(project, content, row.runtimeEstimateSec),
    };
  }

  /** The free checks: speakers and places that the project does not know, and the runtime against the target. */
  private async checks(
    project: ProductionProject,
    content: Screenplay,
    runtimeSec: number | null,
  ): Promise<Check[]> {
    const [characters, locations] = await Promise.all([
      this.prisma.character.findMany({
        where: { projectId: project.id, deletedAt: null },
        select: { id: true },
      }),
      this.prisma.location.findMany({ where: { projectId: project.id }, select: { id: true } }),
    ]);
    const knownCharacters = new Set(characters.map(({ id }) => id));
    const knownLocations = new Set(locations.map(({ id }) => id));
    const checks: Check[] = [];
    const add = (
      kind: Check['kind'],
      message: string,
      params: Check['params'],
      sceneId: string | null,
      blockId: string | null,
    ) =>
      checks.push({
        id: `${kind}:${sceneId ?? '-'}:${blockId ?? '-'}`,
        kind,
        severity: 'WARNING',
        message,
        params,
        sceneId,
        blockId,
        // overrideScriptCheck is not bound in this build, and warnings do not block G1.
        canOverride: false,
        override: null,
      });
    for (const scene of content.scenes) {
      const { locationId, locationName } = scene.heading;
      if (locationId !== null && !knownLocations.has(locationId))
        add(
          'UNKNOWN_LOCATION',
          `The location "${locationName}" is not in this project`,
          { location: locationName },
          scene.id,
          null,
        );
      for (const block of scene.blocks) {
        if (block.type !== 'DIALOGUE') continue;
        const { characterId, speaker } = block;
        if (characterId === null)
          add(
            'UNKNOWN_CHARACTER',
            `"${speaker}" speaks but is not a character`,
            { speaker },
            scene.id,
            block.id,
          );
        else if (!knownCharacters.has(characterId))
          add(
            'UNKNOWN_CHARACTER',
            `"${speaker}" is not a character of this project`,
            { speaker },
            scene.id,
            block.id,
          );
      }
    }
    const target = project.targetEpisodeDurationSec;
    const runtime = runtimeSec ?? runtimeOf(content);
    if (target !== null && content.scenes.length > 0 && (runtime > target * 1.2 || runtime < target * 0.5))
      add(
        'RUNTIME',
        `The estimated runtime is ${runtime} s; the target is ${target} s`,
        { runtimeSec: runtime, targetSec: target },
        null,
        null,
      );
    return checks;
  }

  /** Creates the script of the episode on the first save, then locks it, so two saves never interleave. */
  private async lockScript(tx: Tx, project: ProductionProject, episodeId: string) {
    await tx.script.upsert({
      where: { episodeId },
      create: { id: this.crypto.newId(), projectId: project.id, episodeId },
      update: {},
    });
    await tx.$queryRaw`SELECT id FROM scripts WHERE episode_id = ${episodeId}::uuid FOR UPDATE`;
    return tx.script.findUniqueOrThrow({ where: { episodeId } });
  }

  private draftOf(tx: Tx, script: { id: string; currentVersionNo: number }) {
    return tx.scriptVersion.findUnique({
      where: { scriptId_version: { scriptId: script.id, version: script.currentVersionNo + 1 } },
    });
  }
}

const revisionOf = (draft: { updatedAt: Date } | null): number => (draft ? draft.updatedAt.getTime() : 0);

const EMPTY: Screenplay = { scenes: [] };
const screenplayOf = (value: Prisma.JsonValue): Screenplay => {
  const parsed = ScreenplaySchema.safeParse(value);
  return parsed.success ? parsed.data : EMPTY;
};

const words = (text: string): number => text.split(/\s+/).filter(Boolean).length;

/** Seconds on screen: the scene's own estimate when the writer gave one, otherwise counted from its words. */
export function runtimeOf(content: Screenplay): number {
  let total = 0;
  for (const scene of content.scenes) {
    if (scene.estimatedDurationSec !== undefined) {
      total += scene.estimatedDurationSec;
      continue;
    }
    for (const block of scene.blocks) {
      if (block.type === 'DIALOGUE') total += words(block.text) / DIALOGUE_WORDS_PER_SEC;
      else if (block.type === 'ACTION' || block.type === 'CLIFFHANGER')
        total += Math.max(1, words(block.text) / ACTION_WORDS_PER_SEC);
    }
  }
  return Math.round(total);
}

/** The screenplay as plain text, for search and the change view. */
export function plainTextOf(content: Screenplay): string {
  const lines: string[] = [];
  if (content.title) lines.push(content.title);
  for (const scene of content.scenes) {
    const { setting, locationName, timeOfDay } = scene.heading;
    lines.push(`${setting.replace('_', '/')}. ${locationName} - ${timeOfDay}`);
    for (const block of scene.blocks)
      lines.push(block.type === 'DIALOGUE' ? `${block.speaker}: ${block.text}` : block.text);
  }
  return lines.join('\n');
}
