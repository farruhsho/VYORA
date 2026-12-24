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
 * A heading starts a scene, with or without a number: «1. ИНТ. …», «Сцена 3. НАТ. …», «СЦЕНА 3. КРЫША. НОЧЬ». «ИМЯ: текст»
 * is a line of dialogue, and so is a name in capitals alone on its line, with or without a colon, with the speech below it.
 * «ШОТ <number>» (or «КАДР») starts a shot: its length, framing and title stand in the same line, its description below, and
 * the text for the video model after «ПРОМПТ:». A blank line ends a shot. The scene cards of the skill `detalnyy-scenariy` («СЦЕНА 03 |
 * 0:10–0:15 | 5 с» with «Действие:», «Реплика:» …) become shots of the same form. Everything else is action. The schema has
 * no block for a shot, so it is stored as an ACTION block with these words.
 *
 * `scriptOfDocument` prepares a whole file or pasted text for this, and `withShotsByRule` gives a script without written
 * shots its shots, by a fixed rule and without AI. `withoutShotsByRule` gives back the words of the author alone.
 */
import { isReply } from './captions';
import type { Screenplay } from './studio';
import type { StudioFraming } from './video-studio';

/** Longest text of one block (`ScriptBlockSchema`). A shot is one block and is never cut in two. */
export const MAX_BLOCK_CHARS = 4000;
const DEFAULT_SHOT_MS = 5000;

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
type Heading = TextScene['heading'];

/** Cut without a space at the end: the schema trims it, and the stored text would differ from this one. */
const clip = (value: string, max: number) => (value.length > max ? value.slice(0, max).trimEnd() : value);
const isRussian = (text: string) => /[а-яё]/iu.test(text);
const isCapital = (line: string) => line === line.toUpperCase();

// ---- the marks of a line --------------------------------------------------------------------------------

const SETTING = String.raw`INT\.?\s?/\s?EXT|EXT\.?\s?/\s?INT|INT|EXT|ИНТ\.?\s?/\s?НАТ|НАТ\.?\s?/\s?ИНТ|ИНТ|НАТ`;
/** «3.», «1-3», «Сцена 3.», «№ 3)». The number is not kept: scenes are counted by their place. */
const SCENE_NUMBER = String.raw`(?:(?:СЦЕНА|SCENE)\s+)?(?:№\s*)?\d{1,3}(?:\s?[-–./]\s?\d{1,3})?[A-ZА-ЯЁ]?\s*[.):|—–-]?\s*`;
/** «INT. ROOF — NIGHT», «ИНТ. КРЫША — НОЧЬ», «NAT/EXT …». */
const HEADING = new RegExp(String.raw`^(?:${SCENE_NUMBER})?(${SETTING})(?:(\.)\s*|\s+)(\S.*)$`, 'iu');
/** The time of day, for a heading that writes it after a point or a comma: «ИНТ. КУХНЯ. НОЧЬ». */
const TIME_OF_DAY =
  /^(?:(?:ранн|поздн|early|late)\S*\s+)?(?:ночь|день|утро|вечер|рассвет|закат|сумерки|полдень|полночь|night|day|morning|evening|afternoon|dawn|dusk|sunset|sunrise|noon|midnight)(?![\p{L}])/iu;
/** «СЦЕНА 3», with what stands behind the number. */
const SCENE_LINE = /^(СЦЕНА|SCENE)\s+№?\s*(\d{1,3})(?=$|[\s.:|·•,()—–-])\s*([.:|·•,—–-]?)\s*(.*)$/iu;

const NAME = String.raw`[A-ZА-ЯЁ][A-ZА-ЯЁ0-9 .'’-]`;
/** «LENA: text», «КАЙ (тихо): …», «КАЙ, за кадром: …»: a speaker written in capitals. */
const DIALOGUE = new RegExp(
  String.raw`^(${NAME}{0,59}?)\s*(?:,\s*([a-zа-яё][^():]{0,40}))?(\([^()]{1,80}\))?:\s+(.+)$`,
  'u',
);
/** «Кай: …». Counts only when the same name speaks more than once: «Итог: они расходятся» is action. */
const SMALL_DIALOGUE =
  /^([A-ZА-ЯЁ][a-zа-яё]{1,20}(?:[ -][A-ZА-ЯЁ][a-zа-яё]{1,20}){0,2})\s*()(\([^()]{1,80}\))?:\s+(.+)$/u;
/** The same behind the end of a sentence: the lines of a paragraph are stored as one. */
const SMALL_SPEECH =
  /(?:^|[.!?…]["»”]?\s+)([A-ZА-ЯЁ][a-zа-яё]{1,20}(?:[ -][A-ZА-ЯЁ][a-zа-яё]{1,20}){0,2}\s*(?:\([^()]{1,80}\))?:\s+\S.*)$/u;
/** «КАЙ», «КАЙ (ЗК)» or «КАЙ:» alone on a line. */
const NAME_ALONE = new RegExp(String.raw`^(${NAME}{1,39}?)\s*(\([^()]{1,60}\))?\s*:?$`, 'u');
const PARENTHESES_ALONE = /^\([^()]{1,160}\)$/u;
/** Lines in capitals that are not a person. */
const NO_NAME =
  /^(?:КОНЕЦ|ЗТМ|ИЗ ЗТМ|В ЗТМ|ЗАТЕМНЕНИЕ|ФЛ[ЭЕ]Ш|СЕРИЯ|ЭПИЗОД|СЦЕНА|ЧАСТЬ|ГЛАВА|АКТ|ЧЕРЕЗ|ПОЗЖЕ|ТЕМ ВРЕМЕНЕМ|ДАЛЕЕ|СТОП|ВСТАВКА|ПАУЗА|ТИШИНА|НОЧЬ|ДЕНЬ|УТРО|ВЕЧЕР|CUT|FADE|THE END|END|LATER|EPISODE|SCENE|INSERT|MONTAGE|DISSOLVE|SMASH|PART|ACT)(?![A-ZА-ЯЁ])/u;

/** «ШОТ 07 · 5 с · крупный · title», in capitals, so that a sentence about a frame stays action. */
const SHOT = /^(?:ШОТ|КАДР|SHOT)(?:\s+|\s*№\s*)(\d{1,3})(?=$|[\s·•|.,:;—–-])\s*(.*)$/u;
/** The same in small letters, only with a mark behind the number: «Шот 07 · 5 с». */
const SMALL_SHOT = /^(?:шот|кадр|shot)(?:\s+|\s*№\s*)(\d{1,3})\s*(?=[·•|])(.*)$/iu;
/** Looks like the start of a shot and is none, so somebody has to look at it: «Шот 7. Кай выходит». */
const NEARLY_SHOT = /^(?:шот|кадр|shot)\s*№?\s*\d{1,3}\s*(?:$|[.,:;—–-])/iu;
const PROMPT = /^(?:ПРОМПТ|PROMPT)\s*:\s*(.*)$/iu;
/** «Промпт для студии, без картинок:» in a scene card. */
const CARD_PROMPT = /^(?:ПРОМПТ|PROMPT)(?![\p{L}])[^:]{0,60}:\s*(.*)$/iu;

/** `inPrompt`: the words of a prompt such as «Shot 2 | wide» start nothing. */
const shotLine = (line: string, inPrompt = false): RegExpExecArray | null =>
  SHOT.exec(line) ?? (inPrompt && /^shot/iu.test(line) ? null : SMALL_SHOT.exec(line));

type LabelKey =
  'why' | 'place' | 'light' | 'frame' | 'opening' | 'action' | 'line' | 'camera' | 'sound' | 'other';
/** The fields of a scene card. In a film script the same words are notes, never the name of a speaker. */
const LABELS: readonly [LabelKey, string][] = [
  ['why', 'зачем|цель|why|purpose'],
  ['place', 'место и свет|место|где|локация|place and light|place|location|setting'],
  ['light', 'свет|light|lighting'],
  ['frame', 'в кадре|in frame|in the frame'],
  ['opening', 'начало|start|opening|opening state'],
  ['action', 'действие|что происходит|action'],
  ['line', 'реплика|реплики|речь|line|dialogue|speech'],
  ['camera', 'камера|план|ракурс|camera'],
  ['sound', 'звук|sound|audio'],
  [
    'other',
    'конец|end|референсы|references|монтаж|editing|edit|запасной вариант|если не вышло|fallback|музыка|music|титр|титры|надпись|title|caption|костюм|костюмы|costume|реквизит|предметы|props',
  ],
];
const LABEL_KEYS = new Map(LABELS.flatMap(([key, words]) => words.split('|').map((word) => [word, key])));

interface Label {
  key: LabelKey;
  /** As it is written: «Место и свет». */
  name: string;
  text: string;
}
function labelOf(line: string): Label | null {
  const [, name = '', text = ''] = /^(\p{L}[\p{L} ]{1,24}?)\s*:\s*(.*)$/u.exec(line) ?? [];
  const key = LABEL_KEYS.get(name.toLowerCase());
  return key ? { key, name, text } : null;
}

/** «Реплика (Инга): …», «Реплика Инги: …», «Реплика 1: …», «Реплика за кадром: …» */
const LINE_LABEL =
  /^(реплик[аи]|речь|line|dialogue|speech)(?:\s*№?\s*\d{1,3}[.)]?)?(?:[\s,—–-]+([^\s:()«»"“”„][^:()«»"“”„.!?…]{0,39}))?\s*(?:\(([^()]{1,80})\))?\s*:\s*(.*)$/iu;
/** «(шёпотом)», «(За кадром)»: how somebody speaks, and not who. */
const isManner = (text: string): boolean =>
  /^\p{Ll}/u.test(text) ||
  /^(?:за|из|в|по|голос|ш[её]потом|тихо|громко|off|over|voice)(?!\p{L})/iu.test(text);

/** The same as «Реплика: Инга: …», for the lines of a shot or a card. */
function lineLabelOf(line: string): Label | null {
  const [, name, whose = '', aside = '', words = ''] = LINE_LABEL.exec(line) ?? [];
  const isOff = /^(?:за\s+кадром|off)(?!\p{L})/iu.test(whose);
  // «Речь о деньгах: …» is action.
  if (name === undefined || (whose !== '' && !isOff && !/^\p{Lu}/u.test(whose))) return null;
  const isWho = aside !== '' && !isManner(aside);
  // «Реплика Инги» gives no name that a prompt could use.
  const manner = [isOff && whose.trim(), !isWho && aside].filter(Boolean).join(', ');
  const text = [manner && `(${manner})`, isWho && `${aside}:`, words].filter(Boolean).join(' ');
  return { key: 'line', name, text };
}

type Field = Label | { key: null; name: ''; text: string };

/**
 * «КАЙ: Привет» without the word «Реплика» in front of it, in a card or below the line of a shot. After «КАЙ:» alone the next
 * line has the words.
 */
function spokenField(line: string, ru: boolean): Label | null {
  const isName = line.endsWith(':') && NAME_ALONE.test(line) && !NO_NAME.test(line);
  return isName || DIALOGUE.test(line) ? { key: 'line', name: ru ? 'Реплика' : 'Line', text: line } : null;
}
/** The words of «КАЙ:» have not come yet. */
const waitsForWords = (field: Field | undefined): boolean =>
  field?.key === 'line' && /:$/u.test(field.text) && NAME_ALONE.test(field.text);

/** Without the marks of a Markdown file: «- **Действие:** …», «### Сцена 03». The line of a code fence says nothing. */
const unmark = (line: string): string =>
  /^\s*```/u.test(line)
    ? ''
    : line
        .trim()
        .replace(/^(?:#{1,6}\s+|>\s*|[-*•]\s+)/u, '')
        .replace(/\*\*|__/gu, '')
        .trim();

const settingOf = (word: string): Setting => {
  const upper = word.toUpperCase();
  if (upper.includes('/')) return 'INT_EXT';
  return upper.startsWith('EXT') || upper.startsWith('НАТ') ? 'EXT' : 'INT';
};

/** As much as the time of day of a heading holds. */
const MAX_TIME_CHARS = 32;

/** The time of day stands behind the last dash: a place can have a dash of its own. */
function placeAndTime(text: string): Pick<Heading, 'locationName' | 'timeOfDay'> {
  const last = /^(.*\S)\s+[—–-]\s+(\S.*)$/u.exec(text);
  // Longer words are a part of the place, and would lose their end here.
  const dash = last && last[2]!.trim().length <= MAX_TIME_CHARS ? last : null;
  const point = dash ? null : /^(.*[^\s.,])[.,]\s*([^.,]+?)\.?$/u.exec(text);
  const [, place = text, time = '-'] = dash ?? (point && TIME_OF_DAY.test(point[2]!) ? point : []);
  return { locationName: clip(place.trim(), 120), timeOfDay: clip(time.trim(), MAX_TIME_CHARS) };
}

function readHeading(line: string): Heading | null {
  const found = HEADING.exec(line);
  if (found) {
    const [, word = '', point, rest = ''] = found;
    // «Нат смотрит вниз» is about a person. In small letters the word needs its point: «инт. крыша».
    if (point || word.includes('/') || isCapital(word))
      return { setting: settingOf(word), locationId: null, ...placeAndTime(rest) };
  }
  const scene = SCENE_LINE.exec(line);
  if (!scene) return null;
  const [, word = '', number = '', mark = '', rest = ''] = scene;
  const isTitle = line.length <= 80 && /^\p{Lu}/u.test(word) && /[.:|·•—–-]/u.test(mark);
  if (rest !== '' && !isCapital(line) && !isTitle) return null;
  return {
    setting: 'INT',
    locationId: null,
    ...(rest ? placeAndTime(rest) : { locationName: `${word} ${number}`, timeOfDay: '-' }),
  };
}

const nextWords = (lines: readonly string[], at: number): string => {
  for (let next = at + 1; next < lines.length; next += 1) {
    const line = unmark(lines[next]!);
    if (line) return line;
  }
  return '';
};

/**
 * The heading of the line. Inside a prompt only a line in capitals counts, because a prompt may speak of an «INT.» itself.
 * One in English, as the prompt is, also needs a shot below it.
 */
function headingAt(lines: readonly string[], at: number, inPrompt: boolean): Heading | null {
  const line = lines[at]!.trim();
  const heading = readHeading(line);
  if (!heading || !inPrompt) return heading;
  if (!isCapital(line)) return null;
  const isOurs = /(?<![\p{L}])(?:ИНТ|НАТ|СЦЕНА)(?![\p{L}])/u.test(line);
  return isOurs || shotLine(nextWords(lines, at)) ? heading : null;
}

// ---- the scene cards of the skill -------------------------------------------------------------------------

/** «0:10–0:15» */
const RANGE = /(\d{1,2}):(\d{2})\s*[-–—]\s*(\d{1,2}):(\d{2})/u;
const LENGTH = /^(\d{1,3}(?:[.,]\d+)?)\s*(?:с|c|сек(?:унд[аы]?)?|s|sec(?:ond)?s?)\.?$/iu;
const lengthMs = (text: string): number | null => {
  const [, digits] = LENGTH.exec(text.trim()) ?? [];
  return digits === undefined ? null : Math.round(Number(digits.replace(',', '.')) * 1000);
};
const inLimits = (ms: number) => Math.min(Math.max(ms, 500), 600_000);

interface CardHead {
  word: string;
  label: string;
  title: string;
  durationMs: number;
}
/** «СЦЕНА 03 | 0:10–0:15 | 5 с», or a scene number with the fields of a card below it. */
function cardHeadAt(lines: readonly string[], at: number, inPrompt = false): CardHead | null {
  const [, word = '', label = '', , rest = ''] = SCENE_LINE.exec(unmark(lines[at]!)) ?? [];
  if (!label) return null;
  const range = RANGE.exec(rest);
  const parts = rest
    .replace(RANGE, '')
    .split(/\s*[·•|()]\s*/u)
    .filter(Boolean);
  const length = parts.map(lengthMs).find((ms) => ms !== null) ?? null;
  const timed = range !== null || length !== null;
  // In a prompt «Scene 2 (0:03-0:06)» is a word to the video model.
  const hasFields = labelOf(nextWords(lines, at)) !== null;
  if (inPrompt ? !timed || (!isRussian(word) && !hasFields) : !timed && !hasFields) return null;
  if (!timed && readHeading(rest)) return null;
  const [from = 0, to = 0] = range
    ? [Number(range[1]) * 60 + Number(range[2]), Number(range[3]) * 60 + Number(range[4])]
    : [];
  return {
    word,
    label,
    title: parts.filter((part) => lengthMs(part) === null).join(', '),
    durationMs: inLimits(length ?? (to > from ? (to - from) * 1000 : DEFAULT_SHOT_MS)),
  };
}

interface Card extends CardHead {
  fields: Field[];
  /** Written by the author. Empty: it is put together by rule. */
  prompt: string[];
  /** The line behind the card. */
  end: number;
}
/** The card that starts here. A blank line ends it, unless one of its fields follows: a Markdown file has such lines. */
function cardAt(lines: readonly string[], at: number, inPrompt = false): Card | null {
  const head = cardHeadAt(lines, at, inPrompt);
  if (!head) return null;
  const card: Card = { ...head, fields: [], prompt: [], end: at + 1 };
  let gap = false;
  let promptOpen = false;
  for (let next = at + 1; next < lines.length; next += 1) {
    const line = unmark(lines[next]!);
    if (!line) {
      gap = true;
      if (card.prompt.length > 0) promptOpen = false;
      continue;
    }
    if (
      cardHeadAt(lines, next, promptOpen) ||
      shotLine(line, promptOpen) ||
      headingAt(lines, next, promptOpen)
    )
      break;
    const prompt = card.prompt.length === 0 ? CARD_PROMPT.exec(line) : null;
    // Behind a blank line only a named field belongs to the card.
    const label =
      labelOf(line) ?? lineLabelOf(line) ?? (gap ? null : spokenField(line, isRussian(card.word)));
    if (prompt) {
      promptOpen = true;
      if (prompt[1]) card.prompt.push(prompt[1]);
    } else if (promptOpen) card.prompt.push(line);
    else if (label) card.fields.push(label);
    else if (gap) break;
    else if (card.fields.length > 0) {
      const last = card.fields[card.fields.length - 1]!;
      last.text = `${last.text} ${line}`.trim();
    } else card.fields.push({ key: null, name: '', text: line });
    gap = false;
    card.end = next + 1;
  }
  return card;
}

const fieldOf = (fields: readonly { key: LabelKey | null; text: string }[], key: LabelKey): string =>
  fields.find((field) => field.key === key)?.text ?? '';

/** Where a card plays: «Место и свет: кабина у панели, холодный свет» is «КАБИНА У ПАНЕЛИ». */
function placeOfCard({ fields }: Card): Heading | null {
  const text = fieldOf(fields, 'place');
  const heading = readHeading(text);
  if (heading) return heading;
  const place = text.split(/[;,.(→]/u, 1)[0]!.trim();
  return place ? { setting: 'INT', locationId: null, ...placeAndTime(clip(place, 120).toUpperCase()) } : null;
}
/** «КАБИНА» and «КАБИНА У ПАНЕЛИ» are one place. */
const isSamePlace = (a: string, b: string) => a === b || a.startsWith(`${b} `) || b.startsWith(`${a} `);

const FRAMING_TEXT: Record<StudioFraming, { en: string; ru: string }> = {
  CLOSE_UP: { en: 'close-up', ru: 'крупный' },
  MEDIUM: { en: 'medium', ru: 'средний' },
  WIDE: { en: 'wide', ru: 'общий' },
  TALKING: { en: 'talking', ru: 'говорит' },
};
/** The first framing that a note about the camera names. */
function framingOf(camera: string): StudioFraming | null {
  const [, medium, close, wide] =
    /(средн|medium)|(крупн|детал|close|detail|insert)|(общ(?:ий|им|его)|дальн|wide)/iu.exec(camera) ?? [];
  return medium ? 'MEDIUM' : close ? 'CLOSE_UP' : wide ? 'WIDE' : null;
}

/** A shot as its block: the line of the shot, what a person reads, and the prompt. */
function textOfShot(shot: {
  ru: boolean;
  label: string;
  durationMs: number;
  framing: StudioFraming | null;
  title: string;
  description: readonly string[];
  prompt: string;
}): string {
  const lang = shot.ru ? 'ru' : 'en';
  const head = [
    `${shot.ru ? 'ШОТ' : 'SHOT'} ${shot.label}`,
    `${shot.durationMs / 1000} ${shot.ru ? 'с' : 's'}`,
    ...(shot.framing ? [FRAMING_TEXT[shot.framing][lang]] : []),
    ...(shot.title ? [shot.title] : []),
  ].join(' · ');
  return [head, ...shot.description, `${shot.ru ? 'ПРОМПТ' : 'PROMPT'}: ${shot.prompt}`].join('\n');
}

function textOfCard(card: Card, heading: Heading): string {
  const parts = partsOf(card.fields, heading);
  return textOfShot({
    ru: isRussian(card.word),
    label: card.label,
    durationMs: card.durationMs,
    framing: framingOf(parts.camera),
    title: titleOf(card.title || parts.action || parts.speeches[0]?.words || ''),
    description: card.fields.map(({ name, text }) => (name ? `${name}: ${text}` : text).trim()),
    prompt: card.prompt.length > 0 ? card.prompt.join('\n') : promptByRule(parts),
  });
}

// ---- a prompt put together by rule --------------------------------------------------------------------------

const RULE_OPENING = 'Vertical 9:16 cinematic photoreal scene.';
const RULE_CLOSING = 'Single continuous shot, no cuts. No subtitles, no on-screen text.';

interface Speech {
  /** Empty when the script does not say who speaks. */
  who: string;
  /** «тихо», «за кадром» */
  how: string;
  words: string;
}
interface PromptParts {
  setting: string;
  frame: string;
  opening: string;
  action: string;
  /** In the order in which they are said. */
  speeches: readonly Speech[];
  camera: string;
  audio: string;
}

/** One sentence in one line. An arrow between cause and effect is a comma for the video model. */
function sentence(text: string, max = 1200): string {
  const line = clip(
    text
      .replace(/\s*→\s*/gu, ', ')
      .replace(/\s+/gu, ' ')
      .trim(),
    max,
  );
  return line === '' || /[.!?…]["»”]?$/u.test(line) ? line : `${line}.`;
}

/** «(за кадром)», «(ЗК)», «(V.O.)» */
const OFF_SCREEN =
  /за\s+кадром|закадр\p{L}*|off[- ]?screen|(?<![\p{L}])(?:з\.?\s?к|v\.?\s?o|o\.?\s?s)\.?(?![\p{L}])/iu;
/** «(голос в трубке)», "(over the phone)": the speaker is at the other end. «(в трубку)» holds the phone and is in the picture. */
const THROUGH_A_PHONE =
  /(?<!\p{L})(?:голос\p{L}*\s+(?:(?:в|из)\s+(?:телефон|смартфон|трубк|динамик|наушник|раци)\p{L}*|по\s+(?:телефон|раци|громк)\p{L}*)|(?:в|из)\s+(?:телефон[еа]|смартфон[еа]|трубк[еи]|динамик[еа]|наушник(?:ах|ов|е|а)|рации)|по\s+громкой\s+связи|(?:voice\s+(?:on|from)|over|through|from)\s+the\s+(?:phone|speaker|receiver|radio|intercom))(?!\p{L})(?:\s+связи)?/iu;

function speechLine({ who, how, words }: Speech, index: number): string {
  const isRemote = THROUGH_A_PHONE.test(how);
  const isOff = isRemote || OFF_SCREEN.test(how);
  const manner = how
    .replace(THROUGH_A_PHONE, '')
    .replace(OFF_SCREEN, '')
    .replace(/\s*,(?:\s*,)+/gu, ',')
    .replace(/^[\s,;(]+|[\s,;.)]+$/gu, '')
    .trim();
  const name = who || (index === 0 ? 'The person in the frame' : 'the person in the frame');
  const said = clip(
    words
      .replace(/["“”„]/gu, "'")
      .replace(/\s+/gu, ' ')
      .trim(),
    500,
  );
  const lips = isOff
    ? 'All lips in the frame stay closed.'
    : who
      ? `Only ${who}'s lips move.`
      : 'All other lips stay closed.';
  return `${index === 0 ? '' : 'Then '}${name} speaks in ${isRussian(words) ? 'Russian' : 'English'}${isOff ? ', off screen' : ''}${isRemote ? ', through a phone' : ''}${manner ? ` (${manner})` : ''}: "${said}" ${lips}`;
}

/** The words of the script stay in their language; only the frame around them is English. */
function promptByRule(parts: PromptParts): string {
  const line = (name: string, text: string, max?: number) =>
    text ? [`${name}: ${sentence(text, max)}`] : [];
  return [
    RULE_OPENING,
    ...line('Setting', parts.setting, 300),
    ...line('In frame', parts.frame, 300),
    ...line('Opening state', parts.opening, 300),
    ...line('Action', parts.action),
    ...(parts.speeches.length > 0
      ? parts.speeches.map(speechLine)
      : ['Nobody speaks. All lips stay closed.']),
    ...line('Camera', parts.camera, 300),
    ...line('Audio', parts.audio, 300),
    RULE_CLOSING,
  ].join('\n');
}

/** True for a prompt that nobody wrote: a person should read it before the shot costs money. */
export const isPromptByRule = (prompt: string): boolean =>
  prompt.startsWith(`${RULE_OPENING}\n`) && prompt.endsWith(RULE_CLOSING);

const SETTING_WORDS: Record<Setting, string> = {
  INT: 'interior',
  EXT: 'exterior',
  INT_EXT: 'interior and exterior',
};
/** «interior, БАССЕЙН — НОЧЬ». Nothing for a scene that has only a number for a name. */
function settingText({
  setting,
  locationName,
  timeOfDay,
}: Pick<Heading, 'setting' | 'locationName' | 'timeOfDay'>) {
  if (/^(?:сцена|scene)\s+\d+$/iu.test(locationName)) return '';
  return `${SETTING_WORDS[setting]}, ${locationName}${timeOfDay && timeOfDay !== '-' ? ` — ${timeOfDay}` : ''}`;
}

const SILENT =
  /^(?:без\s+(?:слов|реплик\S*)|нет(?:\s+реплик\S*)?|молч\S*|тишина|no\s+(?:words|lines?|dialogue|speech)|silent|silence|none|[-—–])?\.?$/iu;
/** Only quotes around the whole speech go: «Ты "опоздал".» keeps its own. */
const unquoted = (text: string): string => {
  const words = text.trim().replace(/^[—–-]\s+/u, '');
  return /^[«"“„]\s*([^«»"“”„]+?)\s*[»"”“]\s*\.?$/u.exec(words)?.[1] ?? words;
};

/** «ТИМУР (громко): «Вытащите меня»», as it stands in the field «Реплика». */
function speechOf(text: string): Speech | null {
  const [, before = '', own = ''] = /^(?:\(([^()]{1,120})\)\s*)?(.*)$/su.exec(
    text.split(/\s+·\s+EN\s*:/u, 1)[0]!.trim(),
  )!;
  if (SILENT.test(own)) return null;
  const [, who = '', aside = '', how = '', words = own] =
    /^(\p{Lu}[\p{L}\d '’-]{0,59}?)\s*(?:,\s*([^():«"“]{1,60}?))?\s*(\([^()]{1,120}\))?\s*:\s*(.+)$/su.exec(
      own,
    ) ?? [];
  return { who, how: [before, aside, how].filter(Boolean).join(', '), words: unquoted(words) };
}

/** What a prompt needs, from the fields of a card or the described lines of a shot. */
function partsOf(
  fields: readonly { key: LabelKey | null; text: string }[],
  heading: Pick<Heading, 'setting' | 'locationName' | 'timeOfDay'>,
): PromptParts {
  const free = fields.filter(({ key }) => key === null).map(({ text }) => text);
  const place = [fieldOf(fields, 'place'), fieldOf(fields, 'light')].filter(Boolean).join('; ');
  return {
    setting: place || settingText(heading),
    frame: fieldOf(fields, 'frame'),
    opening: fieldOf(fields, 'opening'),
    action: fieldOf(fields, 'action') || free.join(' '),
    speeches: fields.flatMap(({ key, text }) => (key === 'line' ? (speechOf(text) ?? []) : [])),
    camera: fieldOf(fields, 'camera'),
    audio: fieldOf(fields, 'sound'),
  };
}

/** The first words of an action as the name of its shot. «·» and «|» would cut the line of a shot. */
function titleOf(text: string, max = 60): string {
  const first =
    /^.*?[^\s.!?…→](?=[.!?…]+(?:\s|$)|\s*→|$)/u.exec(text.replace(/\s+/gu, ' ').trim())?.[0] ?? '';
  const line = first.replace(/\s*[·•|]\s*/gu, ', ').trim();
  const title = line.length > max ? `${line.slice(0, max).replace(/[\s,;:—–-]+\S*$/u, '')}…` : line;
  return title.replace(/^\p{Ll}/u, (letter) => letter.toUpperCase());
}

// ---- text to screenplay and back ----------------------------------------------------------------------------

/** Word puts a whole paragraph into one line; a plain text file breaks a paragraph over several. */
function linesAreParagraphs(lines: readonly string[]): boolean {
  let pairs = 0;
  let closed = 0;
  let inShot = false;
  lines.forEach((raw, at) => {
    const line = raw.trim();
    if (!line) inShot = false;
    else if (shotLine(line) || cardHeadAt(lines, at)) inShot = true;
    if (!line || inShot || !lines[at + 1]?.trim()) return;
    if (readHeading(line) || NAME_ALONE.test(line) || PARENTHESES_ALONE.test(line)) return;
    pairs += 1;
    if (/[.!?…:;)\]»”"]$/u.test(line) || line.length > 120) closed += 1;
  });
  return pairs > 0 && closed / pairs >= 0.75;
}

/**
 * Names in small letters that speak more than once: «Кай: …». A shot repeats the words of its scene, so its lines are not
 * counted: with them a stored script would be read back as another one.
 */
function smallSpeakers(lines: readonly string[]): Set<string> {
  const count = new Map<string, number>();
  let inShot = false;
  for (const [at, raw] of lines.entries()) {
    const line = raw.trim();
    if (!line) inShot = false;
    else if (shotLine(line) || PROMPT.test(line) || cardHeadAt(lines, at)) inShot = true;
    if (inShot) continue;
    const [, name] = labelOf(line) ? [] : (DIALOGUE.exec(line) ?? SMALL_DIALOGUE.exec(line) ?? []);
    if (name) count.set(name.toUpperCase(), (count.get(name.toUpperCase()) ?? 0) + 1);
  }
  return new Set([...count].flatMap(([name, times]) => (times > 1 ? [name] : [])));
}

/** Somebody else, or a note: never the words of the name above. */
const startsLine = (line: string): boolean =>
  NAME_ALONE.test(line) || DIALOGUE.test(line) || labelOf(line) !== null;

interface Line {
  speaker: string;
  text: string;
  /** The line of the text behind it. */
  end: number;
}
/** A name in capitals alone on its line, with the speech below it, as a film script has it. */
function speechBelow(lines: readonly string[], at: number, onePerLine: boolean): Line | null {
  const [, name = '', aside] = NAME_ALONE.exec(lines[at]!.trim()) ?? [];
  if (!name || NO_NAME.test(name) || name.split(' ').length > 3 || LABEL_KEYS.has(name.toLowerCase()))
    return null;
  // «ЛЕЙЛА:» promises words, also when a blank line stands before them.
  const isPromised = lines[at]!.trim().endsWith(':');
  const how = aside ? [aside] : [];
  const speech: string[] = [];
  let isApart = false;
  let next = at + 1;
  for (; next < lines.length; next += 1) {
    const line = lines[next]!.trim();
    if (!line && isPromised && speech.length === 0) {
      isApart = true;
      continue;
    }
    if (!line || shotLine(line) || readHeading(line) || cardHeadAt(lines, next)) break;
    if (isApart && speech.length === 0 && (startsLine(line) || PROMPT.test(line))) break;
    if (speech.length === 0 && PARENTHESES_ALONE.test(line)) {
      how.push(line);
      continue;
    }
    const isNext = NAME_ALONE.test(line) && (line.endsWith(':') || Boolean(lines[next + 1]?.trim()));
    if (speech.length > 0 && (onePerLine || isNext)) break;
    speech.push(line);
  }
  if (speech.length === 0) return null;
  const words = speech.join(' ').replace(/^[—–-]\s+/u, '');
  return { speaker: name.trim(), text: [...how, words].join(' '), end: next };
}

const actionOf = (id: string, text: string) => ({ id, type: 'ACTION' as const, text });

/** The sum of its shots; a scene without shots has no length of its own. */
function withLength(scene: TextScene): TextScene {
  const ms = shotsOfBlocks(scene.blocks).reduce((sum, { durationMs }) => sum + durationMs, 0);
  return ms > 0 ? { ...scene, estimatedDurationSec: Math.min(ms / 1000, 1800) } : scene;
}

/** The text as a screenplay. Text before the first heading goes into a first scene named by `untitled`. */
export function screenplayFromText(text: string, untitled: (n: number) => string): { scenes: TextScene[] } {
  const lines = text.split(/\r?\n/);
  const onePerLine = linesAreParagraphs(lines);
  const speakers = smallSpeakers(lines);
  const scenes: TextScene[] = [];
  /** What opened the scene that is being filled. A card opens a new one when it plays in another place. */
  let openedBy = 'nothing' as 'nothing' | 'heading' | 'card';
  let action: string[] = [];
  let shot = null as string[] | null;
  let blockNo = 0;
  const open = (heading: Heading, by: typeof openedBy) => {
    openedBy = by;
    scenes.push({ id: `s${scenes.length + 1}`, heading, blocks: [] });
  };
  const nameless = (): Heading => ({
    setting: 'INT',
    locationId: null,
    locationName: clip(untitled(scenes.length + 1), 120),
    timeOfDay: '-',
  });
  const current = (): TextScene => {
    if (scenes.length === 0) open(nameless(), 'nothing');
    return scenes[scenes.length - 1]!;
  };
  const add = (body: string) => {
    blockNo += 1;
    current().blocks.push(actionOf(`b${blockNo}`, body));
  };
  const flush = () => {
    if (shot) {
      // Kept whole even when it is too long: the editor says so, and half a prompt is worse than none.
      add(shot.join('\n'));
      shot = null;
    }
    let body = action.join(' ').trim();
    action = [];
    while (body) {
      const part = clip(body, MAX_BLOCK_CHARS);
      add(part);
      body = body.slice(part.length).trim();
    }
  };
  for (let at = 0; at < lines.length; at += 1) {
    const line = lines[at]!.trim();
    if (!line) {
      flush();
      continue;
    }
    const inPrompt: boolean = shot?.some((own) => PROMPT.test(own)) ?? false;
    const card = cardAt(lines, at, inPrompt);
    if (card) {
      flush();
      const place = placeOfCard(card);
      const isElsewhere =
        openedBy === 'card' &&
        place !== null &&
        !isSamePlace(current().heading.locationName, place.locationName);
      if (openedBy === 'nothing' || isElsewhere) open(place ?? nameless(), 'card');
      add(textOfCard(card, current().heading));
      at = card.end - 1;
      continue;
    }
    const heading = headingAt(lines, at, inPrompt);
    if (heading) {
      flush();
      open(heading, 'heading');
      continue;
    }
    if (shotLine(line, inPrompt)) {
      flush();
      shot = [line];
      continue;
    }
    if (shot) {
      shot.push(line);
      continue;
    }
    if (PROMPT.test(line)) {
      flush();
      // A blank line stands between a shot and its prompt: they belong together.
      const last = scenes[scenes.length - 1]?.blocks.at(-1);
      if (last?.type === 'ACTION' && shotOfText(last.text)?.prompt === '') {
        scenes[scenes.length - 1]!.blocks.pop();
        blockNo -= 1;
        shot = [...last.text.split('\n').filter((own) => !PROMPT.test(own)), line];
      } else add(clip(line, MAX_BLOCK_CHARS));
      continue;
    }
    if (labelOf(line)?.text) {
      flush();
      add(clip(line, MAX_BLOCK_CHARS));
      continue;
    }
    const small = SMALL_DIALOGUE.exec(line);
    const inLine = DIALOGUE.exec(line) ?? (small && speakers.has(small[1]!.toUpperCase()) ? small : null);
    const spoken: Line | null = inLine
      ? {
          speaker: inLine[1]!.trim().toUpperCase(),
          text: [inLine[2] && `(${inLine[2].trim()})`, inLine[3], inLine[4]!.trim()]
            .filter(Boolean)
            .join(' '),
          end: at + 1,
        }
      : speechBelow(lines, at, onePerLine);
    if (spoken) {
      flush();
      blockNo += 1;
      current().blocks.push({
        id: `b${blockNo}`,
        type: 'DIALOGUE',
        characterId: null,
        speaker: spoken.speaker,
        text: clip(spoken.text, MAX_BLOCK_CHARS),
      });
      at = spoken.end - 1;
      continue;
    }
    // Kept at the start of a block, where `scriptRemarks` finds it.
    if (NEARLY_SHOT.test(line)) flush();
    action.push(line);
  }
  flush();
  return { scenes: scenes.map(withLength) };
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
  [/^(?:говорит|реплика|talking)$/iu, 'TALKING'],
  [/^(?:крупный(?: план)?|крупно|деталь|close-?up(?: shot)?|detail|insert)$/iu, 'CLOSE_UP'],
  [/^(?:средний(?: план)?|medium(?: shot)?)$/iu, 'MEDIUM'],
  [/^(?:общий(?: план)?|wide(?: shot)?)$/iu, 'WIDE'],
];
const framingWord = (part: string): StudioFraming | null =>
  FRAMING_WORDS.find(([words]) => words.test(part.trim()))?.[1] ?? null;

/** Length, framing and title of the line of a shot. */
function readShotLine(rest: string): Pick<ScriptShot, 'durationMs' | 'framing' | 'title'> {
  let durationMs = DEFAULT_SHOT_MS;
  let framing: StudioFraming | null = null;
  const line = rest.replace(/^[\s·•|.,:;—–-]+/u, '').trim();
  if (/[·•|]/u.test(line)) {
    const title: string[] = [];
    for (const part of line.split(/\s*[·•|]\s*/u).filter(Boolean)) {
      const length = lengthMs(part);
      const known: StudioFraming | null = framing === null ? framingWord(part) : null;
      if (length !== null) durationMs = length;
      else if (known) framing = known;
      else title.push(part);
    }
    return { durationMs: inLimits(durationMs), framing, title: title.join(' · ') };
  }
  // «ШОТ 01 — 8 с — крупный — Капля»: a title can have a dash or a comma of its own, so only the length and then the
  // framing are taken from its start.
  const take = (text: string): [string, string] => {
    const [all, first] = /^(.+?)(?:[,;]\s+|\s+[—–-]\s+|$)/u.exec(text) ?? ['', ''];
    return [first!, text.slice(all.length)];
  };
  const [first, behind] = take(line);
  const length = lengthMs(first);
  if (length === null) return { durationMs, framing, title: line };
  const [second, title] = take(behind);
  framing = framingWord(second);
  return { durationMs: inLimits(length), framing, title: framing ? title : behind };
}

/** The shot of one block, or null when the block is not a shot. */
export function shotOfText(text: string): ScriptShot | null {
  const [first = '', ...rest] = text.split('\n');
  const head = shotLine(first.trim());
  if (!head) return null;
  const at = rest.findIndex((line) => PROMPT.test(line));
  const own = at < 0 ? rest : rest.slice(0, at);
  const prompt = at < 0 ? [] : [PROMPT.exec(rest[at]!)![1]!, ...rest.slice(at + 1)];
  return {
    label: head[1]!,
    ...readShotLine(head[2]!),
    description: own.join('\n').trim(),
    prompt: prompt.join('\n').trim(),
  };
}

function shotsOfBlocks(blocks: readonly Pick<Block, 'type' | 'text'>[]): ScriptShot[] {
  return blocks.flatMap((block) => (block.type === 'ACTION' ? (shotOfText(block.text) ?? []) : []));
}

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

// ---- shots by rule ------------------------------------------------------------------------------------------

/** One paragraph of action and the line that follows it. */
interface Beat {
  action: string;
  speech: Speech | null;
  camera: string;
  audio: string;
  /** Titles, music and other notes for the edit: a person reads them, the video model does not. */
  notes: string[];
}

function beatsOf({ blocks }: Pick<TextScene, 'blocks'>): Beat[] {
  const beats: Beat[] = [];
  let open: Beat | null = null;
  const start = (): Beat => {
    const beat: Beat = { action: '', speech: null, camera: '', audio: '', notes: [] };
    beats.push(beat);
    return beat;
  };
  const both = (a: string, b: string) => [a, b].filter(Boolean).join(' ');
  for (const block of blocks) {
    if (block.type === 'DIALOGUE') {
      if (!open || open.speech) open = start();
      const [, how = '', words = ''] = /^((?:\([^()]*\)\s*)*)(.*)$/su.exec(block.text) ?? [];
      open.speech = {
        who: block.speaker,
        how: how
          .replace(/\)\s*\(/gu, ', ')
          .replace(/[()]/gu, '')
          .trim(),
        words: unquoted(words),
      };
      continue;
    }
    // «ЗТМ», «КОНЕЦ СЕРИИ»: a cut is made in the edit, nobody films it.
    const isCut = block.text.length <= 60 && isCapital(block.text) && NO_NAME.test(block.text);
    if (isCut || PROMPT.test(block.text)) continue;
    const label = labelOf(block.text);
    const isNote = label !== null && label.key !== 'action';
    if (isNote) {
      open ??= start();
      if (label.key === 'camera') open.camera = both(open.camera, label.text);
      else if (label.key === 'sound') open.audio = both(open.audio, label.text);
      else open.notes.push(block.text);
      continue;
    }
    if (!open || open.action || open.speech) open = start();
    open.action = label ? label.text : block.text;
  }
  return beats.filter(({ action, speech }) => action || speech);
}

/** The described lines of a shot as fields. */
function fieldsOf(lines: readonly string[], ru: boolean): Field[] {
  const fields: Field[] = [];
  for (const line of lines) {
    const own = labelOf(line) ?? lineLabelOf(line) ?? spokenField(line, ru);
    const last = fields.at(-1);
    if (!own && last && waitsForWords(last)) last.text += ` ${line}`;
    else fields.push(own ?? { key: null, name: '', text: line });
  }
  return fields;
}

/**
 * What the description of a shot has behind «Реплика:», and its lines «КАЙ: …», in their order and as they are written: with
 * names and directions. `speechesOf` of captions.ts takes the words out of them. Below a line the talk goes on until the
 * next label: «Глеб: «Это я.»» and «— Это я.» are lines there, although a name in small letters is none elsewhere.
 */
export function spokenFieldsOf(description: string): string[] {
  const lines = description
    .split('\n')
    .map((line) => line.trim())
    // «— Это я.» is spoken, «- Звук: плеск» is a label.
    .map((line) => (labelOf(unmark(line)) ? unmark(line) : line))
    .filter((line) => line !== '' && !PROMPT.test(line) && !shotLine(line) && !readHeading(line));
  const spoken: string[] = [];
  let isTalk = false as boolean;
  /** The line before this one was spoken. */
  let isNext = false as boolean;
  for (const { key, text } of fieldsOf(lines, true)) {
    const last = spoken.at(-1) ?? '';
    const isBelow = key === null && isTalk;
    const isLine = key === 'line' || (isBelow && !isOpenLine(last) && isReply(text));
    const isSame = isBelow && !isLine && (isOpenLine(last) || goesOn(text, last, isNext));
    if (isLine) spoken.push(text);
    else if (isSame) spoken.push(`${spoken.pop()!} ${text}`.trim());
    isNext = isLine || isSame;
    if (key !== null) isTalk = isLine;
  }
  return spoken;
}

/** «Реплика:» or «Инга:» with the words in the next line, or a quote that goes on there. */
const isOpenLine = (line: string): boolean =>
  /^$|:$/u.test(line) || (line.match(/«/gu)?.length ?? 0) > (line.match(/»/gu)?.length ?? 0);
/** Another quote or a direction of the same speaker, or the rest of his sentence. */
const goesOn = (line: string, last: string, isNext: boolean): boolean =>
  /^[«"“„([]|^(?:после\s+)?пауз[аы](?!\p{L})[^«"“„]*[«"“„]/iu.test(line) ||
  (isNext && /^\p{Ll}/u.test(line) && !/[.!?…»"”)\]]$/u.test(last));

/** A shot without a prompt that says what happens gets its prompt from these words. */
function withPrompt(text: string, heading: Heading): string {
  const shot = shotOfText(text);
  if (!shot || shot.prompt) return text;
  const lines = text.split('\n').filter((line) => !PROMPT.test(line));
  const ru = isRussian(lines[0]!);
  const parts = partsOf(fieldsOf(lines.slice(1), ru), heading);
  const isSilent = parts.speeches.length === 0;
  const action = parts.action || (isSilent ? shot.title : '');
  if (!action && isSilent) return text;
  return [...lines, `${ru ? 'ПРОМПТ' : 'PROMPT'}: ${promptByRule({ ...parts, action })}`].join('\n');
}

/**
 * Shots for a script that has none, by rule and without AI: one paragraph of action with the line that follows it is one
 * shot of 5 seconds, and its prompt is put together from the text (`isPromptByRule`). The words of the script stay where
 * they are, and the shots of a scene stand behind them. In a script with shots of its own nothing is added but the prompts
 * that are missing.
 */
export function withShotsByRule(content: { scenes: readonly TextScene[] }): { scenes: TextScene[] } {
  const hasShots = content.scenes.some(({ blocks }) => shotsOfBlocks(blocks).length > 0);
  let shotNo = 0;
  let blockNo = 0;
  const shotOf = ({ action, speech, camera, audio, notes }: Beat, heading: Heading): string => {
    shotNo += 1;
    return textOfShot({
      ru: isRussian(`${action}${speech?.words ?? ''}`),
      label: String(shotNo).padStart(2, '0'),
      durationMs: DEFAULT_SHOT_MS,
      framing: framingOf(camera),
      title: titleOf(action || `${speech!.who}: ${speech!.words}`),
      description: [
        ...(action ? [clip(action, 900)] : []),
        ...(speech
          ? [`${speech.who}${speech.how ? ` (${speech.how})` : ''}: ${clip(speech.words, 500)}`]
          : []),
        ...notes.map((note) => clip(note, 200)).slice(0, 3),
      ],
      prompt: promptByRule({
        setting: settingText(heading),
        frame: '',
        opening: '',
        action,
        speeches: speech ? [speech] : [],
        camera,
        audio,
      }),
    });
  };
  return {
    scenes: content.scenes.map((scene) => {
      const blocks: TextScene['blocks'] = hasShots
        ? scene.blocks.map((block) =>
            block.type === 'ACTION' ? { ...block, text: withPrompt(block.text, scene.heading) } : block,
          )
        : [...scene.blocks, ...beatsOf(scene).map((beat) => actionOf('', shotOf(beat, scene.heading)))];
      // Counted anew, so that the text of this script is read back to exactly the same.
      return withLength({
        ...scene,
        blocks: blocks.map((block) => ({ ...block, id: `b${(blockNo += 1)}` })),
      });
    }),
  };
}

/**
 * A stored script as its author wrote it: without the shots, or only without the prompts, that `withShotsByRule` put together
 * from his words. The editor shows this and has them made anew on saving, so a corrected line reaches its shot. What a person
 * changed in them is his own text: it stays.
 */
export function withoutShotsByRule(content: Pick<Screenplay, 'scenes'>): Pick<Screenplay, 'scenes'> {
  const each = (change: (block: Block & { type: 'ACTION' }, heading: Heading) => Block[]) => ({
    scenes: content.scenes.map((scene) => ({
      ...scene,
      blocks: scene.blocks.flatMap((block) =>
        block.type === 'ACTION' && isPromptByRule(shotOfText(block.text)?.prompt ?? '')
          ? change(block, { ...scene.heading, locationId: null })
          : [block],
      ),
    })),
  });
  const words = (own: Pick<Screenplay, 'scenes'>) => textFromScreenplay(own, 'ru');
  const madeAgain = (own: Pick<Screenplay, 'scenes'>) =>
    words(withShotsByRule(screenplayFromText(words(own), (n) => `Сцена ${n}`)));
  const withoutShots = each(() => []);
  const withoutPrompts = each((block, heading) => {
    const lines = block.text.split('\n');
    const text = lines
      .slice(
        0,
        lines.findIndex((line) => PROMPT.test(line)),
      )
      .join('\n');
    return [withPrompt(text, heading) === block.text ? { ...block, text } : block];
  });
  // Only what comes back exactly the same may be left out.
  return [withoutShots, withoutPrompts].find((own) => madeAgain(own) === words(content)) ?? content;
}

/** What the board makes of an approved script. One without written shots gets them by rule. */
export function boardOfScript(content: Pick<Screenplay, 'scenes'>): {
  scenes: ScriptScenePlan[];
  byRule: boolean;
} {
  const scenes = scenesOfScript(content);
  if (scenes.some(({ shots }) => shots.length > 0)) return { scenes, byRule: false };
  const text = textFromScreenplay(content, 'ru');
  return {
    scenes: scenesOfScript(withShotsByRule(screenplayFromText(text, (n) => `Сцена ${n}`))),
    byRule: true,
  };
}

/** A scene of the script as `createScene` stores it. */
export const boardSceneOf = ({ sceneNumber, heading, description, durationMs }: ScriptScenePlan) => ({
  sceneNumber,
  heading,
  visualStyle: clip(description, 1000).trim() || null,
  durationTargetMs: durationMs,
});

/** A shot of the script as `createShot` stores it. Its prompt is saved on its own. */
export const boardShotOf = ({ label, title, description, durationMs, framing }: ScriptShot) => ({
  durationMs,
  description:
    clip([[label, title].filter(Boolean).join(' · '), description].filter(Boolean).join('\n'), 2000).trim() ||
    null,
  framing,
});

// ---- checks ---------------------------------------------------------------------------------------------------

/** Numbers of the shots whose text does not fit into one block, so the script cannot be saved. */
export const shotsTooLong = (content: Pick<Screenplay, 'scenes'>): string[] =>
  content.scenes.flatMap(({ blocks }) =>
    blocks.flatMap((block) =>
      block.type === 'ACTION' && block.text.length > MAX_BLOCK_CHARS
        ? (shotOfText(block.text)?.label ?? [])
        : [],
    ),
  );

export interface ScriptRemark {
  /**
   * NO_PROMPT: the shot has no «ПРОМПТ:». LOST_MARK: a line that looks like a shot or a prompt and was read as something
   * else. TEXT_BEHIND: words follow the prompt of the shot after a blank line, so they are not a part of it. MAYBE_SPEECH:
   * «Кай: да», a name in small letters that speaks once. It was read as action, and in the shot nobody speaks.
   */
  kind: 'NO_PROMPT' | 'LOST_MARK' | 'TEXT_BEHIND' | 'MAYBE_SPEECH';
  /** The number of the shot, or the line itself. */
  what: string;
}

/**
 * What a person should look at before the script is frozen. None of it stops a script: a line of dialogue may stand behind a
 * shot, and a shot may wait for its prompt.
 */
export function scriptRemarks(content: Pick<Screenplay, 'scenes'>): ScriptRemark[] {
  const out: ScriptRemark[] = [];
  const maybeSpoken = (line: string) => {
    const label = labelOf(line);
    // «Реплика: Кай: да» is read as speech, and «Камера: …» is a note.
    if (label && label.key !== 'action') return;
    const [, words = ''] = SMALL_SPEECH.exec(label?.text ?? line) ?? [];
    const what = clip(words, 80);
    // A shot by rule repeats the words of its scene: once is enough.
    if (what && !labelOf(words) && !out.some((own) => own.kind === 'MAYBE_SPEECH' && own.what === what))
      out.push({ kind: 'MAYBE_SPEECH', what });
  };
  for (const { blocks } of content.scenes) {
    blocks.forEach((block, index) => {
      if (block.type === 'DIALOGUE') {
        if (/^(?:ПРОМПТ|PROMPT)$/iu.test(block.speaker))
          out.push({ kind: 'LOST_MARK', what: clip(`${block.speaker}: ${block.text}`, 80) });
        return;
      }
      const shot = block.type === 'ACTION' ? shotOfText(block.text) : null;
      const lines = shot ? block.text.split('\n').slice(1) : [block.text];
      for (const line of lines)
        if ((!shotLine(line) && NEARLY_SHOT.test(line)) || (!shot && PROMPT.test(line)))
          out.push({ kind: 'LOST_MARK', what: clip(line, 80) });
      if (block.type === 'ACTION')
        (shot ? shot.description : block.text)
          .split('\n')
          .filter((line) => !shot || !lineLabelOf(line))
          .forEach(maybeSpoken);
      if (!shot) return;
      if (!shot.prompt) {
        out.push({ kind: 'NO_PROMPT', what: shot.label });
        return;
      }
      const next = blocks[index + 1];
      if (next && !(next.type === 'ACTION' && shotOfText(next.text)))
        out.push({ kind: 'TEXT_BEHIND', what: shot.label });
    });
  }
  return out;
}

// ---- a whole document -----------------------------------------------------------------------------------------

export interface ScriptDocument {
  /** The text for `screenplayFromText`. */
  text: string;
  /** From the lines before the first scene. */
  title: string | null;
  logline: string | null;
  /** Lines that belong to no scene: a title page, descriptions of heroes, a check list. Shown, never dropped in silence. */
  leftOut: string[];
}

const startsAt = (lines: readonly string[], at: number): boolean =>
  readHeading(lines[at]!) !== null || shotLine(lines[at]!) !== null || cardHeadAt(lines, at) !== null;

/** A Markdown file or a text from Word as plain lines. */
function plainLines(raw: string): string[] {
  return raw
    .replace(/^\uFEFF/u, '')
    .replace(/[\u200B-\u200D\u2060\u00AD]/gu, '')
    .replace(/[\u00A0\u202F\t]/gu, ' ')
    .split(/\r\n|[\r\n\u000B\u2028\u2029]/u)
    .map((own) => {
      const line = own.trim();
      if (/^```/u.test(line) || /^(?:[-*_]\s?){3,}$/u.test(line)) return '';
      const cells = /^\|(.+)\|$/u
        .exec(line)?.[1]
        ?.split('|')
        .map((cell) => cell.trim());
      if (cells?.every((cell) => /^:?-+:?$/u.test(cell))) return '';
      const row = cells?.length === 2 && labelOf(`${cells[0]}:`) ? cells.join(': ') : cells?.join(' | ');
      return (row ?? line)
        .replace(/^(?:#{1,6}\s+|>\s?)/u, '')
        .replace(/\*\*|__/gu, '')
        .replace(/\*([^\s*][^*]*)\*/gu, '$1')
        .trim();
    });
}

/** Paragraphs that stand on lines of their own get a blank line between them, as the parser wants it. */
function spaced(lines: readonly string[]): string[] {
  const out: string[] = [];
  let inShot = false;
  for (let at = 0; at < lines.length; at += 1) {
    const line = lines[at]!;
    const card = cardAt(lines, at);
    if (card) {
      out.push('', ...lines.slice(at, card.end), '');
      at = card.end - 1;
      inShot = false;
      continue;
    }
    if (shotLine(line)) {
      out.push('');
      inShot = true;
    } else if (!line || readHeading(line)) inShot = false;
    out.push(line);
    const waits =
      inShot ||
      readHeading(line) !== null ||
      PARENTHESES_ALONE.test(line) ||
      (NAME_ALONE.test(line) && !NO_NAME.test(line));
    if (!waits) out.push('');
  }
  return out;
}

/** Word people like an empty line after everything. Between a shot and its prompt it would cut the shot in two. */
function closedShots(lines: readonly string[]): string[] {
  const out: string[] = [];
  for (let at = 0; at < lines.length; at += 1) {
    if (shotLine(lines[at]!)) {
      let prompt = at + 1;
      while (prompt < lines.length && !startsAt(lines, prompt) && !PROMPT.test(lines[prompt]!)) prompt += 1;
      if (prompt < lines.length && PROMPT.test(lines[prompt]!)) {
        out.push(...lines.slice(at, prompt + 1).filter(Boolean));
        at = prompt;
        continue;
      }
    }
    out.push(lines[at]!);
  }
  return out;
}

function titleIn(front: readonly string[]): string | null {
  const [first] = front;
  if (!first || first.length > 160) return null;
  const quoted = /[«"“]([^»"”]{2,80})[»"”]/u.exec(first)?.[1];
  const title = (quoted ?? first)
    .replace(/^(?:сценарий|название|script|title)(?![\p{L}])\s*[:.—–-]?\s*/iu, '')
    .split(/\s+[·|]\s+/u, 1)[0]!
    .replace(/\s*\([^()]*\)\s*$/u, '')
    .replace(/[.,:;]$/u, '')
    .trim();
  return title.length >= 2 && title.length <= 80 ? title : null;
}

/**
 * A whole file or pasted text, ready for `screenplayFromText`: without the marks of Markdown, with a blank line between
 * paragraphs, and without what is not a scene. That part is given back in `leftOut`, so the screen can say it.
 */
export function scriptOfDocument(raw: string): ScriptDocument {
  const lines = closedShots(plainLines(raw));
  const kept: string[] = [];
  const outside: string[] = [];
  let hasCards = false;
  let hasOther = false;
  let first = -1;
  for (let at = 0; at < lines.length; at += 1) {
    const card = cardAt(lines, at);
    if (first < 0 && (card || startsAt(lines, at))) first = at;
    if (card) {
      hasCards = true;
      kept.push(...lines.slice(at, card.end), '');
      at = card.end - 1;
    } else {
      if (startsAt(lines, at)) hasOther = true;
      outside.push(lines[at]!);
    }
  }
  const front = first < 0 ? [] : lines.slice(0, first).filter(Boolean);
  // In a script of cards only the cards are scenes; anywhere else all after the first heading or shot is the script.
  const onlyCards = hasCards && !hasOther;
  const own = onlyCards ? kept : lines.slice(Math.max(first, 0));
  const text = (linesAreParagraphs(own) ? spaced(own) : own)
    .join('\n')
    .replace(/\n{3,}/gu, '\n\n')
    .trim();
  const logline = front
    .map((line) => /^(?:логлайн|logline)\s*[.:—–-]\s*(.+)$/iu.exec(line)?.[1])
    .find((found) => found !== undefined);
  return {
    text,
    title: titleIn(front),
    logline: logline ? clip(logline, 1000) : null,
    leftOut: onlyCards ? outside.filter(Boolean) : front,
  };
}

/** How long a script is by its shots, written or made by rule: what the studio offers when a script is filmed as one clip. */
export function secondsOfScript(raw: string): number {
  const content = withShotsByRule(screenplayFromText(scriptOfDocument(raw).text, String));
  const shots = scenesOfScript(content).flatMap((scene) => scene.shots);
  return Math.round(shots.reduce((sum, { durationMs }) => sum + durationMs, 0) / 1000);
}
