/**
 * Video Studio shared module (spec docs/design/VIDEO_STUDIO_SPEC.md 3.1, 3.4, 9.6).
 *
 * Pure TypeScript, no zod and no I/O: the web composer and the backend ComfyUI adapter (`problems.ts`) both use it, so a
 * prompt is linted the same way in the browser and on the server. Import it as `@platform/contracts/dist/video-studio`.
 *
 * Everything here is advice except `recipeErrors()` and the errors of `happyWanProblems()`: lint findings are warnings
 * and never block a take (spec 3.1(6)); those errors are what the server refuses.
 */

// ---- the measured recipe ------------------------------------------------------------------------

/** The suffix every measured take prompt ends with (vyora-lab rang-pepel e01). Always shown and editable in the composer. */
export const PROMPT_SUFFIX = 'Cinematic film scene, realistic physics, natural motion.';

export interface FrameOption {
  frames: 73 | 81 | 97;
  durationSec: number;
  /** i18n key of the radio card label. */
  labelKey: string;
  /** 97 frames is the talking-shot length. */
  talking: boolean;
}

export interface StudioSize {
  id: 'final' | 'draft' | 'key';
  width: number;
  height: number;
  labelKey: string;
}

/**
 * The measured local recipe (spec 1.6): Wan 2.2 TI2V-5B + LongLive-Plug LoRAs, 4 steps, cfg 1, shift 5, VAEDecodeTiled 512,
 * 24 fps; FLUX.2 klein 4B keys at 1088x1920 with at most 3 references.
 */
export const RECIPE = {
  fps: 24,
  steps: 4,
  cfg: 1,
  shift: 5,
  loraFew: 1,
  loraCfg: 0.5,
  tile: 512,
  defaultFrames: 73,
  /** Frames above this get the `frames-long` warning (strangers appear after about frame 80). */
  longFramesAbove: 81,
  /** Hard limit: more frames are an INVALID_INPUT error. 121 is never offered in the UI. */
  maxFrames: 121,
  /** FLUX.2 klein takes at most 3 reference images. */
  maxRefs: 3,
  /** Width and height must be multiples of this. */
  sizeMultiple: 32,
  defaultTakes: 2,
  maxTakes: 4,
  sizes: [
    { id: 'final', width: 704, height: 1280, labelKey: 'studio.composer.size.final' },
    { id: 'draft', width: 480, height: 832, labelKey: 'studio.composer.size.draft' },
    { id: 'key', width: 1088, height: 1920, labelKey: 'studio.composer.size.key' },
  ] as const satisfies readonly StudioSize[],
  frameOptions: [
    { frames: 73, durationSec: 3.04, labelKey: 'studio.composer.duration.f73', talking: false },
    { frames: 81, durationSec: 3.38, labelKey: 'studio.composer.duration.f81', talking: false },
    { frames: 97, durationSec: 4.04, labelKey: 'studio.composer.duration.f97', talking: true },
  ] as const satisfies readonly FrameOption[],
} as const;

/** Frames ComfyUI's Wan latent accepts: 4k+1 (1, 5, 9, ... 73, 77, 81 ...). */
export function isValidFrameCount(frames: number): boolean {
  return Number.isInteger(frames) && frames >= 1 && (frames - 1) % 4 === 0;
}

/**
 * Frames for a duration at an fps, rounded to the nearest 4k+1 (spec 3.1(8)): 3.04 s → 73, 3.38 s → 81, 4.04 s → 97 at
 * 24 fps. Never below 1. The result is not clamped to `RECIPE.maxFrames`: the caller's validation reports that.
 */
export function framesFromDuration(durationSec: number, fps: number = RECIPE.fps): number {
  if (!Number.isFinite(durationSec) || !Number.isFinite(fps) || durationSec <= 0 || fps <= 0) return 1;
  const raw = durationSec * fps;
  const k = Math.max(0, Math.round((raw - 1) / 4));
  return 4 * k + 1;
}

/** Seconds of a frame count at an fps, rounded to 2 decimals (73 → 3.04 at 24 fps). */
export function durationFromFrames(frames: number, fps: number = RECIPE.fps): number {
  return Math.round((frames / fps) * 100) / 100;
}

// ---- the measured safe-tears texts ----------------------------------------------------------------

/**
 * Key (FLUX.2 klein) wording that gave clear, liquid tears and clean cheeks: round 2 of the cut-3 tears reshoot
 * (vyora-lab episodes/rang-pepel/e01/work/c3/keys_c3b.py `WET`, key s11a_s17 chosen, 2026-12-20). Round 1 wording
 * ("reddened lids", tear lines on the cheek) painted opaque milky streaks and make-up red lids.
 */
export const SAFE_TEARS_KEY_TEXT =
  'the eyes are glossy and wet, clear water brims along the lower eyelashes and catches a small bright glint of light, ' +
  'the eyelids keep their natural skin colour; the cheeks are dry and clean, no tear tracks and no drops on the skin';

/**
 * Video (Wan 2.2) wording of the selected take s11a_k17_w2 (cut 3, 2026-12-20; vyora-lab e01/work/c3/wan_c3.json): the
 * tears stay clear water on the lower lashes and the cheeks stay clean through the clip.
 */
export const SAFE_TEARS_VIDEO_TEXT =
  'Her eyes glisten, clear tears brim on her lower lashes and catch the light. Her cheeks stay clean.';

// ---- presets ------------------------------------------------------------------------------------

export type PresetGroup = 'camera' | 'light' | 'lens' | 'physics';

export interface StudioPreset {
  id: string;
  group: PresetGroup;
  /** i18n key of the chip label, e.g. `studio.presets.camera.static`. */
  labelKey: string;
  /** Russian label (also the value written to `Shot.cameraMovement` for camera presets). */
  labelRu: string;
  /** English text appended to the video prompt. */
  fragment: string;
  /** English text for the keyframe (Кадр mode) when it differs from the video text. */
  keyFragment?: string;
  /** Camera presets set `Shot.cameraMovement` to this ru label. */
  cameraMovementRu?: string;
  /** Settings the preset also changes. */
  sets?: { frames?: 97 };
  /** i18n key of a hint shown while the preset is active. */
  hintKey?: string;
}

/** Marker names per group: a preset fragment lives between `⟦cam⟧` and `⟦/cam⟧` (spec 3.1(7)). */
export const PRESET_MARKERS: Record<PresetGroup, string> = {
  camera: 'cam',
  light: 'light',
  lens: 'lens',
  physics: 'phys',
};

export const PRESET_GROUPS: readonly PresetGroup[] = ['camera', 'light', 'lens', 'physics'];

const camera = (id: string, ru: string, fragment: string): StudioPreset => ({
  id: `camera.${id}`,
  group: 'camera',
  labelKey: `studio.presets.camera.${id}`,
  labelRu: ru,
  fragment,
  cameraMovementRu: ru,
});

/** Exactly the presets of spec 3.1(7). Text only: no preview loops until we have our own (spec 1.2). */
export const PRESETS: readonly StudioPreset[] = [
  camera('static', 'Статика', 'The camera holds still.'),
  camera('pushIn', 'Медленный наезд', 'The camera slowly pushes in.'),
  camera('pullOut', 'Отъезд', 'The camera slowly pulls back.'),
  camera('handheld', 'Ручная камера', 'Handheld camera with a subtle, natural sway.'),
  camera('pan', 'Панорама', 'The camera pans slowly across the scene.'),
  camera('orbit', 'Облёт', 'The camera slowly orbits around the subject.'),
  camera('craneUp', 'Кран вверх', 'The camera cranes slowly upward.'),
  {
    id: 'light.neonNight',
    group: 'light',
    labelKey: 'studio.presets.light.neonNight',
    labelRu: 'Ночной неон',
    fragment: 'Night, lit by neon signs: magenta and cyan light with soft reflections.',
  },
  {
    id: 'light.goldenHour',
    group: 'light',
    labelKey: 'studio.presets.light.goldenHour',
    labelRu: 'Золотой час',
    fragment: 'Warm, low golden-hour sunlight with long soft shadows.',
  },
  {
    id: 'light.rainyNight',
    group: 'light',
    labelKey: 'studio.presets.light.rainyNight',
    labelRu: 'Дождливая ночь',
    fragment: 'A rainy night: wet surfaces reflect the street lights, rain falls softly in the background.',
  },
  {
    id: 'light.noir',
    group: 'light',
    labelKey: 'studio.presets.light.noir',
    labelRu: 'Нуар',
    fragment: 'Low-key noir lighting: hard side light, deep shadows, high contrast.',
  },
  {
    id: 'lens.35mm',
    group: 'lens',
    labelKey: 'studio.presets.lens.35mm',
    labelRu: '35 мм',
    fragment: 'Shot on a 35mm lens.',
  },
  {
    id: 'lens.85mmPortrait',
    group: 'lens',
    labelKey: 'studio.presets.lens.85mmPortrait',
    labelRu: '85 мм портрет',
    fragment: 'Shot on an 85mm portrait lens.',
  },
  {
    id: 'lens.shallowDof',
    group: 'lens',
    labelKey: 'studio.presets.lens.shallowDof',
    labelRu: 'Малая ГРИП',
    fragment: 'Shallow depth of field, the background falls into soft bokeh.',
  },
  {
    id: 'physics.tearsWater',
    group: 'physics',
    labelKey: 'studio.presets.physics.tearsWater',
    labelRu: 'Слёзы-вода',
    fragment: SAFE_TEARS_VIDEO_TEXT,
    keyFragment: `${SAFE_TEARS_KEY_TEXT[0]!.toUpperCase()}${SAFE_TEARS_KEY_TEXT.slice(1)}.`,
  },
  {
    id: 'physics.noParticles',
    group: 'physics',
    labelKey: 'studio.presets.physics.noParticles',
    labelRu: 'Без частиц',
    fragment: 'The air is clear and still; the face and the frame stay clean.',
  },
  {
    id: 'physics.calmHair',
    group: 'physics',
    labelKey: 'studio.presets.physics.calmHair',
    labelRu: 'Спокойные волосы',
    fragment: 'The hair rests naturally and moves only slightly with the head, real fine strands.',
  },
  {
    id: 'physics.talking',
    group: 'physics',
    labelKey: 'studio.presets.physics.talking',
    labelRu: 'Говорящий план',
    fragment:
      'The person speaks with clear, natural lip movement; the face stays steady and close to the camera.',
    sets: { frames: 97 },
    hintKey: 'studio.presets.physics.talkingHint',
  },
];

export function findPreset(id: string): StudioPreset | undefined {
  return PRESETS.find((p) => p.id === id);
}

const MARKER_TOKEN = /⟦\/?[a-z]+⟧/g;

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function groupBlockRe(group: PresetGroup, flags = 'g'): RegExp {
  const m = escapeRe(PRESET_MARKERS[group]);
  return new RegExp(`[ \\t]*⟦${m}⟧([\\s\\S]*?)⟦\\/${m}⟧`, flags);
}

function tidy(s: string): string {
  return s.replace(/[ \t]{2,}/g, ' ').trim();
}

/** Removes the group's preset fragment (and any orphan marker of that group); the user's own text stays as it is. */
export function removePresetGroup(prompt: string, group: PresetGroup): string {
  const m = escapeRe(PRESET_MARKERS[group]);
  const withoutBlocks = prompt.replace(groupBlockRe(group), '');
  return tidy(withoutBlocks.replace(new RegExp(`⟦\\/?${m}⟧`, 'g'), ''));
}

/**
 * Puts the preset's fragment at the end of the prompt between its group markers, replacing that group's earlier fragment
 * only. When the prompt ends with `PROMPT_SUFFIX`, the fragment goes before it, so the suffix stays last.
 * `mode` 'IMAGE' uses the key wording when the preset has one.
 */
export function applyPreset(prompt: string, preset: StudioPreset, mode: StudioMode = 'VIDEO'): string {
  const base = removePresetGroup(prompt, preset.group);
  const m = PRESET_MARKERS[preset.group];
  const text = mode === 'IMAGE' && preset.keyFragment ? preset.keyFragment : preset.fragment;
  const block = `⟦${m}⟧${text}⟦/${m}⟧`;
  if (base.endsWith(PROMPT_SUFFIX)) {
    const head = base.slice(0, base.length - PROMPT_SUFFIX.length).trimEnd();
    return tidy(head ? `${head} ${block} ${PROMPT_SUFFIX}` : `${block} ${PROMPT_SUFFIX}`);
  }
  return tidy(base ? `${base} ${block}` : block);
}

/** The prompt as the model gets it: every marker removed, the fragment text kept. */
export function stripPresetMarkers(prompt: string): string {
  return tidy(prompt.replace(MARKER_TOKEN, ''));
}

/**
 * Which preset each group currently holds: its id when the fragment is unchanged, 'custom' when the user edited it, and
 * no key when the group has no fragment.
 */
export function activePresets(prompt: string): Partial<Record<PresetGroup, string>> {
  const out: Partial<Record<PresetGroup, string>> = {};
  for (const group of PRESET_GROUPS) {
    const match = groupBlockRe(group, '').exec(prompt);
    if (!match) continue;
    const body = (match[1] ?? '').trim();
    const preset = PRESETS.find((p) => p.group === group && (p.fragment === body || p.keyFragment === body));
    out[group] = preset ? preset.id : 'custom';
  }
  return out;
}

// ---- prompt lint (spec 3.4) ---------------------------------------------------------------------

export type StudioMode = 'VIDEO' | 'IMAGE';
export type StudioFraming = 'CLOSE_UP' | 'TALKING' | 'MEDIUM' | 'WIDE';

export type LintRuleId =
  | 'negation'
  | 'tears-cheek'
  | 'particles-closeup'
  | 'shatter'
  | 'negative-cfg1'
  | 't2v-face'
  | 'appearance-in-video'
  | 'frames-long'
  | 'size-multiple'
  | 'frames-4k1'
  | 'frames-max'
  | 'refs-max';

export interface LintFinding {
  ruleId: LintRuleId;
  severity: 'warn' | 'error';
  /** i18n key, e.g. `studio.lint.negation`. */
  messageKey: string;
  /** The preset that fixes it, when there is one. */
  fixPresetId?: string;
  /** The matched text, for highlighting. */
  match?: string;
}

/** ru messages of spec 3.4, for surfaces without the i18n bundle (server logs, the adapter). */
export const LINT_MESSAGES_RU: Record<LintRuleId, string> = {
  negation: 'Отрицание вызывает обратное — опишите, что должно быть',
  'tears-cheek': 'Слёзы станут белыми полосами',
  'particles-closeup': 'Частицы превращаются в хлопья и мешают липсинку',
  shatter: 'Разлом выглядит как фейерверк — переставьте сцену',
  'negative-cfg1': 'Негатив не работает при cfg 1',
  't2v-face': 'Без первого кадра лицо будет другим',
  'appearance-in-video': 'Внешность берётся из ключа',
  'frames-long': 'После ~80 кадра появляются чужие лица',
  'size-multiple': 'Ширина и высота должны делиться на 32',
  'frames-4k1': 'Число кадров должно быть 4k+1 (73, 77, 81 …)',
  'frames-max': 'Не больше 121 кадра',
  'refs-max': 'Не больше 3 ссылок',
};

export interface LintInput {
  prompt: string;
  negativePrompt?: string | null;
  mode: StudioMode;
  framing?: StudioFraming | null;
  hasFirstFrame: boolean;
  cfg?: number | null;
  frames?: number | null;
}

// Cyrillic has no \b in JS regexes: these lookarounds give word edges for any letter.
const L = '\\p{L}';
const RU_START = `(?<!${L})`;
const RU_END = `(?!${L})`;

interface Rule {
  id: LintRuleId;
  fixPresetId?: string;
  test(input: LintInput, text: string): string | null;
}

function firstMatch(text: string, res: RegExp[]): string | null {
  for (const re of res) {
    const m = re.exec(text);
    if (m) return m[0];
  }
  return null;
}

const NEGATION = [
  /\bnever\b/i,
  /\bno longer\b/i,
  new RegExp(`${RU_START}никогда${RU_END}`, 'iu'),
  // "без" + a noun: "без слёз", "без частиц".
  new RegExp(`${RU_START}без\\s+${L}{2,}`, 'iu'),
];

const TEARS_CHEEK = [
  /\b(?:tears?|teardrops?)\b(?:\s+\w+){0,3}?\s+(?:run|runs|running|ran|stream|streams|streaming|streamed|streak|streaks|streaking|streaked|roll|rolls|rolling|rolled|trickle|trickles|trickling)\s+down\s+(?:(?:the|her|his|their|both)\s+)?cheeks?\b/i,
  new RegExp(
    `${RU_START}(?:сл[её]з${L}*)\\s+(?:${L}+\\s+)?(?:теку?т|течёт|течет|катя?тся|катится|скатыва${L}*|струя?тся|бегут|стекают)\\s+по\\s+(?:${L}+\\s+)?щек${L}*`,
    'iu',
  ),
  new RegExp(
    `${RU_START}по\\s+(?:${L}+\\s+)?щек${L}*\\s+(?:теку?т|течёт|течет|катя?тся|катится|скатыва${L}*|струя?тся|бегут|стекают)\\s+сл[её]з${L}*`,
    'iu',
  ),
];

const PARTICLES = [
  /\b(?:glitter\w*|dust|sparkles?|sparks?|snow\w*|particles?)\b/i,
  new RegExp(
    `${RU_START}(?:бл[её]ст[ко]${L}*|пыль${L}*|пылинк${L}*|искр(?:а|ы|у|ой|ами|ах|ам)?${RU_END}|сне[гж]${L}*|частиц${L}*)`,
    'iu',
  ),
];

const CLOSE_UP_WORDS = [
  /\b(?:extreme\s+)?close[- ]?ups?\b/i,
  /\bholds?\s+close\b/i,
  new RegExp(`${RU_START}крупн${L}*\\s+план${L}*`, 'iu'),
  new RegExp(`${RU_START}кр\\.\\s*пл\\.`, 'iu'),
];

const SHATTER = [
  /\bshatter(?:s|ed|ing)?\b/i,
  /\bexplod(?:e|es|ed|ing)\s+into\s+(?:shards|pieces|fragments)\b/i,
  new RegExp(`${RU_START}(?:вдребезги|разлета${L}*\\s+на\\s+осколки|разбива${L}*\\s+на\\s+осколки)`, 'iu'),
];

const PERSON = [
  /\b(?:woman|women|man|men|girl|girls|boy|boys|person|people|face|faces|she|he|her|his|him|actor|actress|lady|guy)\b/i,
  new RegExp(
    `${RU_START}(?:женщин${L}*|мужчин${L}*|девушк${L}*|девочк${L}*|парен${L}*|парн${L}*|лиц[оау]|лицом|человек${L}*|люд${L}*|она|он|её|ее|его)${RU_END}`,
    'iu',
  ),
];

const APPEARANCE = [
  /\b(?:blonde?|brunette|redhead(?:ed)?)\b/i,
  /\b(?:black|brown|red|blond|blonde|white|silver|grey|gray|golden|auburn|dark|light|ginger|platinum|pink|blue)\s+hair\b/i,
  /\b(?:blue|green|brown|amber|grey|gray|hazel|dark|black|violet)\s+eyes\b/i,
  /\b(?:wears|wearing|dressed\s+in|dress|gown|suit|jacket|shirt|coat|skirt|uniform)\b/i,
  new RegExp(`${RU_START}(?:блондин${L}*|брюнет${L}*|рыжеволос${L}*|шатен${L}*)`, 'iu'),
  new RegExp(
    `${RU_START}(?:светл|т[её]мн|ч[её]рн|рыж|рус|сед|золотист|каштанов|розов|платинов)${L}*\\s+волос${L}*`,
    'iu',
  ),
  new RegExp(`${RU_START}(?:голуб|зел[её]н|кар|сер|янтарн|син|ч[её]рн|фиолетов)${L}*\\s+глаз${L}*`, 'iu'),
  new RegExp(
    `${RU_START}(?:одет${L}*|плать${L}*|костюм${L}*|куртк${L}*|рубашк${L}*|пальто|юбк${L}*|форм[еуы]${RU_END})`,
    'iu',
  ),
];

function isCloseFraming(input: LintInput, text: string): boolean {
  if (input.framing === 'CLOSE_UP' || input.framing === 'TALKING') return true;
  if (activePresets(input.prompt).physics === 'physics.talking') return true;
  return firstMatch(text, CLOSE_UP_WORDS) !== null;
}

const RULES: Rule[] = [
  { id: 'negation', test: (_i, t) => firstMatch(t, NEGATION) },
  { id: 'tears-cheek', fixPresetId: 'physics.tearsWater', test: (_i, t) => firstMatch(t, TEARS_CHEEK) },
  {
    id: 'particles-closeup',
    fixPresetId: 'physics.noParticles',
    test: (i, t) => (isCloseFraming(i, t) ? firstMatch(t, PARTICLES) : null),
  },
  { id: 'shatter', test: (_i, t) => firstMatch(t, SHATTER) },
  {
    id: 'negative-cfg1',
    test: (i) => {
      const neg = (i.negativePrompt ?? '').trim();
      return neg && (i.cfg ?? RECIPE.cfg) <= 1 ? neg.slice(0, 40) : null;
    },
  },
  {
    id: 't2v-face',
    test: (i, t) => (i.mode === 'VIDEO' && !i.hasFirstFrame ? firstMatch(t, PERSON) : null),
  },
  { id: 'appearance-in-video', test: (i, t) => (i.mode === 'VIDEO' ? firstMatch(t, APPEARANCE) : null) },
  {
    id: 'frames-long',
    test: (i) =>
      i.mode === 'VIDEO' && i.frames != null && i.frames > RECIPE.longFramesAbove ? String(i.frames) : null,
  },
];

/** Every rule of spec 3.4 that fires on the input, in table order. Warnings only: they never block a take. */
export function lintPrompt(input: LintInput): LintFinding[] {
  const text = stripPresetMarkers(input.prompt ?? '');
  const out: LintFinding[] = [];
  for (const rule of RULES) {
    const match = rule.test(input, text);
    if (match === null) continue;
    out.push({
      ruleId: rule.id,
      severity: 'warn',
      messageKey: `studio.lint.${rule.id}`,
      ...(rule.fixPresetId ? { fixPresetId: rule.fixPresetId } : {}),
      match,
    });
  }
  return out;
}

export interface RecipeLimitsInput {
  width: number;
  height: number;
  /** null for images. */
  frames: number | null;
  refCount: number;
}

/** What the server rejects with INVALID_INPUT (spec 3.4): sizes not multiples of 32, frames not 4k+1 or over 121, more than 3 refs. */
export function recipeErrors(input: RecipeLimitsInput): LintFinding[] {
  const out: LintFinding[] = [];
  const err = (ruleId: LintRuleId, match: string): LintFinding => ({
    ruleId,
    severity: 'error',
    messageKey: `studio.lint.${ruleId}`,
    match,
  });
  const okSize = (n: number) => Number.isInteger(n) && n > 0 && n % RECIPE.sizeMultiple === 0;
  if (!okSize(input.width) || !okSize(input.height))
    out.push(err('size-multiple', `${input.width}x${input.height}`));
  if (input.frames != null) {
    if (!isValidFrameCount(input.frames)) out.push(err('frames-4k1', String(input.frames)));
    if (input.frames > RECIPE.maxFrames) out.push(err('frames-max', String(input.frames)));
  }
  if (input.refCount > RECIPE.maxRefs) out.push(err('refs-max', String(input.refCount)));
  return out;
}

// ---- HappyWan, the paid cloud video model (D-045) --------------------------------------------------

/**
 * Limits of HappyWan as its two sellers document them (Alibaba Cloud Model Studio and fal.ai, read on 2026-12-23). The
 * local recipe above does not apply to it: it takes whole seconds and a named resolution, not frames and pixels.
 */
export const HAPPYWAN = {
  family: 'happywan',
  fps: 24,
  durationSec: { min: 2, max: 45, default: 5 },
  resolutions: ['480p', '720p', '1080p'],
  /** The cheapest one, so an unchanged form never costs more than it must. */
  defaultResolution: '480p',
  /** The ratios of `GenerationSettings` that the model can make. */
  aspectRatios: ['9:16', '16:9', '1:1', '3:4'],
  defaultAspectRatio: '9:16',
  /**
   * Pictures of a person, a place or a thing, without a first or last frame. The model itself would take 50, but a job of
   * our API carries at most 30 (`AiJobInputSchema.references`), and every screen names this one number.
   */
  maxReferenceImages: 30,
  /** Shorter side of an input picture. */
  minImageSide: 240,
  /** Longer side of an input picture. The server makes a larger one smaller before it is sent, so this stops no take. */
  maxImageSide: 8_000,
  /** The longer side of an input picture is at most this many times the shorter one. */
  maxImageRatio: 8,
  maxPromptChars: 25_000,
} as const;
export type HappyWanResolution = (typeof HAPPYWAN.resolutions)[number];
export type HappyWanAspectRatio = (typeof HAPPYWAN.aspectRatios)[number];

/** Pixels of the result without an input frame (table of the API reference). With a frame its own ratio is kept. */
export const HAPPYWAN_SIZES: Record<
  HappyWanResolution,
  Record<HappyWanAspectRatio, readonly [number, number]>
> = {
  '480p': { '9:16': [480, 854], '16:9': [854, 480], '1:1': [640, 640], '3:4': [560, 752] },
  '720p': { '9:16': [720, 1280], '16:9': [1280, 720], '1:1': [960, 960], '3:4': [834, 1112] },
  '1080p': { '9:16': [1080, 1920], '16:9': [1920, 1080], '1:1': [1440, 1440], '3:4': [1248, 1664] },
};

export type HappyWanRuleId =
  | 'cloud-resolution'
  | 'cloud-duration'
  | 'cloud-ratio'
  | 'cloud-fps'
  | 'cloud-prompt'
  | 'cloud-prompt-empty'
  | 'cloud-frames-and-refs'
  | 'cloud-last-frame-alone'
  | 'cloud-refs-max'
  | 'cloud-image-size'
  | 'cloud-image-ratio'
  | 'cloud-negative'
  | 'cloud-seed'
  | 'cloud-frame-ratio';

export interface HappyWanFinding {
  ruleId: HappyWanRuleId;
  severity: 'warn' | 'error';
  /** i18n key, e.g. `studio.lint.cloud-duration`. */
  messageKey: string;
}

/** ru messages, for the server and for surfaces without the i18n bundle. */
export const HAPPYWAN_MESSAGES_RU: Record<HappyWanRuleId, string> = {
  'cloud-resolution': 'Выберите разрешение 480p, 720p или 1080p',
  'cloud-duration': 'Длительность — целое число секунд, от 2 до 45',
  'cloud-ratio': 'HappyWan снимает в формате 9:16, 16:9, 1:1 или 3:4',
  'cloud-fps': 'HappyWan снимает только 24 кадра в секунду',
  'cloud-prompt-empty': 'Напишите промпт: пустой не отправляется',
  'cloud-prompt': 'Промпт длиннее 25 000 знаков',
  'cloud-frames-and-refs': 'Первый и последний кадр нельзя смешивать с другими картинками-образцами',
  'cloud-last-frame-alone':
    'К последнему кадру нужен первый: HappyWan снимает от первого кадра или от первого к последнему',
  'cloud-refs-max': 'Не больше 30 картинок-образцов',
  'cloud-image-size': 'Картинка меньше 240 точек по короткой стороне',
  'cloud-image-ratio': 'Картинка слишком длинная или узкая: одна сторона не больше другой в 8 раз',
  'cloud-negative': 'Негативный промпт не отправляется: у HappyWan его нет',
  'cloud-seed': 'Seed не отправляется: у HappyWan его нет, каждый дубль получится новым',
  'cloud-frame-ratio': 'Формат видео возьмётся из кадра, а не из настройки',
};

export interface HappyWanAsk {
  prompt?: string | null;
  negativePrompt?: string | null;
  /** A person typed a seed. */
  seedAsked?: boolean;
  /** As stored in the settings of the shot; undefined or null means nothing was chosen. */
  resolution?: string | null;
  durationSec?: number | null;
  aspectRatio?: string | null;
  fps?: number | null;
  firstFrame?: boolean;
  lastFrame?: boolean;
  referenceImages?: number;
  /** The input pictures whose size is known. */
  images?: readonly { width: number; height: number }[];
}

export const isHappyWanResolution = (value: unknown): value is HappyWanResolution =>
  (HAPPYWAN.resolutions as readonly unknown[]).includes(value);
export const isHappyWanAspectRatio = (value: unknown): value is HappyWanAspectRatio =>
  (HAPPYWAN.aspectRatios as readonly unknown[]).includes(value);

/** Both sellers get the same picture, and the reference of the model allows a ratio of at most 8:1. */
export const isTooLongForHappyWan = (width: number, height: number): boolean =>
  Math.max(width, height) > Math.min(width, height) * HAPPYWAN.maxImageRatio;

/**
 * What stops a HappyWan take before it is priced (errors) and what its author should know (warnings). Nothing is changed
 * silently: a shot that still has the local size or 3.04 seconds is an error, not a rounded value.
 */
export function happyWanProblems(ask: HappyWanAsk): HappyWanFinding[] {
  const out: HappyWanFinding[] = [];
  const add = (ruleId: HappyWanRuleId, severity: 'warn' | 'error' = 'error') =>
    out.push({ ruleId, severity, messageKey: `studio.lint.${ruleId}` });
  const { min, max } = HAPPYWAN.durationSec;
  const frames = Boolean(ask.firstFrame || ask.lastFrame);
  const refs = ask.referenceImages ?? 0;
  if (!isHappyWanResolution(ask.resolution)) add('cloud-resolution');
  const seconds = ask.durationSec;
  if (typeof seconds !== 'number' || !Number.isInteger(seconds) || seconds < min || seconds > max) {
    add('cloud-duration');
  }
  if (ask.aspectRatio != null && !isHappyWanAspectRatio(ask.aspectRatio)) add('cloud-ratio');
  if (ask.fps != null && ask.fps !== HAPPYWAN.fps) add('cloud-fps');
  if (typeof ask.prompt === 'string' && ask.prompt.trim() === '') add('cloud-prompt-empty');
  if ((ask.prompt ?? '').length > HAPPYWAN.maxPromptChars) add('cloud-prompt');
  if (frames && refs > 0) add('cloud-frames-and-refs');
  // Both sellers document a first frame, or a first and a last one. A refusal of anything else may be billed.
  if (ask.lastFrame && !ask.firstFrame) add('cloud-last-frame-alone');
  if (refs > HAPPYWAN.maxReferenceImages) add('cloud-refs-max');
  const images = ask.images ?? [];
  if (images.some(({ width, height }) => Math.min(width, height) < HAPPYWAN.minImageSide)) {
    add('cloud-image-size');
  }
  if (images.some(({ width, height }) => isTooLongForHappyWan(width, height))) add('cloud-image-ratio');
  if (ask.negativePrompt?.trim()) add('cloud-negative', 'warn');
  if (ask.seedAsked) add('cloud-seed', 'warn');
  if (frames && ask.aspectRatio != null && ask.aspectRatio !== HAPPYWAN.defaultAspectRatio) {
    add('cloud-frame-ratio', 'warn');
  }
  return out;
}

// ---- reject tags → positive instructions (spec 3.2) ---------------------------------------------

export type RejectTag =
  | 'tears'
  | 'particles'
  | 'extraPeople'
  | 'faceDrift'
  | 'newPerson'
  | 'darkening'
  | 'cartoonHair'
  | 'weakMotion'
  | 'other';

export interface RejectTagInfo {
  id: RejectTag;
  labelKey: string;
  labelRu: string;
  /** Positive English instruction for the reshoot; empty for 'other'. */
  instruction: string;
  /** The same for a clip with cuts: true for each of its shots, also for a view from outside that shows no people. */
  instructionWithCuts: string;
}

export const REJECT_TAGS: readonly RejectTagInfo[] = [
  {
    id: 'tears',
    labelKey: 'studio.reject.tears',
    labelRu: 'Слёзы/жидкость как пятно',
    instruction: 'Her cheeks stay clean and dry; clear tears only brim on the lower lids.',
    instructionWithCuts:
      'In every shot of a face the cheeks stay clean and dry; clear tears only brim on the lower lids.',
  },
  {
    id: 'particles',
    labelKey: 'studio.reject.particles',
    labelRu: 'Частицы/снег',
    instruction: 'The air is clear and still; the face and the frame stay clean.',
    instructionWithCuts:
      'The air of every shot holds only the weather that the text describes; the picture stays clean.',
  },
  {
    id: 'extraPeople',
    labelKey: 'studio.reject.extraPeople',
    labelRu: 'Чужие руки/люди в кадре',
    instruction: 'Only the people of the first frame are in the shot; the edges of the frame stay empty.',
    instructionWithCuts:
      'Every shot shows only what its own description names; the edges of the frame stay empty.',
  },
  {
    id: 'faceDrift',
    labelKey: 'studio.reject.faceDrift',
    labelRu: 'Лицо поплыло',
    instruction: 'The face keeps exactly the features of the first frame and stays steady and sharp.',
    instructionWithCuts:
      'Each face keeps exactly the same features in every shot that shows it and stays steady and sharp.',
  },
  {
    id: 'newPerson',
    labelKey: 'studio.reject.newPerson',
    labelRu: 'Новый человек',
    instruction: 'The same person stays in the frame from the first to the last frame, with the same face.',
    instructionWithCuts:
      'Each person stays the same after every cut, with the same face, hair and clothes wherever they are seen.',
  },
  {
    id: 'darkening',
    labelKey: 'studio.reject.darkening',
    labelRu: 'Кадр темнеет',
    instruction: 'The light and the exposure stay constant from the first to the last frame.',
    instructionWithCuts:
      'The light and the exposure stay constant within every shot and match after every cut.',
  },
  {
    id: 'cartoonHair',
    labelKey: 'studio.reject.cartoonHair',
    labelRu: 'Мультяшные волосы',
    instruction: 'The hair is real and fine, with individual strands and a natural sheen.',
    instructionWithCuts:
      'In every shot of a person the hair is real and fine, with individual strands and a natural sheen.',
  },
  {
    id: 'weakMotion',
    labelKey: 'studio.reject.weakMotion',
    labelRu: 'Слабое движение',
    instruction: 'The movement is clear, continuous and natural through the whole shot.',
    instructionWithCuts: 'The movement in every shot is clear, continuous and natural from cut to cut.',
  },
  {
    id: 'other',
    labelKey: 'studio.reject.other',
    labelRu: 'Другое',
    instruction: '',
    instructionWithCuts: '',
  },
];

/**
 * Positive English instruction text for a reshoot, one sentence per tag, in the order given, without repeats. `hasCuts`: the
 * clip has several shots, so nothing may be said "from the first to the last frame".
 */
export function rejectTagToInstruction(
  tags: readonly string[],
  { hasCuts = false }: { hasCuts?: boolean } = {},
): string {
  return [...new Set(tags)]
    .map((tag) => REJECT_TAGS.find(({ id }) => id === tag))
    .map((info) => (hasCuts ? info?.instructionWithCuts : info?.instruction))
    .filter(Boolean)
    .join(' ');
}

/** The longest wish of his own for a new take: it has to fit into the instruction of a shot with every reason chosen. */
export const REJECT_NOTE_MAX = 500;
const NOTE_START = 'Most important in this new take: ';
/** His own words about a take that is made again, on one line, as the model gets them. */
export function rejectNoteToInstruction(note: string): string {
  const words = note.replace(/\s+/gu, ' ').trim();
  return words && `${NOTE_START}${words}`;
}
/** The wish of an earlier take, taken off again. It is always the end of what was sent. */
export function splitRejectNote(sent: string): { prompt: string; note: string } {
  const at = sent.lastIndexOf(` ${NOTE_START}`);
  const note = at < 0 ? '' : sent.slice(at + NOTE_START.length + 1).trim();
  return note && !note.includes('\n') ? { prompt: sent.slice(0, at), note } : { prompt: sent, note: '' };
}
