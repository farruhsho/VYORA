/**
 * What the page «Снять по очереди» is about to buy: which scenes, how each of them begins and what the price list says about
 * it. No React and no I/O. The server prices the list again and keeps the order of the script.
 */
import type { AiSellerPricing, ShootBoard, ShootScene, StartShootRequest } from '@platform/contracts';
import { readCastLines, withoutCastLines } from '@platform/contracts/dist/cast-lines';
import type { HappyWanResolution } from '@platform/contracts/dist/video-studio';
import type { Actor } from '@/features/studio-actors/api';
import { castOfShot } from '@/features/studio-actors/inPicture';
import { actorPrompt } from '@/features/studio-actors/prompt';
import { cloudSecondsOf, listPriceOf } from '@/features/video-studio/cloud';

/** What a person changed by hand. What nobody touched follows the rules below. */
export interface Choices {
  picked: Readonly<Record<string, boolean>>;
  continues: Readonly<Record<string, boolean>>;
  /** «Переносить последний кадр и на новое место». */
  carriesOver: boolean;
}
export const NO_CHOICES: Choices = { picked: {}, continues: {}, carriesOver: false };

export interface ListRow {
  scene: ShootScene;
  /** Its number in the episode, as the script counts: every 5 seconds are a scene. */
  number: number;
  /** The words of the person, without the lines about the photos. */
  words: string;
  mayPick: boolean;
  isPicked: boolean;
  /** The scene before has a video, or gets one in the same run. */
  mayContinue: boolean;
  continues: boolean;
  /** Whose photos go along when it begins anew. */
  cast: Actor[];
  /** Named in the prompt, but not clearly in the picture. */
  maybe: Actor[];
}

const isBusy = ({ state }: ShootScene): boolean =>
  state === 'SHOOTING' || state === 'PREPARING' || state === 'WAITING';

/** The people whom the prompt already names by their photos, otherwise those whom the text shows. */
function castOf(scene: ShootScene, actors: readonly Actor[]): Pick<ListRow, 'cast' | 'maybe'> {
  const chosen = new Set(readCastLines(scene.prompt ?? '')?.sentences.map(({ name }) => name));
  const cast = actors.filter(({ name }) => chosen.has(name.replace(/\s+/g, ' ').trim()));
  if (cast.length > 0) return { cast, maybe: [] };
  const { inPicture, maybe } = castOfShot(
    { description: scene.description ?? '', prompt: withoutCastLines(scene.prompt ?? '') },
    actors,
  );
  return { cast: inPicture, maybe };
}

export function rowsOf(
  scenes: readonly ShootScene[],
  actors: readonly Actor[],
  choices: Choices = NO_CHOICES,
  /** The scenes that a run left undone: «продолжите» means these, also those that have an older video. */
  left: readonly string[] = [],
): ListRow[] {
  const withPhotos = actors.filter((actor) => actorPrompt([actor]).references.length > 0);
  const rows: ListRow[] = [];
  for (const [index, scene] of scenes.entries()) {
    const before = rows[index - 1];
    const mayPick = scene.state !== 'NO_PROMPT' && !isBusy(scene);
    const isPicked =
      mayPick && (choices.picked[scene.shotId] ?? (scene.take === null || left.includes(scene.shotId)));
    const mayContinue = before !== undefined && (before.isPicked || before.scene.take !== null);
    const people = castOf(scene, withPhotos);
    // On a new place the old picture would first have to turn into another one. While no actor has a photo, only the frame
    // keeps a face.
    const byRule = choices.carriesOver || before?.scene.sceneId === scene.sceneId || withPhotos.length === 0;
    rows.push({
      scene,
      number: index + 1,
      words: withoutCastLines(scene.prompt ?? ''),
      mayPick,
      isPicked,
      mayContinue,
      continues: mayContinue && (choices.continues[scene.shotId] ?? byRule),
      ...people,
    });
  }
  return rows;
}

/** Who begins where: what a person has seen before the yes, to compare with the state of this moment. */
export const beginningsOf = (rows: readonly ListRow[]): string =>
  JSON.stringify(
    rows
      .filter(({ isPicked }) => isPicked)
      .map(({ scene, continues, cast }) => [
        scene.shotId,
        continues,
        continues ? [] : cast.map(({ id }) => id),
      ]),
  );

/** The switch for all is of use only when some scene begins anew because its place is new. */
export const hasNewPlaces = (rows: readonly ListRow[]): boolean =>
  rows.some(
    ({ isPicked, mayContinue, continues, scene }, index) =>
      isPicked && mayContinue && !continues && rows[index - 1]?.scene.sceneId !== scene.sceneId,
  );

export function requestOf(
  rows: readonly ListRow[],
  { modelId, resolution }: { modelId: string; resolution: HappyWanResolution },
): StartShootRequest {
  return {
    modelId,
    resolution,
    sound: true,
    scenes: rows
      .filter(({ isPicked }) => isPicked)
      .map(({ scene: { shotId }, continues, cast }) => {
        if (continues) return { shotId, continues, pictures: [] };
        const { references, lines } = actorPrompt(cast);
        return {
          shotId,
          continues,
          pictures: references.map(({ assetId, kind }) => ({ assetId, kind })),
          ...(lines ? { castLines: lines } : {}),
        };
      }),
  };
}

/** By the price list, tax included. Null while no price is known. */
export function priceOf(
  rows: readonly ListRow[],
  pricing: AiSellerPricing | null | undefined,
  resolution: HappyWanResolution,
  now?: number,
): number | null {
  let total = 0;
  for (const { isPicked, scene } of rows) {
    if (!isPicked) continue;
    const price = listPriceOf(
      pricing,
      { resolution, seconds: cloudSecondsOf(scene.durationMs), takes: 1 },
      now,
    );
    if (price === null) return null;
    total += price;
  }
  return total;
}

export const isShooting = (board: ShootBoard | undefined): boolean =>
  board?.run?.state === 'RUNNING' || board?.run?.state === 'STOPPING';
/** Something changes by itself, so the page asks again. */
export const isMoving = (board: ShootBoard | undefined): boolean =>
  isShooting(board) ||
  (board?.scenes.some(({ state }) => state === 'SHOOTING' || state === 'PREPARING') ?? false);

/** A prompt that was edited here keeps the lines about its photos: the form of the shot finds its actors by them. */
export function withWords(prompt: string | null, words: string): string {
  const stored = (prompt ?? '').trimStart();
  const own = readCastLines(stored)?.text;
  return own === undefined ? words : `${stored.slice(0, stored.length - own.length).trimEnd()}\n\n${words}`;
}
