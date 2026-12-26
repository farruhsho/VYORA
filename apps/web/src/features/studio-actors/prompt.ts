/**
 * What the composer sends with the chosen actors: their pictures as references, and the English lines that tell the model
 * who is on which picture. HappyWan knows a picture only by its number («Image 1»), so lines and pictures belong together.
 * A shot and a job keep both, so `splitActorLines` finds the people again: there is no other list of them.
 */
import type { ReferenceKind } from '@platform/contracts';
import { SAME_PEOPLE, castLine, readCastLines, withoutCastLines } from '@platform/contracts/dist/cast-lines';
import { HAPPYWAN } from '@platform/contracts/dist/video-studio';
import type { Actor } from './api';

/** Kinds that show the face, and kinds that show the body with the costume. The best one of each comes first. */
export const FACE_KINDS: readonly ReferenceKind[] = ['FACE_FRONT', 'FACE_THREE_QUARTER', 'FACE_PROFILE'];
export const BODY_KINDS: readonly ReferenceKind[] = ['FULL_BODY', 'TURNAROUND', 'OUTFIT'];

/** Fits into the pictures of the composer (`PictureRef`). */
export interface ActorReference {
  assetId: string;
  thumbnailUrl: string | null;
  /** The name of the actor. */
  name: string;
  kind: ReferenceKind;
}

export interface ActorPrompt {
  /** The pictures to add after those already present, in the order of their numbers. */
  references: ActorReference[];
  /** One English paragraph for the start of the prompt. Empty when no picture goes along. */
  lines: string;
  /** Names of the actors whom at least one picture of the take shows. */
  shown: string[];
  /** Names of the actors with a picture for which there was no room. */
  leftOut: string[];
}

const plain = (name: string): string => name.replace(/\s+/g, ' ').trim();

/** Somebody who plays in a take. An `Actor` fits; from a stored take only the name and the pictures are known. */
export interface CastActor {
  id: string | null;
  name: string;
  mainReferences: readonly {
    kind: ReferenceKind;
    asset: { id: string; thumbnailUrl: string | null };
  }[];
}

type WithPictures = Pick<CastActor, 'mainReferences'>;

function firstOf(actor: WithPictures, kinds: readonly ReferenceKind[]) {
  for (const kind of kinds) {
    const found = actor.mainReferences.find((reference) => reference.kind === kind);
    if (found) return found;
  }
  return undefined;
}

export const faceOf = (actor: WithPictures) => firstOf(actor, FACE_KINDS);
export const bodyOf = (actor: WithPictures) => firstOf(actor, BODY_KINDS);

/**
 * `present`: the pictures that the form already has, in their order. The numbers go on after them, and a picture of an
 * actor that is among them keeps its number and is not sent twice.
 */
export function actorPrompt(
  actors: readonly Pick<CastActor, 'name' | 'mainReferences'>[],
  present: readonly { assetId: string }[] = [],
): ActorPrompt {
  const numbers = new Map(present.map(({ assetId }, index) => [assetId, index + 1]));
  let last = present.length;
  const references: ActorReference[] = [];
  const sentences: string[] = [];
  const shown: string[] = [];
  const leftOut: string[] = [];
  for (const actor of actors) {
    const name = plain(actor.name);
    const pictures = [
      { picture: faceOf(actor), isFace: true },
      { picture: bodyOf(actor), isFace: false },
    ];
    for (const { picture, isFace } of pictures) {
      if (!picture) continue;
      const { id: assetId, thumbnailUrl } = picture.asset;
      if (!numbers.has(assetId)) {
        if (last >= HAPPYWAN.maxReferenceImages) {
          if (!leftOut.includes(name)) leftOut.push(name);
          continue;
        }
        numbers.set(assetId, ++last);
        references.push({ assetId, thumbnailUrl, name, kind: picture.kind });
      }
      sentences.push(castLine(numbers.get(assetId)!, name, isFace));
      if (!shown.includes(name)) shown.push(name);
    }
  }
  return {
    references,
    lines: sentences.length > 0 ? [...sentences, SAME_PEOPLE].join(' ') : '',
    shown,
    leftOut,
  };
}

/** The words of the person without the lines about the actors. */
export const withoutActorLines = withoutCastLines;

/**
 * A stored take taken apart again: the people, the words of the person and the pictures that the person added. A picture of
 * an actor that the person had added as well stays with the person, so the numbers come out the same.
 */
export function splitActorLines<
  P extends { assetId: string; thumbnailUrl: string | null; kind: ReferenceKind },
>(prompt: string, pictures: readonly P[]): { prompt: string; actors: CastActor[]; pictures: P[] } {
  const lines = readCastLines(prompt);
  // Lines that name a picture which is not there were written by hand.
  if (!lines || lines.sentences.some(({ number }) => !pictures[number - 1]))
    return { prompt, actors: [], pictures: [...pictures] };
  const people = new Map<string, CastActor['mainReferences'][number][]>();
  const ofActors = new Set<P>();
  for (const { number, name, isFace } of lines.sentences) {
    const picture = pictures[number - 1]!;
    const kinds = isFace ? FACE_KINDS : BODY_KINDS;
    const isOfActor = kinds.includes(picture.kind);
    if (isOfActor) ofActors.add(picture);
    const reference = {
      kind: isOfActor ? picture.kind : kinds[0]!,
      asset: { id: picture.assetId, thumbnailUrl: picture.thumbnailUrl },
    };
    people.set(name, [...(people.get(name) ?? []), reference]);
  }
  return {
    prompt: lines.text,
    actors: [...people].map(([name, mainReferences]) => ({ id: null, name, mainReferences })),
    pictures: pictures.filter((picture) => !ofActors.has(picture)),
  };
}

/**
 * The chosen people as the series has them today, with their new photos and names. Somebody who was deleted is left out.
 * `all` is null while the list is not known: then they stay as the take has them.
 */
export function currentCast(chosen: readonly CastActor[], all: readonly Actor[] | null): CastActor[] {
  if (!all) return [...chosen];
  const found = chosen.flatMap(
    (one) =>
      all.find(({ id }) => id === one.id) ??
      // Two people of one series never have the same name.
      all.find(({ name }) => plain(name) === plain(one.name)) ??
      all.find(({ mainReferences }) =>
        mainReferences.some(({ asset }) => one.mainReferences.some((own) => own.asset.id === asset.id)),
      ) ??
      [],
  );
  return [...new Set(found)];
}
