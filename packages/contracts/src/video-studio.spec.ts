/**
 * Unit tests of the Video Studio shared module. Runs with Node's own test runner on the built file:
 *   npm run build -w @platform/contracts && node --test packages/contracts/dist/video-studio.spec.js
 * It also runs under Jest/Vitest: `describe`/`it`/`expect` are not used, only node:test and node:assert, loaded through
 * `require` so the contracts build needs no @types/node.
 */
import { AiJobInputSchema } from './ai';
import {
  HAPPYWAN,
  HAPPYWAN_MESSAGES_RU,
  HAPPYWAN_SIZES,
  PRESETS,
  PROMPT_SUFFIX,
  RECIPE,
  REJECT_TAGS,
  SAFE_TEARS_KEY_TEXT,
  SAFE_TEARS_VIDEO_TEXT,
  activePresets,
  applyPreset,
  durationFromFrames,
  findPreset,
  framesFromDuration,
  happyWanProblems,
  isValidFrameCount,
  lintPrompt,
  recipeErrors,
  REJECT_NOTE_MAX,
  rejectNoteToInstruction,
  rejectTagToInstruction,
  splitRejectNote,
  removePresetGroup,
  stripPresetMarkers,
  type LintInput,
  type LintRuleId,
} from './video-studio';

declare const require: (id: string) => unknown;
const { test } = require('node:test') as { test: (name: string, fn: () => void) => void };
const assert = require('node:assert/strict') as {
  equal(a: unknown, b: unknown, msg?: string): void;
  deepEqual(a: unknown, b: unknown, msg?: string): void;
  ok(v: unknown, msg?: string): void;
};

const base: LintInput = {
  prompt: '',
  mode: 'VIDEO',
  hasFirstFrame: true,
  cfg: 1,
  frames: 73,
  negativePrompt: null,
};
const ids = (input: Partial<LintInput>): LintRuleId[] =>
  lintPrompt({ ...base, ...input }).map((f) => f.ruleId);
const fires = (rule: LintRuleId, input: Partial<LintInput>, msg?: string) =>
  assert.ok(ids(input).includes(rule), `${rule} should fire: ${msg ?? JSON.stringify(input)}`);
const silent = (rule: LintRuleId, input: Partial<LintInput>, msg?: string) =>
  assert.ok(!ids(input).includes(rule), `${rule} should not fire: ${msg ?? JSON.stringify(input)}`);

// ---- recipe ---------------------------------------------------------------------------------------

test('recipe: sizes, frame options and the measured defaults', () => {
  assert.deepEqual(
    RECIPE.sizes.map((s) => `${s.width}x${s.height}`),
    ['704x1280', '480x832', '1088x1920'],
  );
  assert.deepEqual(
    RECIPE.frameOptions.map((f) => [f.frames, f.durationSec]),
    [
      [73, 3.04],
      [81, 3.38],
      [97, 4.04],
    ],
  );
  assert.equal(RECIPE.fps, 24);
  assert.equal(RECIPE.steps, 4);
  assert.equal(RECIPE.cfg, 1);
  assert.equal(RECIPE.shift, 5);
  for (const s of RECIPE.sizes) assert.ok(s.width % 32 === 0 && s.height % 32 === 0, s.id);
});

test('framesFromDuration maps the radio cards back to their frames and rounds to 4k+1', () => {
  for (const f of RECIPE.frameOptions) {
    assert.equal(framesFromDuration(f.durationSec, 24), f.frames);
    assert.equal(durationFromFrames(f.frames, 24), f.durationSec);
  }
  assert.equal(framesFromDuration(3, 24), 73); // 72 raw → 73
  assert.equal(framesFromDuration(5, 24), 121);
  assert.equal(framesFromDuration(0.1, 24), 1);
  assert.equal(framesFromDuration(0, 24), 1);
  assert.equal(framesFromDuration(Number.NaN, 24), 1);
  for (let d = 0.2; d < 6; d += 0.13) assert.ok(isValidFrameCount(framesFromDuration(d, 24)), String(d));
  assert.ok(isValidFrameCount(73) && isValidFrameCount(1) && !isValidFrameCount(72) && !isValidFrameCount(0));
});

// ---- presets --------------------------------------------------------------------------------------

test('presets: exactly the chips of spec 3.1(7)', () => {
  const byGroup = (g: string) => PRESETS.filter((p) => p.group === g).map((p) => p.labelRu);
  assert.deepEqual(byGroup('camera'), [
    'Статика',
    'Медленный наезд',
    'Отъезд',
    'Ручная камера',
    'Панорама',
    'Облёт',
    'Кран вверх',
  ]);
  assert.deepEqual(byGroup('light'), ['Ночной неон', 'Золотой час', 'Дождливая ночь', 'Нуар']);
  assert.deepEqual(byGroup('lens'), ['35 мм', '85 мм портрет', 'Малая ГРИП']);
  assert.deepEqual(byGroup('physics'), ['Слёзы-вода', 'Без частиц', 'Спокойные волосы', 'Говорящий план']);
  for (const p of PRESETS.filter((x) => x.group === 'camera')) assert.equal(p.cameraMovementRu, p.labelRu);
  assert.deepEqual(findPreset('physics.talking')?.sets, { frames: 97 });
  assert.equal(new Set(PRESETS.map((p) => p.id)).size, PRESETS.length);
});

test('the tears preset carries the measured key and video texts in full', () => {
  const tears = findPreset('physics.tearsWater')!;
  assert.equal(tears.fragment, SAFE_TEARS_VIDEO_TEXT);
  assert.ok(tears.keyFragment!.toLowerCase().startsWith(SAFE_TEARS_KEY_TEXT.toLowerCase()));
  assert.ok(SAFE_TEARS_KEY_TEXT.includes('clear water brims along the lower eyelashes'));
  assert.ok(SAFE_TEARS_KEY_TEXT.includes('the cheeks are dry and clean'));
  assert.ok(SAFE_TEARS_VIDEO_TEXT.includes('Her cheeks stay clean.'));
});

test('no preset fragment trips the lint by itself (with a first frame)', () => {
  for (const p of PRESETS) {
    for (const mode of ['VIDEO', 'IMAGE'] as const) {
      const prompt = applyPreset('She turns to the window.', p, mode);
      const found = ids({ prompt, mode, frames: 73 }).filter((r) => r !== 'frames-long');
      assert.deepEqual(found, [], `${p.id} ${mode}`);
    }
  }
});

test('applyPreset appends a marked fragment before the suffix; changing the chip replaces only that fragment', () => {
  const start = `She looks up at the light. ${PROMPT_SUFFIX}`;
  const a = applyPreset(start, findPreset('camera.pushIn')!);
  assert.equal(a, `She looks up at the light. ⟦cam⟧The camera slowly pushes in.⟦/cam⟧ ${PROMPT_SUFFIX}`);
  const b = applyPreset(a, findPreset('light.noir')!);
  const c = applyPreset(b, findPreset('camera.static')!);
  assert.ok(c.includes('⟦cam⟧The camera holds still.⟦/cam⟧'));
  assert.ok(!c.includes('pushes in'));
  assert.ok(c.includes('⟦light⟧Low-key noir lighting'));
  assert.ok(c.startsWith('She looks up at the light.'));
  assert.ok(c.endsWith(PROMPT_SUFFIX));
  assert.deepEqual(activePresets(c), { camera: 'camera.static', light: 'light.noir' });
  // the user edits the fragment text: still one camera block, reported as custom
  const edited = c.replace('holds still.', 'holds still, low angle.');
  assert.deepEqual(activePresets(edited).camera, 'custom');
  const d = applyPreset(edited, findPreset('camera.orbit')!);
  assert.equal((d.match(/⟦cam⟧/g) ?? []).length, 1);
  assert.ok(!d.includes('low angle'));
});

test('applyPreset without a suffix, on an empty prompt, and in key mode', () => {
  assert.equal(applyPreset('', findPreset('lens.35mm')!), '⟦lens⟧Shot on a 35mm lens.⟦/lens⟧');
  assert.equal(applyPreset('A hall.', findPreset('lens.35mm')!), 'A hall. ⟦lens⟧Shot on a 35mm lens.⟦/lens⟧');
  const key = applyPreset('Portrait of her.', findPreset('physics.tearsWater')!, 'IMAGE');
  assert.ok(key.includes(SAFE_TEARS_KEY_TEXT.slice(1)));
  assert.equal(activePresets(key).physics, 'physics.tearsWater');
});

test('removePresetGroup and stripPresetMarkers keep the user text', () => {
  const p = applyPreset(
    applyPreset(`He runs. ${PROMPT_SUFFIX}`, findPreset('camera.pan')!),
    findPreset('lens.35mm')!,
  );
  assert.equal(removePresetGroup(p, 'camera'), `He runs. ⟦lens⟧Shot on a 35mm lens.⟦/lens⟧ ${PROMPT_SUFFIX}`);
  assert.equal(
    stripPresetMarkers(p),
    `He runs. The camera pans slowly across the scene. Shot on a 35mm lens. ${PROMPT_SUFFIX}`,
  );
  // an orphan marker left by an edit is cleaned too
  assert.equal(removePresetGroup('He runs. ⟦cam⟧The camera', 'camera'), 'He runs. The camera');
});

// ---- lint: every rule, both languages -----------------------------------------------------------

test('negation (en + ru)', () => {
  fires('negation', { prompt: 'She never looks away.' });
  fires('negation', { prompt: 'He is no longer smiling.' });
  fires('negation', { prompt: 'Она никогда не плачет.' });
  fires('negation', { prompt: 'Кадр без частиц и пыли.' });
  fires('negation', { prompt: 'Без слёз.' });
  silent('negation', { prompt: 'She looks at the light, her cheeks stay clean.' });
  silent('negation', { prompt: 'Небеса светлеют, бездна внизу.' }, 'без inside a word');
});

test('tears-cheek (en + ru) with the tears fix', () => {
  for (const prompt of [
    'Tears run down her cheeks.',
    'tears streaming down her cheek as she speaks',
    'A single teardrop rolls down the cheek.',
    'Big tears slowly streaking down his cheeks',
    'a tear trickles down her cheek',
    'Слёзы текут по щекам.',
    'Слезы катятся по её щекам',
    'По щекам текут слёзы.',
    'Слеза катится по щеке.',
  ]) {
    const f = lintPrompt({ ...base, prompt }).find((x) => x.ruleId === 'tears-cheek');
    assert.ok(f, prompt);
    assert.equal(f!.fixPresetId, 'physics.tearsWater');
    assert.equal(f!.messageKey, 'studio.lint.tears-cheek');
    assert.equal(f!.severity, 'warn');
  }
  silent('tears-cheek', { prompt: SAFE_TEARS_VIDEO_TEXT });
  silent('tears-cheek', { prompt: `Portrait. ${SAFE_TEARS_KEY_TEXT}.`, mode: 'IMAGE' });
  silent('tears-cheek', { prompt: 'Слёзы стоят в глазах.' });
});

test('particles-closeup only when the shot is close or talking (en + ru)', () => {
  fires('particles-closeup', { prompt: 'Glittering dust drifts past.', framing: 'CLOSE_UP' });
  fires('particles-closeup', { prompt: 'Snow falls. The camera holds close.' });
  fires('particles-closeup', { prompt: 'Extreme close-up, sparks fly.' });
  fires('particles-closeup', { prompt: 'Sparkles in the air.', framing: 'TALKING' });
  fires('particles-closeup', { prompt: 'Крупный план, вокруг летит пыль.' });
  fires('particles-closeup', { prompt: 'Искры и снег.', framing: 'CLOSE_UP' });
  fires('particles-closeup', {
    prompt: applyPreset('Glitter falls on her.', findPreset('physics.talking')!),
  });
  silent('particles-closeup', { prompt: 'Snow falls over the wide valley.', framing: 'WIDE' });
  silent(
    'particles-closeup',
    { prompt: 'Она искренне улыбается.', framing: 'CLOSE_UP' },
    'искренне is not a spark',
  );
  const f = lintPrompt({ ...base, prompt: 'dust', framing: 'CLOSE_UP' }).find(
    (x) => x.ruleId === 'particles-closeup',
  );
  assert.equal(f?.fixPresetId, 'physics.noParticles');
});

test('shatter (en + ru)', () => {
  fires('shatter', { prompt: 'The crystal shatters.' });
  fires('shatter', { prompt: 'The dome explodes into shards.' });
  fires('shatter', { prompt: 'Стекло разлетается на осколки.' });
  fires('shatter', { prompt: 'Ваза разбивается вдребезги.' });
  silent('shatter', { prompt: 'The crystal glows.' });
});

test('negative-cfg1', () => {
  fires('negative-cfg1', { negativePrompt: 'blurry, cartoon', cfg: 1 });
  fires('negative-cfg1', { negativePrompt: 'blurry', cfg: null });
  silent('negative-cfg1', { negativePrompt: 'blurry', cfg: 5 });
  silent('negative-cfg1', { negativePrompt: '   ', cfg: 1 });
});

test('t2v-face: video without a first frame and a person (en + ru)', () => {
  fires('t2v-face', { prompt: 'A woman walks into the hall.', hasFirstFrame: false });
  fires('t2v-face', { prompt: 'She turns.', hasFirstFrame: false });
  fires('t2v-face', { prompt: 'Девушка входит в зал.', hasFirstFrame: false });
  fires('t2v-face', { prompt: 'Он оборачивается.', hasFirstFrame: false });
  silent('t2v-face', { prompt: 'A woman walks into the hall.', hasFirstFrame: true });
  silent('t2v-face', { prompt: 'An empty hall, the dust settles.', hasFirstFrame: false });
  silent('t2v-face', { prompt: 'Онлайн-зал пуст.', hasFirstFrame: false }, '"он" inside a word');
  silent('t2v-face', { prompt: 'A woman.', hasFirstFrame: false, mode: 'IMAGE' });
});

test('appearance-in-video (en + ru), not in key mode', () => {
  fires('appearance-in-video', { prompt: 'The blonde girl smiles.' });
  fires('appearance-in-video', { prompt: 'Her long black hair moves.' });
  fires('appearance-in-video', { prompt: 'His amber eyes glow.' });
  fires('appearance-in-video', { prompt: 'She wears a red dress.' });
  fires('appearance-in-video', { prompt: 'Рыжие волосы развеваются.' });
  fires('appearance-in-video', { prompt: 'У неё зелёные глаза.' });
  fires('appearance-in-video', { prompt: 'Он одет в чёрный костюм.' });
  silent('appearance-in-video', { prompt: 'The blonde girl smiles.', mode: 'IMAGE' });
  silent('appearance-in-video', { prompt: 'Her eyes glisten, she whispers.' });
});

test('frames-long above 81 in video mode', () => {
  fires('frames-long', { frames: 97 });
  fires('frames-long', { frames: 85 });
  silent('frames-long', { frames: 81 });
  silent('frames-long', { frames: null });
  silent('frames-long', { frames: 97, mode: 'IMAGE' });
});

test('lint returns warnings only, with keys and table order', () => {
  const all = lintPrompt({
    prompt:
      'She never cries; tears run down her cheeks, dust in a close-up, the glass shatters, blonde hair.',
    negativePrompt: 'ugly',
    mode: 'VIDEO',
    hasFirstFrame: false,
    cfg: 1,
    frames: 97,
  });
  assert.deepEqual(
    all.map((f) => f.ruleId),
    [
      'negation',
      'tears-cheek',
      'particles-closeup',
      'shatter',
      'negative-cfg1',
      't2v-face',
      'appearance-in-video',
      'frames-long',
    ],
  );
  for (const f of all) {
    assert.equal(f.severity, 'warn');
    assert.equal(f.messageKey, `studio.lint.${f.ruleId}`);
  }
  assert.deepEqual(lintPrompt({ ...base, prompt: `She looks up. ${PROMPT_SUFFIX}` }), []);
});

test('recipeErrors: size multiple of 32, 4k+1 frames, at most 121 frames, at most 3 refs', () => {
  assert.deepEqual(recipeErrors({ width: 704, height: 1280, frames: 73, refCount: 0 }), []);
  assert.deepEqual(recipeErrors({ width: 1088, height: 1920, frames: null, refCount: 3 }), []);
  const r = (x: Parameters<typeof recipeErrors>[0]) => recipeErrors(x).map((f) => f.ruleId);
  assert.deepEqual(r({ width: 700, height: 1280, frames: 73, refCount: 0 }), ['size-multiple']);
  assert.deepEqual(r({ width: 704, height: 1280, frames: 72, refCount: 0 }), ['frames-4k1']);
  assert.deepEqual(r({ width: 704, height: 1280, frames: 125, refCount: 0 }), ['frames-max']);
  assert.deepEqual(r({ width: 704, height: 1280, frames: 124, refCount: 4 }), [
    'frames-4k1',
    'frames-max',
    'refs-max',
  ]);
  for (const f of recipeErrors({ width: 1, height: 1, frames: 2, refCount: 9 }))
    assert.equal(f.severity, 'error');
});

// ---- reject tags --------------------------------------------------------------------------------

test('rejectTagToInstruction gives positive English text, in order, without repeats', () => {
  assert.equal(
    rejectTagToInstruction(['tears']),
    'Her cheeks stay clean and dry; clear tears only brim on the lower lids.',
  );
  const two = rejectTagToInstruction(['particles', 'tears', 'particles', 'other', 'unknown']);
  assert.equal(
    two,
    'The air is clear and still; the face and the frame stay clean. Her cheeks stay clean and dry; clear tears only brim on the lower lids.',
  );
  assert.equal(rejectTagToInstruction([]), '');
  assert.equal(rejectTagToInstruction(['other']), '');
  for (const t of REJECT_TAGS) {
    const text = rejectTagToInstruction([t.id]);
    assert.deepEqual(
      lintPrompt({ ...base, prompt: text }).map((f) => f.ruleId),
      [],
      `${t.id} instruction must not trip the lint`,
    );
    assert.ok(!/\b(no|not|never|don't|without)\b/i.test(text), `${t.id} is positive`);
  }
  assert.equal(REJECT_TAGS.length, 9);
});

test('his own wish for a new take goes to the model and is read back from it', () => {
  const words = rejectNoteToInstruction('  He must hold\nthe phone in his left hand ');
  assert.ok(words.endsWith('He must hold the phone in his left hand'));
  assert.equal(rejectNoteToInstruction(' \n '), '');
  const sent = `A man reads. ${rejectTagToInstruction(['newPerson'])} ${words}`;
  assert.deepEqual(splitRejectNote(sent), {
    prompt: `A man reads. ${rejectTagToInstruction(['newPerson'])}`,
    note: 'He must hold the phone in his left hand',
  });
  assert.deepEqual(splitRejectNote('A man reads.'), { prompt: 'A man reads.', note: '' });
  // Every reason and the longest wish together fit into the instruction of a shot.
  const all = REJECT_TAGS.map(({ id }) => id);
  for (const hasCuts of [true, false]) {
    const longest = `${rejectTagToInstruction(all, { hasCuts })} ${rejectNoteToInstruction('x'.repeat(REJECT_NOTE_MAX))}`;
    assert.ok(longest.length <= 2000, String(longest.length));
  }
});

test('rejectTagToInstruction for a clip with cuts is true for each shot, also for a view without people', () => {
  assert.equal(
    rejectTagToInstruction(['newPerson'], { hasCuts: true }),
    'Each person stays the same after every cut, with the same face, hair and clothes wherever they are seen.',
  );
  assert.equal(
    rejectTagToInstruction(['newPerson'], { hasCuts: false }),
    rejectTagToInstruction(['newPerson']),
  );
  assert.equal(rejectTagToInstruction(['other', 'unknown'], { hasCuts: true }), '');
  for (const { id } of REJECT_TAGS.filter(({ id }) => id !== 'other')) {
    const text = rejectTagToInstruction([id], { hasCuts: true });
    assert.ok(text.endsWith('.'), `${id} has a sentence of its own for cuts`);
    assert.deepEqual(ids({ prompt: text }), [], `${id} instruction must not trip the lint`);
    assert.ok(!/\b(no|not|never|don't|without)\b/i.test(text), `${id} is positive`);
    // One take from its first to its last frame, or one woman who is always in the picture, is what cuts do not have.
    assert.ok(!/\b(first|last|whole shot|the shot|her|his|she|he)\b/i.test(text), `${id} speaks of one take`);
  }
  const all = rejectTagToInstruction(
    [...REJECT_TAGS, ...REJECT_TAGS].map(({ id }) => id),
    { hasCuts: true },
  );
  assert.equal(all.split('. ').length, REJECT_TAGS.length - 1, 'one sentence for each tag, no repeats');
  assert.ok(all.length < 1_000, 'it is added to a prompt that already has its length');
});

test('HappyWan takes whole seconds from 2 to 45 and a named resolution, and nothing is rounded for the user', () => {
  const ok = { resolution: '720p', durationSec: 5, aspectRatio: '9:16', fps: 24 };
  const ids = (ask: Parameters<typeof happyWanProblems>[0]) => happyWanProblems(ask).map((f) => f.ruleId);
  assert.deepEqual(ids(ok), []);
  assert.deepEqual(ids({ ...ok, durationSec: 2 }), []);
  assert.deepEqual(ids({ ...ok, durationSec: 45 }), []);
  for (const durationSec of [1, 46, 3.04, null, undefined]) {
    assert.deepEqual(ids({ ...ok, durationSec }), ['cloud-duration']);
  }
  // The local size of a shot is an error, not a silent 1080p at double the price.
  for (const resolution of ['704x1280', '720P', '4K', null, undefined]) {
    assert.deepEqual(ids({ ...ok, resolution }), ['cloud-resolution']);
  }
  assert.deepEqual(ids({ ...ok, aspectRatio: '4:5' }), ['cloud-ratio']);
  assert.deepEqual(ids({ ...ok, fps: 30 }), ['cloud-fps']);
});

test('HappyWan takes as many reference pictures as a job of the API can carry, and not one more', () => {
  const most = HAPPYWAN.maxReferenceImages;
  const problems = (referenceImages: number) =>
    happyWanProblems({ resolution: '480p', durationSec: 5, referenceImages }).map((f) => f.ruleId);
  const fits = (count: number) => {
    const picture = { assetId: '01920000-0000-7000-8000-000000000001', kind: 'STYLE' };
    return AiJobInputSchema.safeParse({ prompt: 'x', references: Array(count).fill(picture) }).success;
  };
  assert.deepEqual([problems(most), fits(most)], [[], true]);
  assert.deepEqual([problems(most + 1), fits(most + 1)], [['cloud-refs-max'], false]);
  assert.ok(HAPPYWAN_MESSAGES_RU['cloud-refs-max'].includes(String(most)));
});

test('HappyWan never mixes frames with reference pictures', () => {
  const ok = { resolution: '480p', durationSec: 5 };
  const ids = (ask: Parameters<typeof happyWanProblems>[0]) => happyWanProblems(ask).map((f) => f.ruleId);
  assert.deepEqual(ids({ ...ok, firstFrame: true, lastFrame: true }), []);
  assert.deepEqual(ids({ ...ok, firstFrame: true }), []);
  // The sellers document no take from a last frame alone, and fal.ai may bill what it refuses.
  assert.deepEqual(ids({ ...ok, lastFrame: true }), ['cloud-last-frame-alone']);
  assert.ok(HAPPYWAN_MESSAGES_RU['cloud-last-frame-alone'].includes('нужен первый'));
  assert.deepEqual(ids({ ...ok, firstFrame: true, referenceImages: 1 }), ['cloud-frames-and-refs']);
  const picture = (width: number, height: number) => ({
    ...ok,
    images: [
      { width: 1080, height: 1920 },
      { width, height },
    ],
  });
  assert.deepEqual(ids(picture(240, 240)), []);
  assert.deepEqual(ids(picture(1080, 200)), ['cloud-image-size']);
  // 8:1 is the longest one. A long screenshot is refused before a price is shown, in both directions.
  assert.deepEqual(ids(picture(900, 7200)), []);
  assert.deepEqual(ids(picture(900, 9000)), ['cloud-image-ratio']);
  assert.deepEqual(ids(picture(9000, 900)), ['cloud-image-ratio']);
  // Too many pixels alone stop nothing: the server makes the picture smaller.
  assert.deepEqual(ids(picture(9000, 6000)), []);
  const warned = happyWanProblems({ ...ok, negativePrompt: 'blur', firstFrame: true, aspectRatio: '16:9' });
  assert.deepEqual(
    warned.map((f) => [f.ruleId, f.severity]),
    [
      ['cloud-negative', 'warn'],
      ['cloud-frame-ratio', 'warn'],
    ],
  );
  for (const finding of warned) assert.ok(HAPPYWAN_MESSAGES_RU[finding.ruleId].length > 5);
  for (const resolution of HAPPYWAN.resolutions) {
    assert.deepEqual(Object.keys(HAPPYWAN_SIZES[resolution]).sort(), [...HAPPYWAN.aspectRatios].sort());
  }
});
