// @vitest-environment node
import { HAPPYWAN } from '@platform/contracts/dist/video-studio';
import { describe, expect, it } from 'vitest';
import { actorPrompt, currentCast, splitActorLines, withoutActorLines } from './prompt';
import { actor, reference, uuid } from './testing';

const lena = actor();
const aren = actor({
  name: ' Арен   Саидов ',
  mainReferences: [reference(3, 'FACE_FRONT'), reference(4, 'FULL_BODY')],
});
const SAME =
  'Same people as in the images: identical faces, hairstyles and costumes from the first moment to the last.';

describe('the actors in a prompt', () => {
  it('numbers the face and the body of each actor and closes with the promise of the same people', () => {
    const { references, lines, leftOut } = actorPrompt([lena, aren]);
    expect(references).toEqual([
      {
        assetId: uuid(8001),
        thumbnailUrl: 'https://media.example.test/1.webp',
        name: 'Лена',
        kind: 'FACE_FRONT',
      },
      {
        assetId: uuid(8002),
        thumbnailUrl: 'https://media.example.test/2.webp',
        name: 'Лена',
        kind: 'FULL_BODY',
      },
      {
        assetId: uuid(8003),
        thumbnailUrl: 'https://media.example.test/3.webp',
        name: 'Арен Саидов',
        kind: 'FACE_FRONT',
      },
      {
        assetId: uuid(8004),
        thumbnailUrl: 'https://media.example.test/4.webp',
        name: 'Арен Саидов',
        kind: 'FULL_BODY',
      },
    ]);
    expect(lines).toBe(
      'Image 1 is Лена, face. Image 2 is Лена, full body and costume. ' +
        `Image 3 is Арен Саидов, face. Image 4 is Арен Саидов, full body and costume. ${SAME}`,
    );
    expect(leftOut).toEqual([]);
  });

  it('goes on after the pictures that the form already has, and does not send one of them twice', () => {
    const place = { assetId: uuid(1) };
    expect(actorPrompt([lena], [place]).lines).toBe(
      `Image 2 is Лена, face. Image 3 is Лена, full body and costume. ${SAME}`,
    );
    const again = actorPrompt([lena], [place, { assetId: uuid(8002) }]);
    expect(again.references.map(({ assetId }) => assetId)).toEqual([uuid(8001)]);
    expect(again.lines).toBe(`Image 3 is Лена, face. Image 2 is Лена, full body and costume. ${SAME}`);
  });

  it('takes the best picture of the face and of the body, and nothing else', () => {
    const { lines, references } = actorPrompt([
      actor({
        mainReferences: [
          reference(1, 'FACE_PROFILE'),
          reference(2, 'FACE_THREE_QUARTER'),
          reference(3, 'EXPRESSION'),
          reference(4, 'OUTFIT'),
        ],
      }),
    ]);
    expect(references.map(({ kind }) => kind)).toEqual(['FACE_THREE_QUARTER', 'OUTFIT']);
    expect(lines).toBe(`Image 1 is Лена, face. Image 2 is Лена, full body and costume. ${SAME}`);
  });

  it('says nothing without a picture', () => {
    const none = { references: [], lines: '', shown: [], leftOut: [] };
    expect(actorPrompt([])).toEqual(none);
    expect(actorPrompt([actor({ mainReferences: [] })])).toEqual(none);
  });

  it('stops at the most pictures the model takes and names who did not fit', () => {
    const present = Array.from({ length: HAPPYWAN.maxReferenceImages - 1 }, (_, n) => ({ assetId: uuid(n) }));
    const { references, lines, shown, leftOut } = actorPrompt([lena, aren], present);
    expect(references).toHaveLength(1);
    expect(lines).toBe(`Image ${HAPPYWAN.maxReferenceImages} is Лена, face. ${SAME}`);
    // Whoever has no picture in the take is not promised to anybody.
    expect(shown).toEqual(['Лена']);
    expect(leftOut).toEqual(['Лена', 'Арен Саидов']);
  });
});

describe('a stored take with actors', () => {
  const place = { assetId: uuid(1), thumbnailUrl: null, name: 'place.png', kind: 'STYLE' as const };

  it('gives back the words, the people and the own pictures, and says the same again', () => {
    const { references, lines } = actorPrompt([lena, aren], [place]);
    const stored = splitActorLines(`${lines}\n\nShe turns to him.`, [place, ...references]);
    expect(stored.prompt).toBe('She turns to him.');
    expect(stored.pictures).toEqual([place]);
    expect(stored.actors.map(({ name }) => name)).toEqual(['Лена', 'Арен Саидов']);
    expect(actorPrompt(stored.actors, stored.pictures).lines).toBe(lines);
    expect(actorPrompt(stored.actors, stored.pictures).references.map(({ assetId }) => assetId)).toEqual(
      references.map(({ assetId }) => assetId),
    );
    expect(withoutActorLines(`${lines}\n\nShe turns to him.`)).toBe('She turns to him.');
    expect(withoutActorLines(lines)).toBe('');
  });

  it('keeps an own picture that shows an actor as well', () => {
    const own = { ...place, assetId: uuid(8002) };
    const { references, lines } = actorPrompt([lena], [own]);
    const stored = splitActorLines(lines, [own, ...references]);
    expect(stored.pictures).toEqual([own]);
    expect(actorPrompt(stored.actors, stored.pictures).lines).toBe(lines);
  });

  it('leaves the words of a person alone', () => {
    const { references, lines } = actorPrompt([lena]);
    for (const [prompt, pictures] of [
      ['Image 1 is a wet street. She turns.', references],
      ['Image 1 is Лена, face. She turns.', references],
      // One of the two pictures was taken out by hand.
      [lines, references.slice(0, 1)],
    ] as const) {
      expect(splitActorLines(prompt, pictures)).toEqual({ prompt, actors: [], pictures: [...pictures] });
    }
    expect(withoutActorLines('Image 1 is a wet street. She turns.')).toBe(
      'Image 1 is a wet street. She turns.',
    );
  });

  it('takes the people as the series has them now', () => {
    const { references, lines } = actorPrompt([lena, aren]);
    const { actors } = splitActorLines(lines, references);
    const renamed = { ...lena, name: 'Елена' };
    // Lena by her photo, although she has a new name; nobody plays Aren any more.
    expect(currentCast(actors, [renamed])).toEqual([renamed]);
    expect(currentCast(actors, [aren, lena])).toEqual([lena, aren]);
    // The list is not there yet.
    expect(currentCast(actors, null)).toEqual(actors);
  });
});
