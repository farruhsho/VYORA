import { StartShootRequestSchema } from '@platform/contracts';
import { SAME_PEOPLE, castLine } from '@platform/contracts/dist/cast-lines';
import { AppError } from '../../../common/errors/app-error';
import { lastPicture } from './last-frame';
import {
  CONTINUES,
  ShootStopped,
  isShoot,
  newPlan,
  promptOf,
  sceneItem,
  secondsOf,
  stateOf,
  stopOf,
  subjectOf,
  type ShootPlan,
} from './shoot-plan';

const ID = '01900000-0000-7000-8000-00000000000';
const LINES = `${castLine(1, 'Инга', true)} ${castLine(2, 'Инга', false)} ${SAME_PEOPLE}`;
const PICTURES = [{ assetId: `${ID}1`, kind: 'FACE_FRONT' as const }];
const take = { modelId: `${ID}9`, resolution: '480p' as const, sound: true };
const target = { projectId: `${ID}2`, episodeId: `${ID}3`, sceneId: `${ID}4` };
const shot = { id: `${ID}5`, prompt: `${LINES}\n\nInga opens the door.`, durationMs: 5000 };

describe('the prompt of a scene in the run', () => {
  it('goes on from the frame without the lines about pictures that do not go along', () => {
    expect(promptOf(shot.prompt, { continues: true, isElsewhere: false, castLines: LINES })).toBe(
      `${CONTINUES}\n\nInga opens the door.`,
    );
  });

  it('begins anew with the lines of the pictures that go along, once', () => {
    const lines = `${castLine(1, 'Марат', true)} ${SAME_PEOPLE}`;
    expect(promptOf(shot.prompt, { continues: false, isElsewhere: true, castLines: lines })).toBe(
      `${lines}\n\nInga opens the door.`,
    );
    expect(promptOf('A door.', { continues: false, isElsewhere: false, castLines: null })).toBe('A door.');
  });
});

describe('the take of a scene', () => {
  it('has the frame or the pictures, never both, and always its size, length and sound', () => {
    const frame = `${ID}8`;
    const goesOn = sceneItem(
      target,
      shot,
      { continues: true, isElsewhere: false, pictures: PICTURES, castLines: null },
      take,
      frame,
    );
    expect(goesOn).toMatchObject({
      taskType: 'VIDEO_GENERATION',
      modelId: take.modelId,
      target: { ...target, shotId: shot.id },
      input: {
        references: [{ assetId: frame, kind: 'FIRST_FRAME' }],
        settings: { aspectRatio: '9:16', resolution: '480p', durationSec: 5, nativeAudio: true },
      },
    });
    const anew = sceneItem(
      target,
      shot,
      { continues: false, isElsewhere: false, pictures: PICTURES, castLines: LINES },
      take,
      null,
    );
    expect(anew.input.references).toEqual(PICTURES);
  });

  it('is ordered in whole seconds the model takes', () => {
    expect([400, 4600, 5000, 90_000].map(secondsOf)).toEqual([2, 5, 5, 45]);
  });
});

describe('the plan of a run', () => {
  const plan = newPlan(
    take,
    [
      { shotId: `${ID}5`, continues: false, isElsewhere: false, pictures: PICTURES, castLines: LINES },
      { shotId: `${ID}6`, continues: true, isElsewhere: true, pictures: [] },
    ],
    [125_000n, 150_000n],
  );

  it('keeps the agreed price of every scene and survives the database', () => {
    expect(plan.scenes.map(({ agreedMicrosUsd }) => agreedMicrosUsd)).toEqual([125_000, 150_000]);
    expect(JSON.parse(JSON.stringify(plan))).toEqual(plan);
  });

  it('says in which state it is', () => {
    const of = (state: Parameters<typeof stateOf>[0]['state'], change: Partial<ShootPlan> = {}) =>
      stateOf({ state, checkpoint: { ...plan, ...change } as never });
    expect(of('RUNNING')).toBe('RUNNING');
    expect(of('RUNNING', { isStopAsked: true })).toBe('STOPPING');
    expect([of('SUCCEEDED'), of('FAILED'), of('SKIPPED')]).toEqual(['FINISHED', 'FAILED', 'STOPPED']);
  });

  it('is told apart from other steps of production', () => {
    expect(isShoot({ stage: 'VIDEO_GENERATION', subjectKey: subjectOf(ID) })).toBe(true);
    expect(isShoot({ stage: 'VIDEO_GENERATION', subjectKey: `scene:${ID}` })).toBe(false);
    expect(isShoot({ stage: 'VIDEO_ASSEMBLY', subjectKey: subjectOf(ID) })).toBe(false);
  });
});

describe('an error in a step', () => {
  it('ends the run when the answer is a refusal', () => {
    expect(stopOf(new AppError('GATE_NOT_PASSED', { gate: 'G1_SCRIPT' }))?.fault).toBe('SCRIPT_CHANGED');
    expect(stopOf(new ShootStopped('NO_FRAME'))?.fault).toBe('NO_FRAME');
    // Generation was switched off: switched on again, the run must not go on by itself.
    expect(stopOf(new AppError('FEATURE_DISABLED', { feature: 'ai_generation' }))?.fault).toBe(
      'MODEL_UNAVAILABLE',
    );
  });
  it('is tried again when nobody refused anything', () => {
    expect(stopOf(new Error('The line broke'))).toBeNull();
  });
});

describe('the frame that the next scene goes on from', () => {
  const frames = (...contrasts: number[]) => contrasts.map((contrast) => ({ contrast }));
  it('is the last one that shows something', () => {
    expect(lastPicture(frames(0.2, 0.2, 0.02))).toBe(2);
    expect(lastPicture(frames(0.2, 0.2, 0, 0))).toBe(1);
  });
  it('is the very last one when all are empty, and none without frames', () => {
    expect(lastPicture(frames(0, 0))).toBe(1);
    expect(lastPicture([])).toBeNull();
  });
});

describe('the request', () => {
  it('refuses pictures for a scene that goes on from the one before', () => {
    const scenes = [{ shotId: `${ID}5`, continues: true, pictures: PICTURES }];
    expect(StartShootRequestSchema.safeParse({ ...take, scenes }).success).toBe(false);
  });
});
