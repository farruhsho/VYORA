import { SAFE_TEARS_VIDEO_TEXT } from '@platform/contracts/dist/video-studio';
import type { AdapterImageInput, AdapterJobInput } from '../adapter.types';
import { graphKindFor, problems } from './problems';

const WAN = 'local-oss.wan@2.2-ti2v-5b-fp16+longlive-4step';
const KLEIN = 'local-oss.flux2@klein-4b-fp8';

const image = (id: string): AdapterImageInput => ({
  assetId: id,
  sha256: 'ab'.repeat(32),
  bytes: () => Promise.resolve(Buffer.from('x')),
});

const video = (over: Partial<AdapterJobInput> = {}): AdapterJobInput => ({
  taskType: 'VIDEO_GENERATION',
  modelKey: WAN,
  recipe: { steps: 4, cfg: 1, shift: 5 },
  prompt: 'She looks up at the light. Cinematic film scene, realistic physics, natural motion.',
  negativePrompt: null,
  startImage: image('key1'),
  refs: [],
  width: 704,
  height: 1280,
  frames: 73,
  seed: 1,
  ...over,
});

const key = (over: Partial<AdapterJobInput> = {}): AdapterJobInput =>
  video({
    taskType: 'IMAGE_GENERATION',
    modelKey: KLEIN,
    startImage: null,
    frames: null,
    width: 1088,
    height: 1920,
    ...over,
  });

const rules = (list: { ruleId: string }[]) => list.map((f) => f.ruleId);

describe('graphKindFor', () => {
  it('maps the registry keys of the local models to their graphs', () => {
    expect(graphKindFor(WAN)).toBe('wan5b');
    expect(graphKindFor(KLEIN)).toBe('klein');
    expect(graphKindFor('local-oss.wan@2.2-i2v-a14b-lightx2v-4step-w4a8')).toBeNull();
    expect(graphKindFor('alibaba.wan@3.0-video-2026-08-24')).toBeNull();
  });
});

describe('problems: errors the server rejects with INVALID_INPUT', () => {
  it('a measured job has no errors and no warnings', () => {
    expect(problems(video())).toEqual({ warnings: [], errors: [] });
    expect(problems(key({ refs: [image('a'), image('b'), image('c')] }))).toEqual({
      warnings: [],
      errors: [],
    });
  });

  it('size not a multiple of 32', () => {
    expect(rules(problems(video({ width: 700 })).errors)).toEqual(['size-multiple']);
    expect(rules(problems(key({ height: 1900 })).errors)).toEqual(['size-multiple']);
  });

  it('frames not 4k+1, or more than 121, or missing for video', () => {
    expect(rules(problems(video({ frames: 72 })).errors)).toEqual(['frames-4k1']);
    expect(rules(problems(video({ frames: 125 })).errors)).toEqual(['frames-max']);
    expect(rules(problems(video({ frames: null })).errors)).toEqual(['frames-missing']);
  });

  it('more than 3 refs; refs on Wan; a first frame on klein', () => {
    expect(rules(problems(key({ refs: [image('a'), image('b'), image('c'), image('d')] })).errors)).toEqual([
      'refs-max',
    ]);
    expect(rules(problems(video({ refs: [image('a')] })).errors)).toEqual(['refs-unsupported']);
    expect(rules(problems(key({ startImage: image('k') })).errors)).toEqual(['first-frame-unsupported']);
  });

  it('an unknown model or a task the graph cannot do', () => {
    expect(rules(problems(video({ modelKey: 'kling.video@3' })).errors)).toContain('model-unsupported');
    expect(rules(problems(video({ modelKey: KLEIN })).errors)).toContain('task-unsupported');
    expect(rules(problems(key({ modelKey: WAN, frames: 73 })).errors)).toContain('task-unsupported');
  });

  it('a bad seed or an empty prompt', () => {
    expect(rules(problems(video({ seed: -1 })).errors)).toEqual(['seed-invalid']);
    expect(rules(problems(video({ prompt: '   ' })).errors)).toEqual(['prompt-empty']);
  });

  it('every error is severity error with an i18n key', () => {
    for (const f of problems(video({ width: 1, frames: 2, seed: 1.5 })).errors) {
      expect(f.severity).toBe('error');
      expect(f.messageKey).toBe(`studio.lint.${f.ruleId}`);
    }
  });
});

describe('problems: the shared prompt lint (warnings only)', () => {
  it.each([
    ['negation', 'She never looks away.', {}],
    ['negation', 'Она никогда не плачет, кадр без частиц.', {}],
    ['tears-cheek', 'Tears stream down her cheeks.', {}],
    ['tears-cheek', 'Слёзы текут по щекам.', {}],
    ['particles-closeup', 'Close-up, glittering dust drifts past.', {}],
    ['particles-closeup', 'Крупный план, падает снег.', {}],
    ['shatter', 'The crystal shatters.', {}],
    ['shatter', 'Стекло разлетается на осколки.', {}],
    ['negative-cfg1', 'She looks up.', { negativePrompt: 'blurry' }],
    ['t2v-face', 'A woman turns.', { startImage: null }],
    ['t2v-face', 'Девушка оборачивается.', { startImage: null }],
    ['appearance-in-video', 'Her long black hair moves.', {}],
    ['appearance-in-video', 'Рыжие волосы развеваются.', {}],
    ['frames-long', 'She looks up.', { frames: 97 }],
  ] as const)('%s: %s', (rule, prompt, over) => {
    const p = problems(video({ prompt, ...(over as Partial<AdapterJobInput>) }));
    expect(rules(p.warnings)).toContain(rule);
    expect(p.errors).toEqual([]);
  });

  it('the tears finding carries its fix preset, and the measured safe text passes', () => {
    const tears = problems(video({ prompt: 'A tear rolls down her cheek.' })).warnings.find(
      (f) => f.ruleId === 'tears-cheek',
    );
    expect(tears).toMatchObject({
      severity: 'warn',
      messageKey: 'studio.lint.tears-cheek',
      fixPresetId: 'physics.tearsWater',
    });
    expect(problems(video({ prompt: SAFE_TEARS_VIDEO_TEXT })).warnings).toEqual([]);
  });

  it('a negative prompt is fine when the recipe cfg is above 1', () => {
    expect(rules(problems(video({ negativePrompt: 'blurry', recipe: { cfg: 5 } })).warnings)).not.toContain(
      'negative-cfg1',
    );
  });

  it('appearance words are fine for a key, not for a take', () => {
    expect(rules(problems(key({ prompt: 'A blonde woman in a red dress.' })).warnings)).toEqual([]);
  });
});
