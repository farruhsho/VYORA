import type { Screenplay } from '@platform/contracts';
import { boardOfScript } from '@platform/contracts/dist/script-text';

/** What the approved script wants to see on the board. */
export interface ScriptBoard {
  /** Every scene that has something to film, with the number of its shots. */
  scenes: readonly { sceneNumber: number; shots: number }[];
  /** Scenes that give no shot, such as a closing title. They may stay as they are. */
  nothingToFilm: readonly number[];
  /**
   * False: a person made his own scenes in place of those that the program would have made from the text. The board does not
   * ask for the others then.
   */
  isBinding: boolean;
}

/**
 * The same reading of a script as on the board (`scriptBoardPlan` of the web), so the film misses what the board offers to
 * add. `onBoard`: the scenes that belong to this version.
 */
export function scriptBoardOf(
  content: Pick<Screenplay, 'scenes'>,
  onBoard: readonly { sceneNumber: number; heading: string | null }[],
): ScriptBoard {
  const { scenes, byRule } = boardOfScript(content);
  // In a script with written shots, a scene without one was forgotten. By rule every scene with an action gets one.
  const isEmpty = ({ shots }: (typeof scenes)[number]) => byRule && shots.length === 0;
  const isOwn = ({ sceneNumber, heading }: (typeof onBoard)[number]) =>
    scenes.some((scene) => scene.sceneNumber === sceneNumber && scene.heading !== heading);
  return {
    scenes: scenes
      .filter((scene) => !isEmpty(scene))
      .map(({ sceneNumber, shots }) => ({ sceneNumber, shots: shots.length })),
    nothingToFilm: scenes.filter(isEmpty).map(({ sceneNumber }) => sceneNumber),
    isBinding: !(byRule && onBoard.some(isOwn)),
  };
}
