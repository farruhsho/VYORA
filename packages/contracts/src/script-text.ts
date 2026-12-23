/**
 * A script as plain text, the way a person types or pastes it, and as the `Screenplay` that is stored. Pure functions,
 * shared by the script editor, the board and the command that loads a script file.
 *
 *     ИНТ. БАССЕЙН — НОЧЬ
 *     Вода стоит без движения.
 *
 *     КАЙ: Ты сказала им, что я утонул?
 *
 *     ШОТ 07 · 5 с · крупный · Кай выходит из воды
 *     Держится левой рукой за бортик, вода стекает по лицу.
 *     ПРОМПТ: Vertical 9:16 cinematic photoreal scene …
 *
 * A heading starts a scene. «ИМЯ: текст» is a line of dialogue. «ШОТ <number>» (or «КАДР») starts a shot: its length, framing and title
 * stand in the same line, its description below, and the text for the video model after «ПРОМПТ:». A blank line ends a shot.
 * Everything else is action. The schema has no block for a shot, so it is stored as an ACTION block with these words.
 */
import type { Screenplay } from './studio';
import type { StudioFraming } from './video-studio';

/** Longest text of one block (`ScriptBlockSchema`). A shot is one block and is never cut in two. */
export const MAX_BLOCK_CHARS = 4000;
const DEFAULT_SHOT_MS = 5000;

/** «INT. ROOF — NIGHT», «ИНТ. КРЫША — НОЧЬ», «NAT/EXT …». */
const HEADING =
  /^(INT\.?\/EXT|EXT\.?\/INT|INT|EXT|ИНТ\.?\/НАТ|НАТ\.?\/ИНТ|ИНТ|НАТ)\.?\s+(.+?)(?:\s+[—–-]\s+(.+))?$/i;
/** «LENA: text» — a speaker written in capitals. */
const DIALOGUE = /^([A-ZА-ЯЁ][A-ZА-ЯЁ0-9 .'-]{0,59}):\s+(.+)$/u;
/** «ШОТ 07 · 5 с · крупный · title», in capitals, so that a sentence about a frame stays action. */
const SHOT = /^(?:ШОТ|КАДР|SHOT)\s+(\d{1,3})(?=$|[\s·|.,:])\s*[·|.,:]?\s*(.*)$/u;
const PROMPT = /^(?:ПРОМПТ|PROMPT):\s*(.*)$/u;

type Setting = Screenplay['scenes'][number]['heading']['setting'];
type Block = Screenplay['scenes'][number]['blocks'][number];

export interface TextScene {
  id: string;
  heading: { setting: Setting; locationId: null; locationName: string; timeOfDay: string };
  /** Only for a scene with shots: the sum of their lengths. */
  estimatedDurationSec?: number;
  blocks: (
    | { id: string; type: 'ACTION'; text: string }
    | { id: string; type: 'DIALOGUE'; characterId: null; speaker: string; text: string }
  )[];
}

const settingOf = (word: string): Setting => {
  const upper = word.toUpperCase();
  if (upper.includes('/')) return 'INT_EXT';
  return upper.startsWith('EXT') || upper.startsWith('НАТ') ? 'EXT' : 'INT';
};

const clip = (value: string, max: number) => (value.length > max ? value.slice(0, max) : value);

/** The text as a screenplay. Text before the first heading goes into a first scene named by `untitled`. */
export function screenplayFromText(text: string, untitled: (n: number) => string): { scenes: TextScene[] } {
  const scenes: TextScene[] = [];
  let action: string[] = [];
  let shot: string[] | null = null;
  let blockNo = 0;
  const current = (): TextScene => {
    if (scenes.length === 0) {
      scenes.push({
        id: 's1',
        heading: { setting: 'INT', locationId: null, locationName: clip(untitled(1), 120), timeOfDay: '-' },
        blocks: [],
      });
    }
    return scenes[scenes.length - 1]!;
  };
  const add = (body: string) => {
    blockNo += 1;
    current().blocks.push({ id: `b${blockNo}`, type: 'ACTION', text: body });
  };
  const flush = () => {
    if (shot) {
      // Kept whole even when it is too long: the editor says so, and half a prompt is worse than none.
      add(shot.join('\n'));
      shot = null;
    }
    const body = action.join(' ').trim();
    action = [];
    for (let at = 0; at < body.length; at += MAX_BLOCK_CHARS) add(body.slice(at, at + MAX_BLOCK_CHARS));
  };
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) {
      flush();
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading && !(shot && shot.some((own) => PROMPT.test(own)))) {
      flush();
      scenes.push({
        id: `s${scenes.length + 1}`,
        heading: {
          setting: settingOf(heading[1]!),
          locationId: null,
          locationName: clip(heading[2]!.trim(), 120),
          timeOfDay: clip((heading[3] ?? '-').trim() || '-', 32),
        },
        blocks: [],
      });
      continue;
    }
    if (SHOT.test(line)) {
      flush();
      shot = [line];
      continue;
    }
    if (shot) {
      shot.push(line);
      continue;
    }
    const dialogue = DIALOGUE.exec(line);
    if (dialogue) {
      flush();
      blockNo += 1;
      current().blocks.push({
        id: `b${blockNo}`,
        type: 'DIALOGUE',
        characterId: null,
        speaker: dialogue[1]!.trim(),
        text: clip(dialogue[2]!.trim(), MAX_BLOCK_CHARS),
      });
      continue;
    }
    action.push(line);
  }
  flush();
  for (const scene of scenes) {
    const ms = shotsOfBlocks(scene.blocks).reduce((sum, { durationMs }) => sum + durationMs, 0);
    if (ms > 0) scene.estimatedDurationSec = Math.min(ms / 1000, 1800);
  }
  return { scenes };
}

const SETTING_TEXT: Record<Setting, { en: string; ru: string }> = {
  INT: { en: 'INT.', ru: 'ИНТ.' },
  EXT: { en: 'EXT.', ru: 'НАТ.' },
  INT_EXT: { en: 'INT./EXT.', ru: 'ИНТ./НАТ.' },
};

/** A stored screenplay as the editor shows it. Blocks the text cannot express are kept as their words. */
export function textFromScreenplay(
  content: {
    scenes: readonly {
      heading: { setting: Setting; locationName: string; timeOfDay: string };
      blocks: readonly { type: string; text?: string; speaker?: string }[];
    }[];
  },
  localeCode: string,
): string {
  const lang = localeCode === 'ru' ? 'ru' : 'en';
  return content.scenes
    .map((scene) => {
      const time =
        scene.heading.timeOfDay && scene.heading.timeOfDay !== '-' ? ` — ${scene.heading.timeOfDay}` : '';
      const heading = `${SETTING_TEXT[scene.heading.setting][lang]} ${scene.heading.locationName}${time}`;
      // A blank line between blocks, so two action blocks stay two blocks when the text is read back.
      const blocks = scene.blocks
        .map((block) =>
          block.type === 'DIALOGUE' ? `${block.speaker ?? ''}: ${block.text ?? ''}` : (block.text ?? ''),
        )
        .filter(Boolean);
      return [heading, blocks.join('\n\n')].filter(Boolean).join('\n');
    })
    .join('\n\n');
}

// ---- shots written in the script ------------------------------------------------------------------------

export interface ScriptShot {
  /** The number as it is written: «07». */
  label: string;
  title: string;
  description: string;
  durationMs: number;
  framing: StudioFraming | null;
  prompt: string;
}

const FRAMING_WORDS: readonly [RegExp, StudioFraming][] = [
  [/^(говорит|реплика|talking)$/iu, 'TALKING'],
  [/^(крупный|крупно|деталь|close-?up|detail|insert)$/iu, 'CLOSE_UP'],
  [/^(средний|medium)$/iu, 'MEDIUM'],
  [/^(общий|wide)$/iu, 'WIDE'],
];
const LENGTH = /^(\d{1,3}(?:[.,]\d+)?)\s*(?:с|сек|s|sec)\.?$/iu;

/** The shot of one block, or null when the block is not a shot. */
export function shotOfText(text: string): ScriptShot | null {
  const [first = '', ...rest] = text.split('\n');
  const head = SHOT.exec(first.trim());
  if (!head) return null;
  let durationMs = DEFAULT_SHOT_MS;
  let framing: StudioFraming | null = null;
  const title: string[] = [];
  for (const part of head[2]!.split(/\s*[·|]\s*/).filter(Boolean)) {
    const length = LENGTH.exec(part);
    const known = FRAMING_WORDS.find(([words]) => words.test(part));
    if (length) durationMs = Math.round(Number(length[1]!.replace(',', '.')) * 1000);
    else if (known && framing === null) framing = known[1];
    else title.push(part);
  }
  const at = rest.findIndex((line) => PROMPT.test(line));
  const own = at < 0 ? rest : rest.slice(0, at);
  const prompt = at < 0 ? [] : [PROMPT.exec(rest[at]!)![1]!, ...rest.slice(at + 1)];
  return {
    label: head[1]!,
    title: title.join(' · '),
    description: own.join('\n').trim(),
    durationMs: Math.min(Math.max(durationMs, 500), 600_000),
    framing,
    prompt: prompt.join('\n').trim(),
  };
}

const shotsOfBlocks = (blocks: readonly Pick<Block, 'type' | 'text'>[]): ScriptShot[] =>
  blocks.flatMap((block) => (block.type === 'ACTION' ? (shotOfText(block.text) ?? []) : []));

export interface ScriptScenePlan {
  sceneNumber: number;
  /** «БАССЕЙН — НОЧЬ», as the board writes the heading of a scene. */
  heading: string;
  /** The action of the scene without its shots. */
  description: string;
  /** The sum of its shots; null for a scene without shots. */
  durationMs: number | null;
  shots: ScriptShot[];
}

/** What the board makes of a script: its scenes in order, each with the shots written in it. */
export function scenesOfScript(content: Pick<Screenplay, 'scenes'>): ScriptScenePlan[] {
  return content.scenes.map(({ heading, blocks }, index) => {
    const shots = shotsOfBlocks(blocks);
    const time = heading.timeOfDay && heading.timeOfDay !== '-' ? [heading.timeOfDay] : [];
    return {
      sceneNumber: index + 1,
      heading: clip([heading.locationName, ...time].join(' — '), 300),
      description: blocks
        .flatMap((block) => (block.type === 'ACTION' && !shotOfText(block.text) ? [block.text] : []))
        .join('\n'),
      durationMs: shots.length > 0 ? shots.reduce((sum, shot) => sum + shot.durationMs, 0) : null,
      shots,
    };
  });
}

/** Numbers of the shots whose text does not fit into one block, so the script cannot be saved. */
export const shotsTooLong = (content: Pick<Screenplay, 'scenes'>): string[] =>
  content.scenes.flatMap(({ blocks }) =>
    blocks.flatMap((block) =>
      block.type === 'ACTION' && block.text.length > MAX_BLOCK_CHARS
        ? (shotOfText(block.text)?.label ?? [])
        : [],
    ),
  );
