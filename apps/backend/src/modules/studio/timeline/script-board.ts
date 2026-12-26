import type { Screenplay } from '@platform/contracts';
import { boardOfScript } from '@platform/contracts/dist/script-text';
import { partName } from '../story/board-marks';

/** What the approved script wants to see on the board. */
export interface ScriptBoard {
  /** Every scene that has something to film, with the numbers of its shots. */
  scenes: readonly { sceneNumber: number; shots: readonly number[] }[];
  /** Scenes that give no shot, such as a closing title or one that a person removed. They may stay as they are. */
  nothingToFilm: readonly number[];
  /**
   * False: a person made his own scenes in place of those that the program would have made from the text. The board does not
   * ask for the others then.
   */
  isBinding: boolean;
}

/**
 * The same reading of a script as on the board (`scriptBoardPlan` of the web), so the film misses what the board offers to
 * add. `onBoard`: the scenes that belong to this version. `removed`: what a person took off the board (`board-marks.ts`).
 */
export function scriptBoardOf(
  content: Pick<Screenplay, 'scenes'>,
  onBoard: readonly { sceneNumber: number; heading: string | null }[],
  removed: readonly string[] = [],
): ScriptBoard {
  const { scenes, byRule } = boardOfScript(content);
  // In a script with written shots, a scene without one was forgotten. By rule every scene with an action gets one.
  const isEmpty = ({ shots }: (typeof scenes)[number]) => byRule && shots.length === 0;
  const isOwn = ({ sceneNumber, heading }: (typeof onBoard)[number]) =>
    scenes.some((scene) => scene.sceneNumber === sceneNumber && scene.heading !== heading);
  const left = scenes.map((scene) => {
    const { sceneNumber } = scene;
    const shots = scene.shots
      .map((_, index) => index + 1)
      .filter((shotNumber) => !removed.includes(partName(sceneNumber, shotNumber)));
    const isRemoved =
      removed.includes(partName(sceneNumber)) || (scene.shots.length > 0 && shots.length === 0);
    return { sceneNumber, shots, isNothing: isRemoved || isEmpty(scene) };
  });
  return {
    scenes: left
      .filter(({ isNothing }) => !isNothing)
      .map(({ sceneNumber, shots }) => ({ sceneNumber, shots })),
    nothingToFilm: left.filter(({ isNothing }) => isNothing).map(({ sceneNumber }) => sceneNumber),
    isBinding: !(byRule && onBoard.some(isOwn)),
  };
}
