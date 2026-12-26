import type { Screenplay } from '@platform/contracts';
import {
  boardOfScript,
  boardSceneOf,
  boardShotOf,
  type ScriptScenePlan,
  type ScriptShot,
} from '@platform/contracts/dist/script-text';
import { Injectable } from '@nestjs/common';
import type { ScriptVersion } from '@prisma/client';
import { AuditService } from '../../../kernel/audit/audit.service';
import { Clock } from '../../../kernel/clock/clock';
import { CryptoService } from '../../../kernel/crypto/crypto.service';
import type { Tx } from '../../../prisma/prisma.service';
import { GatesService } from '../../studio-core/gates.service';
import { markRemoved, partName } from './board-marks';
import { sceneOutputRef } from './story-artifacts';
import { sceneFields, sceneHash } from './story-scenes.service';

/** Above every number a shot can have, so a scene can be numbered anew without two shots on one number. */
const ASIDE = 1_000_000;

/** What a take is made from. A shot with the same words is the same shot, whatever its number or its title. */
const wordsOf = ({ durationMs, prompt, title, description }: ScriptShot): string =>
  JSON.stringify([durationMs, prompt || [title, description]]);

/**
 * A corrected script is a new version, and a scene belongs to the version it was made from. On approval every shot whose
 * words are the same goes over to the new version: the row itself, so its takes, its chosen take, its actors and its
 * pictures go with it, and nothing that is paid for has to be paid again. A scene that keeps a shot stays the same scene.
 *
 * What stays with the old version is a shot whose words changed and that somebody worked on. An old shot that is nothing but
 * the words of the script is removed. The new version has its own: the board adds what is missing (`createScene`,
 * `createShot`). What a person took off the board stays away, as long as its words are the same.
 */
@Injectable()
export class StoryCarryOver {
  constructor(
    private readonly clock: Clock,
    private readonly crypto: CryptoService,
    private readonly audit: AuditService,
    private readonly gates: GatesService,
  ) {}

  /** To call in the transaction that approves `version`, with the script locked. */
  async run(tx: Tx, version: ScriptVersion, episodeId: string): Promise<void> {
    const plan = boardOf(version.content).scenes;
    // Read before anything moves: which version the board belonged to is seen by its scenes.
    const removed = await this.removedWords(tx, version);
    const placed = await this.moveShots(tx, version, episodeId, plan);
    for (const { sceneNumber, shots } of plan) {
      const left = shots.flatMap((said, index) => {
        const part = partName(sceneNumber, index + 1);
        const at = placed.has(part) ? -1 : removed.indexOf(wordsOf(said));
        if (at < 0) return [];
        removed.splice(at, 1);
        return [part];
      });
      const isWhole = left.length > 0 && left.length === shots.length;
      for (const part of isWhole ? [partName(sceneNumber)] : left) await markRemoved(tx, version.id, part);
    }
  }

  /** The words of every shot that a person took off the board before this version. */
  private async removedWords(tx: Tx, version: ScriptVersion): Promise<string[]> {
    const last = await tx.scriptVersion.findFirst({
      where: {
        scriptId: version.scriptId,
        id: { not: version.id },
        OR: [{ scenes: { some: {} } }, { removedFromBoard: { isEmpty: false } }],
      },
      orderBy: { version: 'desc' },
      select: { content: true, removedFromBoard: true },
    });
    if (!last || last.removedFromBoard.length === 0) return [];
    return boardOf(last.content).scenes.flatMap(({ sceneNumber, shots }) =>
      shots
        .filter(
          (_, index) =>
            last.removedFromBoard.includes(partName(sceneNumber)) ||
            last.removedFromBoard.includes(partName(sceneNumber, index + 1)),
        )
        .map(wordsOf),
    );
  }

  /** Answers which shots of the new script have the shot of the old one now («2.3»). */
  private async moveShots(
    tx: Tx,
    version: ScriptVersion,
    episodeId: string,
    plan: readonly ScriptScenePlan[],
  ): Promise<ReadonlySet<string>> {
    const placed = new Set<string>();
    const scenes = await this.load(tx, episodeId);
    const old = scenes.filter(({ scriptVersionId }) => scriptVersionId !== version.id);
    if (old.length === 0) return placed;
    const before = await Promise.all(old.map(async ({ id }) => (await sceneOutputRef(tx, id))!));
    const now = this.clock.now();
    const written = writtenShots(old);

    /** Unmoved shots by their words: the newest version first, then in the order of the script. */
    const free = new Map<string, Written[]>();
    for (const one of written) free.set(wordsOf(one.said), [...(free.get(wordsOf(one.said)) ?? []), one]);
    const moved = new Set<string>();
    const renumbered = new Map<string, ScriptScenePlan>();

    for (const scene of plan) {
      const kept = scene.shots.flatMap((said, index) => {
        const from = free.get(wordsOf(said))?.shift();
        return from ? [{ from, said, shotNumber: index + 1 }] : [];
      });
      if (kept.length === 0) continue;
      const known = scenes.find(
        (one) => one.scriptVersionId === version.id && one.sceneNumber === scene.sceneNumber,
      );
      const source = known
        ? undefined
        : mostOf(kept.map(({ from }) => from.scene).filter(({ id }) => !renumbered.has(id)));
      const taken = new Set(known?.shots.map(({ shotNumber }) => shotNumber));
      let sceneId: string;
      if (known) sceneId = known.id;
      else if (source) {
        sceneId = source.id;
        renumbered.set(sceneId, scene);
        // The numbers of this scene are free from here on, also for shots that come from another one.
        await tx.shot.updateMany({ where: { sceneId }, data: { shotNumber: { increment: ASIDE } } });
        const { sceneNumber, ...wanted } = boardSceneOf(scene);
        const fields = {
          ...sceneFields(source),
          ...unlessChanged(source, boardSceneOf(source.said!), wanted),
        };
        await tx.scene.update({
          where: { id: sceneId },
          data: {
            ...fields,
            scriptVersionId: version.id,
            sceneNumber,
            contentHash: sceneHash(
              fields,
              source.characters.map(({ characterId }) => characterId),
              source.references,
            ),
            updatedAt: now,
          },
        });
      } else
        sceneId = await this.addScene(tx, { ...kept[0]!.from.scene, scriptVersionId: version.id }, scene);

      for (const { from, said, shotNumber } of kept) {
        placed.add(partName(scene.sceneNumber, shotNumber));
        if (taken.has(shotNumber)) continue;
        moved.add(from.shot.id);
        await tx.shot.update({
          where: { id: from.shot.id },
          data: {
            sceneId,
            shotNumber,
            // Its number in the script and its title may be new.
            ...unlessChanged(from.shot, boardShotOf(from.said), boardShotOf(said)),
            updatedAt: now,
          },
        });
        if (sceneId !== from.scene.id) await followTakes(tx, from.shot.id, sceneId);
      }
    }

    const removed: string[] = [];
    for (const one of written) {
      if (moved.has(one.shot.id) || !isOnlyScript(one)) continue;
      await tx.shot.delete({ where: { id: one.shot.id } });
      removed.push(one.shot.id);
    }
    await this.settle(tx, { old, renumbered, moved, removed });
    // A scene that a person added belongs to no line of the script: it goes along, behind the scenes of the script.
    const used = scenes.flatMap((one) => (one.scriptVersionId === version.id ? [one.sceneNumber] : []));
    let behind = Math.max(plan.length, ...used);
    for (const scene of old) {
      if (scene.said || scene.scriptVersionId !== old[0]!.scriptVersionId) continue;
      await tx.scene.update({
        where: { id: scene.id },
        data: { scriptVersionId: version.id, sceneNumber: (behind += 1), updatedAt: now },
      });
    }
    const emptied = await this.removeEmpty(tx, old);

    for (const output of before) {
      const after = await sceneOutputRef(tx, output.id);
      if (after?.hash !== output.hash) await this.gates.artifactChanged(tx, output);
    }
    if (moved.size + removed.length + emptied.length > 0)
      this.audit.record(tx, {
        action: 'studio.script.carry_over',
        entityType: 'script_version',
        entityId: version.id,
        after: { movedShotIds: [...moved], removedShotIds: removed, removedSceneIds: emptied },
      });
    return placed;
  }

  private async load(tx: Tx, episodeId: string) {
    // Scenes before shots, like every edit of the board.
    await tx.$queryRaw`SELECT id FROM scenes WHERE episode_id = ${episodeId}::uuid ORDER BY id FOR UPDATE`;
    const rows = await tx.scene.findMany({
      where: { episodeId },
      include: {
        scriptVersion: { select: { version: true, content: true } },
        characters: { select: { characterId: true } },
        references: {
          select: { assetId: true, kind: true },
          orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
        },
        shots: {
          include: { _count: { select: { generationJobs: true, references: true } } },
          orderBy: { shotNumber: 'asc' },
        },
      },
      orderBy: [{ scriptVersion: { version: 'desc' } }, { sceneNumber: 'asc' }],
    });
    const boards = new Map<number, ReturnType<typeof boardOf>>();
    return rows.map((row) => {
      const { version, content } = row.scriptVersion;
      const board = boards.get(version) ?? boardOf(content);
      boards.set(version, board);
      const said = board.scenes.find(({ sceneNumber }) => sceneNumber === row.sceneNumber);
      /** What the script says of this scene. Undefined for one that a person made, also in place of shots by rule. */
      return { ...row, said: board.byRule && said?.heading !== row.heading ? undefined : said };
    });
  }

  private async addScene(
    tx: Tx,
    from: { projectId: string; episodeId: string; scriptVersionId: string },
    scene: ScriptScenePlan,
  ): Promise<string> {
    const { sceneNumber, ...fields } = boardSceneOf(scene);
    const now = this.clock.now();
    const id = this.crypto.newId();
    await tx.scene.create({
      data: {
        id,
        projectId: from.projectId,
        episodeId: from.episodeId,
        scriptVersionId: from.scriptVersionId,
        sceneNumber,
        ...fields,
        contentHash: sceneHash(fields, [], []),
        createdAt: now,
        updatedAt: now,
      },
    });
    return id;
  }

  /** The other shots of a scene that went over: those of the old words go back to the old version, added ones stay. */
  private async settle(
    tx: Tx,
    done: {
      old: readonly OldScene[];
      renumbered: ReadonlyMap<string, ScriptScenePlan>;
      moved: ReadonlySet<string>;
      removed: readonly string[];
    },
  ): Promise<void> {
    for (const scene of done.old) {
      const next = done.renumbered.get(scene.id);
      if (!next) continue;
      let behind = next.shots.length;
      let archiveId: string | null = null;
      for (const shot of scene.shots) {
        if (done.moved.has(shot.id) || done.removed.includes(shot.id)) continue;
        const isAdded = scene.said?.shots[shot.shotNumber - 1] === undefined;
        if (isAdded) {
          await tx.shot.update({ where: { id: shot.id }, data: { shotNumber: (behind += 1) } });
          continue;
        }
        archiveId ??= await this.addScene(tx, scene, scene.said!);
        await tx.shot.update({
          where: { id: shot.id },
          data: { sceneId: archiveId, shotNumber: shot.shotNumber },
        });
        await followTakes(tx, shot.id, archiveId);
      }
    }
  }

  /** Old scenes without a shot that nobody changed: the new version makes its own. */
  private async removeEmpty(tx: Tx, old: readonly OldScene[]): Promise<string[]> {
    const ids = old
      .filter(
        ({ said, version, characters, references }) =>
          said && version === 1 && characters.length === 0 && references.length === 0,
      )
      .map(({ id }) => id);
    const empty = await tx.scene.findMany({
      where: {
        id: { in: ids },
        scriptVersionId: { in: old.map(({ scriptVersionId }) => scriptVersionId) },
        shots: { none: {} },
      },
      select: { id: true },
    });
    const emptyIds = empty.map(({ id }) => id);
    await tx.scene.deleteMany({ where: { id: { in: emptyIds } } });
    return emptyIds;
  }
}

type OldScene = Awaited<ReturnType<StoryCarryOver['load']>>[number];

/** A shot of the board and what its script says there. */
interface Written {
  scene: OldScene;
  shot: OldScene['shots'][number];
  said: ScriptShot;
}

/** A job names the scene of its shot too. */
const followTakes = (tx: Tx, shotId: string, sceneId: string) =>
  tx.generationJob.updateMany({ where: { shotId }, data: { sceneId } });

const boardOf = (content: unknown) => boardOfScript(content as Pick<Screenplay, 'scenes'>);

/** The new words of the script, wherever a person did not write other words on the board. */
const unlessChanged = <T extends object>(
  row: Record<keyof T, unknown>,
  before: NoInfer<T>,
  after: T,
): Partial<T> =>
  Object.fromEntries(
    Object.entries(after).filter(([key]) => row[key as keyof T] === before[key as keyof T]),
  ) as Partial<T>;

const writtenShots = (scenes: readonly OldScene[]): Written[] =>
  scenes.flatMap((scene) =>
    scene.shots.flatMap((shot) => {
      const said = scene.said?.shots[shot.shotNumber - 1];
      return said ? [{ scene, shot, said }] : [];
    }),
  );

/** Nobody worked on it: no take, no picture, and the words are those of the script. */
const isOnlyScript = ({ shot, said }: Written): boolean =>
  shot._count.generationJobs === 0 &&
  shot._count.references === 0 &&
  shot.selectedResultId === null &&
  shot.description === boardShotOf(said).description &&
  (!shot.prompt || shot.prompt.trim() === said.prompt.trim());

/** The scene that stands in the list most often. */
function mostOf(scenes: readonly OldScene[]): OldScene | undefined {
  const count = (scene: OldScene) => scenes.filter(({ id }) => id === scene.id).length;
  return [...scenes].sort((a, b) => count(b) - count(a))[0];
}
