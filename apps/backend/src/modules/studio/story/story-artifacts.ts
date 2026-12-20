import type { Prisma } from '@prisma/client';
import { contentHash } from '../../../kernel/util/canonical-json';
import type { Tx } from '../../../prisma/prisma.service';
import type { ArtifactRef } from '../../studio-core/studio-core.types';
import { STORY_MESSAGE, storyMessage } from './story-messages';
import type { GateSubject } from './story-views';

/**
 * What gates G1 and G4 bind to in this build.
 *
 * - G1: one frozen ScriptVersion (artifact type SCRIPT_VERSION). Its hash is the hash of the screenplay.
 * - G4: the output of one scene (artifact type SCENE): the scene version and the take selected on each of its shots.
 *   Selecting another take, adding or removing a shot or editing the scene gives another hash, so an approval never
 *   covers takes that nobody looked at.
 *
 * The shots module (WP-4) calls `GatesService.artifactChanged(tx, await sceneOutputRef(tx, sceneId))` BEFORE it changes
 * the selection, so the G4 approval of the old selection is voided.
 */

/** Hash of a screenplay. Equal content always gives the same hash. */
export const screenplayHash = (content: unknown): string => contentHash(content);

export interface SceneOutputFacts {
  id: string;
  version: number;
  shots: readonly { id: string; selectedResultId: string | null }[];
}

/** Hash of the output of a scene: its version and the selected take of every shot, in shot order. */
export const sceneOutputHash = ({ id, version, shots }: SceneOutputFacts): string =>
  contentHash({
    sceneId: id,
    version,
    shots: [...shots]
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
      .map((shot) => ({ id: shot.id, selectedResultId: shot.selectedResultId })),
  });

export const scriptVersionRef = (row: {
  id: string;
  contentHash: string;
  projectId: string;
  episodeId: string;
}): ArtifactRef => ({
  type: 'SCRIPT_VERSION',
  id: row.id,
  hash: row.contentHash,
  projectId: row.projectId,
  episodeId: row.episodeId,
  languageCode: null,
});

/** The current G4 artifact of a scene. Null when the scene does not exist. */
export async function sceneOutputRef(
  db: Tx | Prisma.TransactionClient,
  sceneId: string,
): Promise<ArtifactRef | null> {
  const scene = await db.scene.findUnique({
    where: { id: sceneId },
    select: {
      id: true,
      version: true,
      projectId: true,
      episodeId: true,
      shots: { select: { id: true, selectedResultId: true } },
    },
  });
  if (!scene) return null;
  return {
    type: 'SCENE',
    id: scene.id,
    hash: sceneOutputHash(scene),
    projectId: scene.projectId,
    episodeId: scene.episodeId,
    languageCode: null,
  };
}

/** Prisma select of the selected take of a shot that tells whether it is a test (dev-mock) take. */
export const SELECTED_TAKE_TEST_SELECT = {
  select: { job: { select: { isTest: true } }, asset: { select: { isTest: true } } },
} as const;

/** True when a selected take came from a test job or is a test asset. Such a take never passes a gate (spec rule 2). */
export const isTestTake = (
  take: { job: { isTest: boolean }; asset: { isTest: boolean } | null } | null | undefined,
): boolean => take !== null && take !== undefined && (take.job.isTest || take.asset?.isTest === true);

export interface SceneGateShot {
  id: string;
  shotNumber: number;
  selectedResultId: string | null;
  /** The selected take is a test take (see `isTestTake`). */
  selectedIsTest: boolean;
}

/**
 * Why G4 cannot pass for a scene, as message codes, in shot order. Empty when every shot has a selected take that is not
 * a test take and the scene is not stale. The gate service refuses an approval while this is not empty.
 */
export function sceneG4Missing(scene: { status: string }, shots: readonly SceneGateShot[]): string[] {
  if (scene.status === 'STALE') return [STORY_MESSAGE.sceneStale];
  if (shots.length === 0) return [STORY_MESSAGE.noShots];
  const missing: string[] = [];
  for (const shot of [...shots].sort((a, b) => a.shotNumber - b.shotNumber)) {
    if (shot.selectedResultId === null)
      missing.push(storyMessage(STORY_MESSAGE.noSelectedTake, shot.shotNumber));
    else if (shot.selectedIsTest) missing.push(storyMessage(STORY_MESSAGE.testTake, shot.shotNumber));
  }
  return missing;
}

/** The G4 chip subject of a scene: READY only when nothing is missing. */
export function sceneGateSubject(
  scene: { id: string; version: number; status: string },
  shots: readonly SceneGateShot[],
): GateSubject {
  const missing = sceneG4Missing(scene, shots);
  return {
    id: scene.id,
    version: scene.version,
    hash: sceneOutputHash({ id: scene.id, version: scene.version, shots }),
    undecided: missing.length === 0 ? 'READY' : 'NOT_READY',
    missing,
  };
}
