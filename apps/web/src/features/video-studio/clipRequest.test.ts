import { PROMPT_SUFFIX, rejectTagToInstruction } from '@platform/contracts/dist/video-studio';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  filmedAs,
  loadClipTools,
  withCards,
  withPlayer,
  withoutChanges,
  type Clip,
  type ClipHow,
  type ClipTools,
} from './clipPlan';
import { clipRequest } from './clipRequest';
import { EMPTY_VALUES, valuesFromJobInput, type ComposerValues } from './logic';
import { BRIDGE, CAR, DOORS, HIS_PROMPT } from './testing';

let tools: ClipTools;
beforeAll(async () => {
  tools = await loadClipTools();
});

const values = (change: Partial<ComposerValues>): ComposerValues => ({
  ...EMPTY_VALUES,
  takes: 1,
  ...change,
});
const inSandbox = { cloud: true, isShot: false };
const onBoard = { cloud: true, isShot: true };
const ask = (change: Partial<ComposerValues>, where = inSandbox) => clipRequest(values(change), tools, where);
const how = (prompt: string, way: ClipHow): Partial<ComposerValues> => ({
  prompt,
  clip: filmedAs(ask({ prompt }).clip!, way),
});
const lena = {
  id: 'lena',
  name: 'Лена',
  mainReferences: [{ kind: 'FACE_FRONT' as const, asset: { id: 'face', thumbnailUrl: null } }],
};
const mark = { ...lena, id: 'mark', name: 'Марк' };
const LINES =
  'Image 1 is Марк, face. Same people as in the images: identical faces, hairstyles and costumes from the first moment to the last.';

describe('the words and the seconds of a clip', () => {
  it('are the three shots of his prompt, 11 seconds', () => {
    const { input, seconds, message } = ask({ prompt: HIS_PROMPT });
    expect(input.prompt).toMatch(/^A live-action film scene, 3 shots with hard cuts\./);
    expect(input.prompt).toContain('Shot 3 (0:06–0:11)');
    expect(input.settings).toMatchObject({ durationSec: 11, resolution: '480p', aspectRatio: '9:16' });
    expect(input.settings.onePrompt).toMatchObject({ text: HIS_PROMPT, how: 'shots' });
    expect(seconds).toBe(11);
    // Nobody of the text has a picture.
    expect(message).toBe('no-photo');
  });

  it('are his whole text when the rules are not sure, with the length of its card', () => {
    const { input, message } = ask({ prompt: DOORS });
    expect(input.prompt).toContain(DOORS);
    expect(input.settings.durationSec).toBe(10);
    // Nobody of the text has a picture; the card itself says that the model divides the text.
    expect(message).toBe('no-photo');
    expect(ask(how(DOORS, 'shots')).message).toBe('unsure-shots');
  });

  it('are one take with the length that he chose', () => {
    const { input, seconds, message } = ask({ ...how(BRIDGE, 'single'), seconds: 15 });
    expect(input.prompt).toBe(`${BRIDGE}\nOne continuous shot, no cuts.`);
    expect([seconds, input.settings.durationSec]).toEqual([15, 15]);
    expect(message).toBeNull();
  });

  it('turn the tail for another generator into short lines, and leave everything else alone', () => {
    const { input } = ask({ prompt: 'She turns.\n\nNegative prompt: watermark' });
    expect(input.prompt).not.toMatch(/negative prompt/i);
    expect(input.settings.onePrompt).toMatchObject({ how: 'single', plan: null });
    expect(ask({ prompt: 'Negative prompt: blur' }).input.prompt).toBe('Negative prompt: blur');
    const plain = ask({ prompt: ' She turns to the window and smiles for a long time. ' });
    expect(plain.input.prompt).toBe('She turns to the window and smiles for a long time.');
    expect(plain.input.settings).not.toHaveProperty('onePrompt');
  });

  it('are his words while the rules are not there, for a script that he films all the same and over 4,000 characters', () => {
    const script =
      'INT. KITCHEN - NIGHT\nVera stands at the window.\nINT. HALL - NIGHT\nVera opens the door.';
    const long = `${BRIDGE} `.repeat(60).trim();
    expect(long.length).toBeGreaterThan(4_000);
    for (const [change, rules] of [
      [{ prompt: HIS_PROMPT }, null],
      [how(script, 'single'), tools],
      [{ prompt: long }, tools],
    ] as const) {
      const { prompt } = change;
      const { input, isStopped } = clipRequest(values({ ...change, seconds: 5 }), rules, inSandbox);
      expect(input.prompt).toBe(prompt);
      expect(input.settings.durationSec).toBe(5);
      expect(input.settings).not.toHaveProperty('onePrompt');
      expect(isStopped).toBe(false);
    }
    // A script is not sold as five seconds before he says so, however long it is.
    expect(ask({ prompt: script })).toMatchObject({ message: 'script', isStopped: true });
    expect(ask({ prompt: `${script}\n${long}` })).toMatchObject({ message: 'script', isStopped: true });
    expect(ask({ prompt: script }, onBoard)).toMatchObject({ message: null, isStopped: false });
    // What he said about the script does not hold for the clip that he makes of it.
    const { clip } = ask(how(script, 'single'));
    expect(ask({ prompt: BRIDGE, clip }).clip).toMatchObject({ how: 'shots', isHowChosen: false });
    expect(ask({ prompt: long }).message).toBeNull();
  });

  it('stay as they were for the free model and for a picture', () => {
    const free = { cloud: false, isShot: false };
    const { input, clip, message } = clipRequest(values({ prompt: HIS_PROMPT, frames: 81 }), tools, free);
    expect(input.prompt).toBe(`${HIS_PROMPT} ${PROMPT_SUFFIX}`);
    expect(input.settings).toEqual({
      aspectRatio: '9:16',
      resolution: '704x1280',
      count: 1,
      durationSec: 3.38,
      fps: 24,
    });
    expect([clip, message]).toEqual([null, null]);
    const picture = clipRequest(
      values({ mode: 'IMAGE', prompt: BRIDGE, negativePrompt: ' blur ', filmWords: false }),
      tools,
      free,
    );
    expect(picture.input).toMatchObject({ prompt: BRIDGE, negativePrompt: 'blur' });
  });

  it('divide nothing on the board until he chooses it', () => {
    const { input } = ask({ prompt: BRIDGE, seconds: 6 }, onBoard);
    expect(input.prompt).toBe(`${BRIDGE}\nOne continuous shot, no cuts.`);
    expect(input.settings.durationSec).toBe(6);
    expect(ask({ ...how(BRIDGE, 'shots'), seconds: 6 }, onBoard).seconds).toBe(7);
  });

  it('come from the present text, also when the cards are older', () => {
    const { clip } = ask({ prompt: BRIDGE });
    const { input, seconds } = ask({ prompt: CAR, clip });
    expect(seconds).toBe(10);
    expect(input.settings.onePrompt).toMatchObject({ text: CAR });
    expect(input.prompt).toBe(ask({ prompt: CAR }).input.prompt);
  });
});

describe('the actors of a clip', () => {
  const cast = { source: 'pictures' as const, actors: [lena] };
  const him = { source: 'pictures' as const, actors: [mark] };

  it('stand in front of the shots under their own name and are not described again', () => {
    const { input, message } = ask({ prompt: HIS_PROMPT, ...him });
    expect(input.prompt.startsWith(`${LINES}\n\nA live-action film scene`)).toBe(true);
    expect(input.prompt).not.toContain('People:');
    expect(input.prompt).toContain('Марк’s expression changes');
    expect(input.references).toEqual([{ assetId: 'face', kind: 'FACE_FRONT' }]);
    expect(message).toBeNull();
    // The cards and the text that is kept stay his.
    expect(input.settings.onePrompt!.text).toBe(HIS_PROMPT);
    expect(input.settings.onePrompt!.plan!.shots.at(-1)!.action).toMatch(/^Alex’s/);
  });

  it('are named in his whole text, which keeps every word', () => {
    const { input, message } = ask({ prompt: DOORS, ...cast });
    expect(input.prompt).toContain(`${DOORS}\nIn this story Anna is Лена from the images.`);
    expect(message).toBeNull();
    expect(input.settings.onePrompt!.plan!.story).toBe(DOORS);
  });

  it('are never sold without a role: who plays whom is asked, and the answer stays', () => {
    const first = ask({ prompt: HIS_PROMPT, ...cast });
    expect(first).toMatchObject({ message: 'who-plays', isStopped: true });
    expect(first.cast!.asked).toEqual({ actor: 'Лена', people: ['Alex'] });
    const told = withPlayer(first.clip!, 'Лена', 'Alex', tools);
    const second = ask({ prompt: HIS_PROMPT, clip: told, ...cast });
    expect(second).toMatchObject({ message: null, isStopped: false });
    expect(second.input.prompt).toContain('Лена’s expression changes');
    // He goes on writing, takes his other changes back, or repeats the take later.
    expect(ask({ prompt: `${HIS_PROMPT} He smiles.`, clip: told, ...cast }).message).toBeNull();
    expect(ask({ prompt: HIS_PROMPT, clip: withoutChanges(told, tools), ...cast }).message).toBeNull();
    const again = valuesFromJobInput(second.input, 'VIDEO_GENERATION', 'm');
    expect(ask(again).input).toEqual(second.input);
    // Nobody: then the form says that this actor has nothing to play.
    const nobody = withPlayer(first.clip!, 'Лена', null, tools);
    expect(ask({ prompt: HIS_PROMPT, clip: nobody, ...cast })).toMatchObject({
      message: 'idle-actor',
      isStopped: false,
    });
  });

  it('come back with the text, the cards and the seconds', () => {
    const { clip } = ask({ prompt: CAR });
    const own = withCards(clip!, tools.changeShot(clip!.plan!, 's2', { seconds: 8 }), tools);
    const { input } = ask({ prompt: CAR, clip: own, ...cast });
    const again = valuesFromJobInput(
      JSON.parse(JSON.stringify(input)) as Record<string, unknown>,
      'VIDEO_GENERATION',
      'm',
    );
    expect(again).toMatchObject({ prompt: CAR, actors: [{ name: 'Лена' }], pictures: [] });
    expect(ask(again).input).toEqual(input);
  });

  it('are asked for when somebody has no picture, but not before his own photo', () => {
    const firstFrame = { assetId: 'photo', thumbnailUrl: null, name: null };
    const { input, message } = ask({ prompt: CAR, firstFrame });
    expect(message).toBe('first-frame');
    expect(input.references).toEqual([{ assetId: 'photo', kind: 'FIRST_FRAME' }]);
    expect(input.prompt).not.toContain('No people in this shot');
    expect(input.settings.durationSec).toBe(7);
    // A picture as a sample changes nothing.
    const pictures = [{ ...firstFrame, kind: 'STYLE' as const }];
    const sample = ask({ prompt: CAR, source: 'pictures', pictures, firstFrame });
    expect(sample.input.prompt).toBe(ask({ prompt: CAR }).input.prompt);
    expect(sample.message).toBe('no-photo');
  });
});

describe('what stops a clip', () => {
  it('is a child, in his text or on a card', () => {
    expect(ask({ prompt: 'A boy opens the door. He runs into the garden and laughs.' })).toMatchObject({
      message: 'child',
      isStopped: true,
    });
    const { clip } = ask({ prompt: BRIDGE });
    const plan = tools.changeShot(clip!.plan!, 's2', { action: 'A little girl runs to her' });
    expect(ask({ prompt: BRIDGE, clip: withCards(clip!, plan, tools) }).message).toBe('child');
    expect(ask({ prompt: 'A boy opens the door. He laughs.' }, onBoard).isStopped).toBe(true);
  });

  it('is more than 45 seconds, until he shortens it', () => {
    const { clip, isStopped } = ask({ prompt: BRIDGE });
    expect(isStopped).toBe(false);
    let plan = clip!.plan!;
    plan = { ...plan, shots: Array.from({ length: 6 }, (_, i) => ({ ...plan.shots[1]!, id: `s${i + 1}` })) };
    const longer = plan.shots.reduce((now, { id }) => tools.changeShot(now, id, { seconds: 10 }), plan);
    const of = (own: Clip['plan']) => ask({ prompt: BRIDGE, clip: withCards(clip!, own!, tools) });
    expect(of(longer)).toMatchObject({ message: 'too-long', isStopped: true, seconds: 60 });
    const shorter = longer.shots
      .slice(0, 2)
      .reduce((now, { id }) => tools.changeShot(now, id, { seconds: 2 }), longer);
    expect(of(shorter)).toMatchObject({ isStopped: false, seconds: 44 });
  });

  it('is no long text by itself: the model fits it into 45 seconds, and nobody has to remove a card', () => {
    const prompt = Array.from({ length: 25 }, (_, i) => `Anna opens door number ${i + 1}.`).join(' ');
    const { message, isStopped, seconds, input } = ask({ prompt });
    expect({ message, isStopped, seconds }).toEqual({ message: 'squeezed', isStopped: false, seconds: 45 });
    expect(input.prompt).toContain(prompt);
    // His own seconds and his own outside view leave it at 45.
    const outside = tools.showOutside({ ...ask({ prompt }).clip!.plan!, container: 'house' });
    const { clip } = ask({ prompt });
    expect(ask({ prompt, clip: { ...clip!, plan: outside } }).seconds).toBe(45);
  });

  it('is more than 22 shots, and the save of such a shot still works', () => {
    const prompt = Array.from({ length: 25 }, (_, i) => `Anna opens door number ${i + 1}.`).join(' ');
    const { message, isStopped, input } = ask(how(prompt, 'shots'));
    expect({ message, isStopped }).toEqual({ message: 'too-long', isStopped: true });
    expect(input.settings.onePrompt).toEqual({ text: prompt, how: 'shots', plan: null });
  });

  it('is not a line without a speaker: that is only asked', () => {
    expect(ask({ prompt: `${BRIDGE} "Goodbye."` })).toMatchObject({
      message: 'who-speaks',
      isStopped: false,
    });
  });
});

describe('a reshoot', () => {
  const once = (text: string, part: string) => text.split(part).length - 1;
  const [plain, withCuts] = [
    rejectTagToInstruction(['newPerson']),
    rejectTagToInstruction(['newPerson'], { hasCuts: true }),
  ];

  it('says once what was wrong, in words that fit the cuts', () => {
    const film = ask({ prompt: BRIDGE, rejects: ['newPerson'] });
    expect(film.input.prompt.endsWith(` ${withCuts}`)).toBe(true);
    expect(film.sent).toBe(film.input.prompt);
    expect(film.input).not.toHaveProperty('instruction');
    expect(ask({ ...how(BRIDGE, 'story'), rejects: ['newPerson'] }).instruction).toBe(withCuts);
    const single = ask({ ...how(BRIDGE, 'single'), rejects: ['newPerson'] });
    expect(single.input.prompt.endsWith(` ${plain}`)).toBe(true);
    const free = clipRequest(values({ prompt: BRIDGE, rejects: ['newPerson'] }), null, {
      cloud: false,
      isShot: false,
    });
    expect(free.input.prompt).toBe(`${BRIDGE} ${PROMPT_SUFFIX} ${plain}`);
  });

  it('leaves the stored text of a shot alone: the server adds the words there', () => {
    const { input, sent } = ask({ ...how(BRIDGE, 'shots'), rejects: ['newPerson'] }, onBoard);
    expect(input.instruction).toBe(withCuts);
    expect(input.prompt).not.toContain(withCuts);
    expect(sent).toBe(`${input.prompt} ${withCuts}`);
    // A picture for a shot is made from the request itself.
    const picture = values({ mode: 'IMAGE', prompt: 'She turns.', rejects: ['newPerson'] });
    const { input: own } = clipRequest(picture, null, { cloud: false, isShot: true });
    expect(own.prompt).toContain(plain);
    expect(own).not.toHaveProperty('instruction');
  });

  it('of a reshoot does not say the first words again, and a repeat says them once', () => {
    for (const change of [
      { prompt: BRIDGE },
      { prompt: 'She turns.' },
      { prompt: 'Negative prompt: blur' },
    ]) {
      const first = ask({ ...change, rejects: ['newPerson', 'darkening'] });
      const again = valuesFromJobInput(first.input, 'VIDEO_GENERATION', 'm');
      expect(again).toMatchObject({ ...change, rejects: ['newPerson', 'darkening'] });
      expect(ask(again).input).toEqual(first.input);
      const second = ask({ ...again, rejects: ['tears'] });
      expect(second.input.prompt).not.toContain(first.instruction);
      expect(once(second.input.prompt, second.instruction)).toBe(1);
    }
    const free = { cloud: false, isShot: false };
    const { input } = clipRequest(values({ prompt: BRIDGE, rejects: ['tears'] }), null, free);
    const again = valuesFromJobInput(input, 'VIDEO_GENERATION', 'm');
    expect(again).toMatchObject({ prompt: BRIDGE, filmWords: true, rejects: ['tears'] });
  });
});
