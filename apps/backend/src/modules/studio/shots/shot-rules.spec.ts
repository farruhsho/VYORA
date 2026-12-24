import { PRESETS, applyPreset, findPreset } from '@platform/contracts/dist/video-studio';
import { filmInput } from '../../../../test/harness/one-prompt';
import { AppError } from '../../../common/errors/app-error';
import {
  DEFAULT_SHOT_SETTINGS,
  cameraMovementOf,
  gateNotPassed,
  requirePrompt,
  sceneTakesOf,
  settingsAfterPrompt,
  settingsOf,
  shotItem,
  shotsToShoot,
  statusAfterJob,
  statusAfterPrompt,
  taskTypeOf,
  type StatusFacts,
} from './shot-rules';

const target = { projectId: 'p', episodeId: 'e', sceneId: 's' };
const shot = {
  id: 'shot-1',
  prompt: 'She looks up at the light.',
  negativePrompt: 'blurry',
  settings: { ...DEFAULT_SHOT_SETTINGS, junk: true },
  selectedModelId: 'video-model',
  frames: [
    { assetId: 'key', kind: 'FIRST_FRAME' },
    { assetId: 'end', kind: 'LAST_FRAME' },
  ],
};

describe('shot rules', () => {
  it('starts a shot with the measured recipe', () => {
    expect(DEFAULT_SHOT_SETTINGS).toEqual({
      aspectRatio: '9:16',
      resolution: '704x1280',
      durationSec: 3.04,
      fps: 24,
    });
    expect(settingsOf({ resolution: '480x832', unknown: 1, fps: 1000 })).toEqual({ resolution: '480x832' });
    expect(settingsOf(null)).toEqual({});
  });

  it('drops a stored prompt that no longer fits, and nothing else', () => {
    const { settings } = filmInput();
    const { onePrompt, ...others } = settings;
    expect(settingsOf(settings)).toEqual(settings);
    for (const broken of [
      { ...onePrompt, text: '' },
      { ...onePrompt, how: 'scenes' },
      { ...onePrompt, extra: true },
      { ...onePrompt, plan: { ...onePrompt.plan, v: 2 } },
      { ...onePrompt, plan: { ...onePrompt.plan, shots: [] } },
      'a text',
      null,
    ]) {
      expect(settingsOf({ ...others, onePrompt: broken })).toEqual(others);
    }
  });

  it('keeps the whole text of a clip only as long as its prompt is the stored one', () => {
    const { prompt, settings } = filmInput();
    const { onePrompt: _text, ...others } = settings;
    const stored = { prompt, settings };
    expect(settingsAfterPrompt(stored, { prompt })).toEqual(settings);
    expect(settingsAfterPrompt(stored, { prompt: 'Another shot.' })).toEqual(others);
    expect(settingsAfterPrompt(stored, { prompt, settings: { fps: 24 } })).toEqual({ fps: 24 });
    expect(settingsAfterPrompt({ prompt: null, settings: null }, { prompt, settings })).toEqual(settings);
  });

  it('makes a key image only when the settings ask for the key size', () => {
    expect(taskTypeOf(DEFAULT_SHOT_SETTINGS)).toBe('VIDEO_GENERATION');
    expect(taskTypeOf({})).toBe('VIDEO_GENERATION');
    expect(taskTypeOf({ resolution: '1088x1920' })).toBe('IMAGE_GENERATION');
  });

  it('builds the gateway item of a shot: frames, settings, takes, DRAFT and the shot model', () => {
    const item = shotItem(target, shot, { takes: 2, instruction: 'Slower.' });
    expect(item).toEqual({
      taskType: 'VIDEO_GENERATION',
      target: { ...target, shotId: 'shot-1' },
      input: {
        prompt: 'She looks up at the light. Slower.',
        negativePrompt: 'blurry',
        instruction: 'Slower.',
        references: [
          { assetId: 'key', kind: 'FIRST_FRAME' },
          { assetId: 'end', kind: 'LAST_FRAME' },
        ],
        settings: { ...DEFAULT_SHOT_SETTINGS, count: 2 },
      },
      modelId: 'video-model',
      qualityStage: 'DRAFT',
    });
    expect(shotItem(target, shot, { takes: 1, modelId: 'asked' }).modelId).toBe('asked');
    // A key image does not take the video model of the shot.
    const key = shotItem(target, { ...shot, settings: { resolution: '1088x1920' } }, { takes: 3 });
    expect(key.taskType).toBe('IMAGE_GENERATION');
    expect(key.modelId).toBeUndefined();
  });

  it('adds the other pictures of the shot to a video item only', () => {
    const withFaces = { ...shot, frames: [], pictures: [{ assetId: 'face', kind: 'FACE_FRONT' as const }] };
    expect(shotItem(target, withFaces, { takes: 1 }).input.references).toEqual([
      { assetId: 'face', kind: 'FACE_FRONT' },
    ]);
    const key = shotItem(target, { ...withFaces, settings: { resolution: '1088x1920' } }, { takes: 1 });
    expect(key.input.references).toBeUndefined();
  });

  it('refuses a shot without a prompt', () => {
    const error = (() => {
      try {
        shotItem(target, { ...shot, prompt: null }, { takes: 1 });
      } catch (caught) {
        return caught;
      }
      return null;
    })();
    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({ code: 'INVALID_STATE', details: { currentState: 'NO_PROMPT' } });
  });

  it('takes the camera movement from the camera preset of the prompt', () => {
    const pushIn = findPreset('camera.pushIn')!;
    const prompt = applyPreset('Rain on her face.', pushIn);
    expect(cameraMovementOf(prompt)).toBe('Медленный наезд');
    expect(cameraMovementOf('Rain on her face.')).toBeUndefined();
    // Edited preset text: the stored value stays.
    expect(cameraMovementOf('⟦cam⟧The camera does a barrel roll.⟦/cam⟧')).toBeUndefined();
    for (const preset of PRESETS.filter(({ group }) => group === 'camera'))
      expect(cameraMovementOf(applyPreset('x', preset))).toBe(preset.cameraMovementRu ?? preset.labelRu);
  });

  it('shoots a scene with the shot count or two takes', () => {
    expect(sceneTakesOf({})).toBe(2);
    expect(sceneTakesOf({ count: 3 })).toBe(3);
  });

  it('moves only a GENERATING shot when one of its jobs ends', () => {
    const base: StatusFacts = {
      current: 'GENERATING',
      hasPrompt: true,
      selectedResultId: null,
      unfinishedJobs: 0,
      videoTakes: 1,
      finished: 'SUCCEEDED',
    };
    expect(statusAfterJob(base)).toBe('GENERATED');
    expect(statusAfterJob({ ...base, unfinishedJobs: 1 })).toBe('GENERATING');
    expect(statusAfterJob({ ...base, selectedResultId: 'r' })).toBe('SELECTED');
    expect(statusAfterJob({ ...base, videoTakes: 0, finished: 'FAILED_NEEDS_REVIEW' })).toBe('FAILED');
    expect(statusAfterJob({ ...base, videoTakes: 0, finished: 'REJECTED_SAFETY' })).toBe('FAILED');
    expect(statusAfterJob({ ...base, videoTakes: 0, finished: 'CANCELLED' })).toBe('READY');
    expect(statusAfterJob({ ...base, videoTakes: 0, finished: 'SUCCEEDED', hasPrompt: false })).toBe('DRAFT');
    // A key image made through ai.createJobs on a draft shot does not move it.
    expect(statusAfterJob({ ...base, current: 'DRAFT' })).toBe('DRAFT');
    expect(statusAfterJob({ ...base, current: 'SELECTED' })).toBe('SELECTED');
  });

  it('makes a drafted shot READY when its prompt is saved', () => {
    expect(statusAfterPrompt('DRAFT')).toBe('READY');
    expect(statusAfterPrompt('FAILED')).toBe('READY');
    expect(statusAfterPrompt('GENERATED')).toBe('GENERATED');
    expect(statusAfterPrompt('GENERATING')).toBe('GENERATING');
  });

  it('names the gate and the character', () => {
    expect(gateNotPassed('G1_SCRIPT')).toMatchObject({
      code: 'GATE_NOT_PASSED',
      details: { gate: 'G1_SCRIPT' },
    });
    expect(gateNotPassed('G2_CHARACTER', { id: 'c', name: 'Айла' })).toMatchObject({
      details: { gate: 'G2_CHARACTER', character: 'Айла', characterId: 'c' },
    });
  });

  it('names the shot that has no prompt', () => {
    expect(() => requirePrompt({ id: 'a', shotNumber: 2, prompt: 'x' })).not.toThrow();
    for (const prompt of [null, '', '   '])
      expect(() => requirePrompt({ id: 'a', shotNumber: 2, prompt })).toThrow(
        expect.objectContaining({
          code: 'INVALID_STATE',
          details: { currentState: 'NO_PROMPT', shotId: 'a', shotNumber: 2 },
        }),
      );
  });

  it('shoots STALE, drafted and failed shots with a prompt; leaves made, running and prompt-less ones', () => {
    const row = (id: string, status: StatusFacts['current'], prompt: string | null = 'p') => ({
      id,
      shotNumber: Number(id.slice(1)),
      status,
      prompt,
    });
    const shots = [
      row('s1', 'GENERATED'),
      row('s2', 'SELECTED'),
      row('s3', 'STALE'),
      row('s4', 'READY'),
      row('s5', 'FAILED'),
      row('s6', 'DRAFT', null),
      row('s7', 'READY'),
      row('s8', 'DRAFT', '  '),
    ];
    const { chosen, skippedNoPrompt } = shotsToShoot(shots, new Set(['s7']));
    expect(chosen.map(({ id }) => id)).toEqual(['s3', 's4', 's5']);
    expect(skippedNoPrompt?.id).toBe('s6');
    expect(shotsToShoot([row('s1', 'SELECTED')], new Set())).toEqual({ chosen: [], skippedNoPrompt: null });
  });
});
