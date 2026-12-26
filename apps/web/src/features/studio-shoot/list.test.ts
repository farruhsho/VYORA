import type { ShootScene } from '@platform/contracts';
import { SAME_PEOPLE, castLine } from '@platform/contracts/dist/cast-lines';
import { describe, expect, it } from 'vitest';
import type { Actor } from '@/features/studio-actors/api';
import { falPricing } from '@/features/video-studio/testing';
import { NO_CHOICES, hasNewPlaces, priceOf, requestOf, rowsOf, withWords, type Choices } from './list';

const actor = (name: string, hasPhoto = true): Actor =>
  ({
    id: name,
    name,
    mainReferences: hasPhoto
      ? [{ kind: 'FACE_FRONT', asset: { id: `face-${name}`, thumbnailUrl: null } }]
      : [],
  }) as unknown as Actor;
const scene = (n: number, place: string, change: Partial<ShootScene> = {}): ShootScene => ({
  shotId: `shot-${n}`,
  sceneId: place,
  sceneNumber: 1,
  shotNumber: n,
  heading: place,
  description: null,
  startsAtMs: (n - 1) * 5000,
  durationMs: 5000,
  prompt: `Действие: Инга открывает дверь ${n}.`,
  state: 'READY',
  take: null,
  firstFrame: null,
  shootingSince: null,
  error: null,
  ...change,
});
const TAKE = { resultId: 'r', asset: { id: 'a', thumbnailUrl: null } } as unknown as ShootScene['take'];
const taken = (n: number, place: string) => scene(n, place, { state: 'DONE', take: TAKE });
const ingas = [actor('Инга')];
const choose = (change: Partial<Choices>): Choices => ({ ...NO_CHOICES, ...change });
const begins = (rows: ReturnType<typeof rowsOf>) => rows.map(({ continues }) => continues);

describe('what is shot', () => {
  it('is everything without a video that has a prompt', () => {
    const rows = rowsOf(
      [taken(1, 'k'), scene(2, 'k'), scene(3, 'k', { state: 'NO_PROMPT', prompt: null }), scene(4, 'k')],
      ingas,
    );
    expect(rows.map(({ isPicked }) => isPicked)).toEqual([false, true, false, true]);
    expect(rows.map(({ mayPick }) => mayPick)).toEqual([true, true, false, true]);
  });

  it('follows the ticks, and never touches what is being shot', () => {
    const rows = rowsOf(
      [taken(1, 'k'), scene(2, 'k'), scene(3, 'k', { state: 'SHOOTING' })],
      ingas,
      choose({ picked: { 'shot-1': true, 'shot-2': false, 'shot-3': true } }),
    );
    expect(rows.map(({ isPicked }) => isPicked)).toEqual([true, false, false]);
  });
});

describe('how a scene begins', () => {
  it('goes on from the last frame in one place, and anew with photos in another', () => {
    const rows = rowsOf([scene(1, 'k'), scene(2, 'k'), scene(3, 'street'), scene(4, 'street')], ingas);
    expect(begins(rows)).toEqual([false, true, false, true]);
    expect(rows[2]!.cast.map(({ name }) => name)).toEqual(['Инга']);
    expect(hasNewPlaces(rows)).toBe(true);
  });

  it('goes on over a new place too when the person wants it, or when nobody has a photo', () => {
    const scenes = [scene(1, 'k'), scene(2, 'street')];
    expect(begins(rowsOf(scenes, ingas, choose({ carriesOver: true })))).toEqual([false, true]);
    expect(begins(rowsOf(scenes, [actor('Инга', false)]))).toEqual([false, true]);
    expect(begins(rowsOf(scenes, ingas, choose({ continues: { 'shot-2': true } })))).toEqual([false, true]);
  });

  it('begins anew in another place also when the text shows none of the actors', () => {
    const hand = scene(2, 'street', { prompt: 'Close detail of a hand on a table, no face in the frame.' });
    const [, detail] = rowsOf([scene(1, 'k'), hand], ingas);
    expect(detail).toMatchObject({ continues: false, mayContinue: true, cast: [] });
  });

  it('needs a video before it: one that is there, or one of the same run', () => {
    const skipped = choose({ picked: { 'shot-1': false } });
    expect(rowsOf([scene(1, 'k'), scene(2, 'k')], ingas, skipped)[1]).toMatchObject({
      mayContinue: false,
      continues: false,
    });
    expect(rowsOf([taken(1, 'k'), scene(2, 'k')], ingas)[1]!.continues).toBe(true);
  });

  it('takes the people whom the prompt names by their photos', () => {
    const prompt = `${castLine(1, 'Марат', true)} ${SAME_PEOPLE}\n\nA man waits.`;
    const [row] = rowsOf([scene(1, 'k', { prompt })], [...ingas, actor('Марат')]);
    expect(row!.cast.map(({ name }) => name)).toEqual(['Марат']);
    expect(row!.words).toBe('A man waits.');
  });
});

describe('the request', () => {
  it('sends photos and their lines only with a scene that begins anew', () => {
    const rows = rowsOf([scene(1, 'k'), scene(2, 'k')], ingas);
    expect(requestOf(rows, { modelId: 'm', resolution: '480p' })).toEqual({
      modelId: 'm',
      resolution: '480p',
      sound: true,
      scenes: [
        {
          shotId: 'shot-1',
          continues: false,
          pictures: [{ assetId: 'face-Инга', kind: 'FACE_FRONT' }],
          castLines: `${castLine(1, 'Инга', true)} ${SAME_PEOPLE}`,
        },
        { shotId: 'shot-2', continues: true, pictures: [] },
      ],
    });
  });

  it('costs what the price list says for the ticked scenes', () => {
    const rows = rowsOf([taken(1, 'k'), scene(2, 'k'), scene(3, 'k', { durationMs: 10_000 })], ingas);
    expect(priceOf(rows, falPricing, '480p')).toBe(15 * 25_000);
    expect(priceOf(rows, falPricing, '720p')).toBe(15 * 50_000);
    expect(priceOf(rows, null, '480p')).toBeNull();
  });
});

it('an edited prompt keeps the lines about its photos', () => {
  const lines = `${castLine(1, 'Инга', true)} ${SAME_PEOPLE}`;
  expect(withWords(`${lines}\n\nOld words.`, 'New words.')).toBe(`${lines}\n\nNew words.`);
  expect(withWords('Old words.', 'New words.')).toBe('New words.');
  expect(withWords(null, 'New words.')).toBe('New words.');
});
