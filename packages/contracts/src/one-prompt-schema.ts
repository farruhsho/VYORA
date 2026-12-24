/**
 * The stored shape of a divided prompt (`ClipPlan` of one-prompt.ts). It travels in the settings of a shot and of a job, so
 * it is checked at the door: strict objects and firm limits. Whether a plan still fits its text is the question of
 * `checkPlan`; here only the shape counts. Design: docs/design/ONE_PROMPT.md, section 2.
 */
import { z } from 'zod';
import { text } from './common';
import type { CameraPlace, ClipPlan } from './one-prompt';
import { ONE_PROMPT } from './one-prompt-limits';

const { filmSec, maxActionChars, maxLineChars, maxShots, maxTextChars, shotSec } = ONE_PROMPT;

/** One sentence of the setup, or a word he wrote. Never longer than the whole text. */
const words = (max: number = maxTextChars) => z.string().max(max);
/** A text of nothing but commas has this many pieces, and an autosave must not fail on it. */
const maxItems = maxTextChars / 2;
const list = (items: number) => z.array(words()).max(items);

export const CameraPlaceSchema = z.enum([
  'car.outside',
  'car.front_passenger',
  'car.driver',
  'car.seat',
  'ride.outside',
  'ride.inside',
  'building.outside',
  'house.outside',
  'room.wide',
  'room.eye',
  'room.two',
  'room.face',
  'room.table',
  'open.wide',
  'open.eye',
  'open.follow',
  'open.face',
  'open.detail',
]) satisfies z.ZodType<CameraPlace>;

export const ClipNoteSchema = z.enum([
  'too-long',
  'who-speaks',
  'unsure',
  'past',
  'real-name',
  'brand',
  'screen-text',
  'glass',
  'age',
]);

export const ClipLineSchema = z.strictObject({
  /** null: nobody knows yet who says it. */
  speaker: text(1, 120).nullable(),
  offScreen: z.boolean(),
  words: text(1, maxLineChars),
  manner: text(1, 60).nullable(),
});

export const ClipShotSchema = z
  .strictObject({
    id: z.string().regex(/^(?:s\d{1,3}|studio)$/),
    src: words(),
    seconds: z.int().min(shotSec.min).max(shotSec.max),
    size: z.enum(['wide', 'medium', 'close', 'detail']),
    at: CameraPlaceSchema,
    move: z.enum(['push', 'pull', 'pan', 'tilt', 'follow', 'orbit', 'still']).nullable(),
    cameraWords: words().nullable(),
    action: words(maxActionChars),
    person: text(1, 120).nullable(),
    line: ClipLineSchema.nullable(),
    sounds: z.array(words(200)).max(6),
    join: z.enum(['start', 'cut', 'sound', 'movement', 'look']),
    edited: z.boolean(),
    retold: z.boolean().optional(),
  })
  .refine(({ action, line }) => action !== '' || line !== null, {
    path: ['action'],
    message: 'A shot shows or says something.',
  });

export const ClipPlanSchema = z
  .strictObject({
    v: z.literal(ONE_PROMPT.version),
    madeBy: z.enum(['rules', 'model']),
    language: z.enum(['en', 'ru']),
    sure: z.boolean(),
    notes: z.array(ClipNoteSchema).max(ClipNoteSchema.options.length),
    shots: z.array(ClipShotSchema).min(1).max(maxShots),
    wholeSeconds: z.int().min(filmSec.min).max(filmSec.max),
    ownLength: z.boolean().optional(),
    shared: z.strictObject({
      style: list(maxItems),
      place: list(maxItems),
      light: list(maxItems),
      people: z.array(z.strictObject({ name: text(1, 120), look: words() })).max(60),
      placeKnown: z.boolean(),
      crowd: z.boolean(),
      music: z.boolean(),
    }),
    container: z.enum(['car', 'train', 'bus', 'plane', 'ship', 'house', 'building']).nullable(),
    offerOutside: z.boolean(),
    keep: list(maxItems),
    never: list(maxItems),
    // a replacement can be longer than the word it stands for
    story: words(2 * maxTextChars),
    changed: z.array(z.strictObject({ from: words(), to: words(), why: ClipNoteSchema })).max(maxItems),
    lost: list(maxItems),
    removed: list(maxShots * 4),
    cast: z.array(z.strictObject({ actor: text(1, 120), name: text(1, 120).nullable() })).max(60),
  })
  .refine(({ shots }) => new Set(shots.map(({ id }) => id)).size === shots.length, {
    path: ['shots'],
    message: 'Every shot has an id of its own.',
  }) satisfies z.ZodType<ClipPlan>;
